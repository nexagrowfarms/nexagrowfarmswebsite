const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const ts = require('typescript');

// Load the real route handlers with isolated dependencies. Never load .env or connect to Atlas.
Object.assign(process.env, { VERCEL_ENV: 'preview', RAZORPAY_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_KEY_SECRET: 'mock', RAZORPAY_WEBHOOK_SECRET: 'hook' });
const root = resolve(__dirname, '../src');
const session = { user: { id: 'customer' } };
const mocks = {
  'next-auth': { getServerSession: async () => session },
  '@/lib/auth': {},
  '@/lib/db': { connectDB: async () => true },
};
function load(name, dir = root) {
  if (name === './db') return mocks['@/lib/db'];
  if (name in mocks) return mocks[name];
  if (!(name.startsWith('@/') || name.startsWith('.'))) return require(name);
  const path = name.startsWith('@/') ? resolve(root, name.slice(2)) : resolve(dir, name);
  const { outputText } = ts.transpileModule(readFileSync(path + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, child => load(child, dirname(path)));
  return exports;
}

const { Order } = load('@/models/Order');
const { Cart } = load('@/models/Cart');
const { Product } = load('@/models/Product');
const productId = '123456789012345678901234';
const pricing = [100, 200, 500].map((quantity, i) => ({ quantity, unit: 'gm', price: [299, 549, 1249][i] }));
const product = { _id: productId, name: 'Powder', pricing, gstPercentage: 5 };
Product.findById = () => Object.assign(Promise.resolve(product), { lean: async () => product });
const request = data => ({ json: async () => data });
const sign = (key, text) => crypto.createHmac('sha256', key).update(text).digest('hex');

test('signed callbacks and webhook share an atomic capture transition', async () => {
  assert.ok(Order.schema.indexes().some(([key, opts]) => key.razorpayPaymentId && opts.unique && opts.sparse));
  const payment = { id: 'pay_1', order_id: 'order_1', currency: 'INR', amount: 38400, status: 'authorized' };
  mocks.razorpay = class { payments = {
    fetch: async () => payment,
    fetchMultipleRefund: async () => ({ items: [{ status: 'processed', payment_id: 'pay_1',
      amount: payment.amount_refunded, currency: 'INR' }] }),
  }; };
  const verify = load('@/app/api/razorpay/verify/route').POST;
  const webhook = load('@/app/api/razorpay/webhook/route').POST;
  const pending = { _id: 'a', userId: 'customer', orderId: 'one', paymentMethod: 'razorpay',
    razorpayOrderId: 'order_1', totalAmount: 384, currency: 'INR', paymentStatus: 'pending', orderStatus: 'pending' };
  let record = { ...pending }, clears = 0, updates = 0;
  const matches = q => Object.keys(q).every(k => (record[k] ?? null) === q[k]);
  Order.findOne = async q => matches(q) ? { ...record } : null;
  Order.findById = async () => ({ ...record });
  Order.findOneAndUpdate = async (q, update) => {
    if (!matches(q)) return null;
    updates++;
    Object.assign(record, update.$set);
    return record;
  };
  Cart.updateOne = async () => { clears++; };
  const callback = (signature = sign('mock', 'order_1|pay_1')) => verify(request({
    razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: signature,
  }));
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
  const hook = (sig = sign('hook', body)) => webhook({ text: async () => body, headers: { get: () => sig } });
  assert.equal((await hook('bad')).status, 400);
  assert.equal((await callback('bad')).status, 400);
  session.user.id = 'other';
  assert.equal((await callback()).status, 404);
  session.user.id = 'customer';
  for (const [key, value] of Object.entries({ amount: 1, currency: 'USD', order_id: 'wrong', id: 'pay_2', status: 'failed' })) {
    const previous = payment[key];
    payment[key] = value;
    assert.equal((await callback()).status, 400);
    payment[key] = previous;
  }
  assert.equal((await callback()).status, 202);
  assert.deepEqual(record, pending);
  assert.equal(clears, 0);
  Object.assign(payment, { status: 'captured', captured: true });
  for (const response of await Promise.all([callback(), hook(), callback()])) {
    assert.equal((await response.json()).success, true);
  }
  assert.equal(record.paymentStatus, 'paid');
  assert.equal(record.orderStatus, 'confirmed');
  assert.equal(updates, 1);
  assert.equal(clears, 1);
  assert.equal((await callback('bad')).status, 400);
  record = { ...pending, orderStatus: 'cancelled' };
  await hook();
  assert.equal(record.orderStatus, 'cancelled');
  assert.equal(record.refundStatus, 'pending');
  payment.amount_refunded = 10000;
  await hook();
  assert.equal(record.processedRefundAmount, 100);
  assert.equal(record.refundAmount, 284);
  Object.assign(payment, { status: 'refunded', amount_refunded: 38400 });
  await hook();
  assert.equal(record.refundStatus, 'refunded');
  assert.equal(clears, 1);
});

test('quotes require current packs and prices, preserving GST and threshold', async () => {
  const { quoteOrderFromCatalogue } = load('@/lib/orderPricing');
  const { checkoutTotals, matchesQuote } = load('@/lib/checkoutTotals');
  const quote = (selectedPricing, quantity = 1) => quoteOrderFromCatalogue([{ productId, quantity, selectedPricing }]);
  for (let i = 0; i < 3; i++) {
    const result = await quote(pricing[i]);
    assert.equal(result.quote.amountInPaise, [38400, 64600, 131100][i]);
    assert.equal(matchesQuote(result.quote, { ...result.quote, totalAmount: 1 }), false);
  }
  assert.equal((await quote()).ok, false);
  assert.equal((await quote({ ...pricing[0], price: 1 })).status, 409);
  for (const q of [0, 1.2, 101]) assert.equal((await quote(pricing[0], q)).ok, false);
  assert.deepEqual([999, 1000, 1001].map(n => checkoutTotals(n, 0).amountInPaise), [106900, 100000, 100100]);
});

test('pack edits, resize and removal survive reload in either order', async () => {
  const route = load('@/app/api/cart/route');
  for (const [first, second] of [[0, 2], [2, 0]]) {
    let stored;
    const save = async function () { stored = this.toObject(); };
    Cart.create = async data => save.call(new Cart(data));
    Cart.findOne = async () => stored && Object.assign(new Cart(stored), { save });
    for (const i of [first, second]) {
      assert.equal((await route.POST(request({ productId, quantity: 1, selectedPricing: pricing[i] }))).status, 200);
    }
    const read = async () => (await (await route.GET()).json()).items;
    const [original, target] = await read();
    const line = { productId, lineId: target.lineId };
    await route.PUT(request({ ...line, quantity: 3 }));
    assert.equal((await read())[1].quantity, 3);
    await route.PUT(request({ ...line, quantity: 3, selectedPricing: pricing[1] }));
    assert.equal((await read())[1].selectedPricing.price, 549);
    await route.DELETE(request(line));
    assert.deepEqual(await read(), [original]);
  }
});

test('staff role is checked again, fails closed and requires an MFA session', async () => {
  const User = load('@/lib/User').default;
  const { isSessionAdmin } = load('@/lib/adminAuth');
  const staff = { user: { staffId: 'staff', email: 'staff@example.org', role: 'admin' } };
  let row = { _id: 'staff', email: staff.user.email, role: 'admin', emailVerified: true };
  User.exists = async query => Object.keys(query).every(k => row[k] === query[k]);
  assert.equal(await isSessionAdmin(staff), true);
  assert.equal(await isSessionAdmin({ user: { ...staff.user, role: 'user' } }), false);
  row.emailVerified = false;
  assert.equal(await isSessionAdmin(staff), false);
  row = { ...row, emailVerified: true, role: 'user' };
  assert.equal(await isSessionAdmin(staff), false);
  User.exists = async () => { throw Error(); };
  assert.equal(await isSessionAdmin(staff), false);
  const { matchesCode } = load('@/lib/staffMfa');
  assert.ok(matchesCode(Buffer.from('12345678901234567890'), 1, '287082'));
});

test('login returns only to approved local routes', () => {
  const { loginDestination } = load('@/lib/loginDestination');
  const origin = 'https://example.org';
  for (const value of ['//evil.invalid', 'javascript:alert(1)', '/api/auth', 'https://evil.invalid/checkout'])
    assert.equal(loginDestination(value, origin), '/');
  for (const path of ['/checkout', '/account', '/my-orders', '/products/' + productId])
    assert.equal(loginDestination(origin + path, origin), path);
});

test('customer history and public reviews exclude staff and identity fields', async () => {
  const orders = load('@/app/api/orders/route');
  let fields;
  Order.find = (filter, projection) => {
    assert.deepEqual(filter, { userId: 'customer' });
    fields = projection.split(' ');
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: () => [] };
  };
  Order.countDocuments = async () => 0;
  assert.equal((await orders.GET({ url: 'https://example.org/api/orders?userId=other' })).status, 200);
  for (const key of ['userId', 'adminNotes', 'razorpayPaymentId', 'userEmail']) assert.ok(!fields.includes(key));
  assert.ok(fields.includes('totalAmount'));
  const Review = load('@/models/Review').default;
  Review.find = () => ({ sort: () => ({ lean: () => [{ userName: 'private@example.org', userId: 'private', rating: 4 }] }) });
  const reviews = load('@/app/api/reviews/route');
  const response = await reviews.GET({ nextUrl: new URL('https://example.org/?productId=' + productId) });
  assert.deepEqual(await response.json(), [{ userName: 'Customer', rating: 4 }]);
});

test('catalogue reads deduplicate in memory and fallback cannot be ordered', async () => {
  mocks['@/lib/cloudinary'] = {};
  const catalogue = load('@/app/api/product/route');
  Product.find = () => ({ lean: async () => [product, product] });
  assert.equal((await (await catalogue.GET()).json()).length, 1);
  Product.find = () => ({ lean: async () => [] });
  const fallback = await (await catalogue.GET()).json();
  assert.ok(fallback.length && fallback.every(p => p.isUnavailable));
  const { quoteOrderFromCatalogue } = load('@/lib/orderPricing');
  assert.equal((await quoteOrderFromCatalogue([{ productId: fallback[0]._id, quantity: 1 }])).ok, false);
});

test('chat masks contact details and shares a rate bucket across handlers', async t => {
  const { ChatLimit } = load('@/models/ChatLimit');
  const keys = new Set();
  let count = 0, sent;
  ChatLimit.findOneAndUpdate = async ({ _id }) => { keys.add(_id); return { count: ++count }; };
  process.env.NEXTAUTH_SECRET = 'synthetic';
  process.env.GEMINI_API_KEY = 'synthetic';
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    sent = JSON.parse(options.body).contents;
    return Response.json({ candidates: [{ content: { parts: [{ text: 'hello' }] } }] });
  });
  const handlers = [load('@/app/api/chat/route'), load('@/app/api/chat/route')];
  const req = { headers: new Headers(), ...request({ message: '+91 98765-43210',
    history: Array(10).fill({ role: 'user', text: 'name@example.org' }) }) };
  for (let i = 0; i <= 20; i++) {
    const res = await handlers[i % 2].POST(req);
    assert.equal(res.status, i === 20 ? 429 : 200);
  }
  assert.equal(sent.length, 9);
  assert.doesNotMatch(JSON.stringify(sent), /98765|example.org/);
  assert.equal(keys.size, 1);
});

test('OAuth proof, provider binding, MFA challenge and token revocation', async t => {
  const { authOptions: { callbacks } } = load('./lib/auth');
  const User = load('@/lib/User').default;
  const user = { id: 'subject', email: 'staff@example.org' };
  const account = { provider: 'google', providerAccountId: 'subject' };
  const profile = { email_verified: true };
  const row = { _id: 'staff', provider: 'google', providerSubject: 'subject', role: 'admin', emailVerified: true };
  User.findOne = query => ({
    select() { return this; },
    lean: async () => query.role && query.role !== row.role ? null : row,
  });
  User.updateOne = async query => ({ matchedCount: query.$or.some(q => q.providerSubject === row.providerSubject) ? 1 : 0 });
  assert.equal(await callbacks.signIn({ user, account, profile: {} }), false);
  assert.equal(await callbacks.signIn({ user, account: { ...account, provider: 'yahoo' }, profile }), false);
  assert.equal(await callbacks.signIn({ user, account: { ...account, providerAccountId: 'other' }, profile }), false);
  assert.equal(await callbacks.signIn({ user, account, profile }), true);
  // RFC 6238 SHA-1 test key, time 59 seconds, truncated to six digits.
  let now = 59000;
  t.mock.method(Date, 'now', () => now);
  process.env.ADMIN_TOTP_KEYS = JSON.stringify({ staff: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' });
  let lastStep = -1;
  User.updateOne = async (query, update) => {
    if (update.$set.lastAttempt) return { modifiedCount: 1 };
    if (lastStep >= query.$or[1].lastStep.$lt) return { modifiedCount: 0 };
    lastStep = update.$set.lastStep;
    return { modifiedCount: 1 };
  };
  const token = await callbacks.jwt({ token: { email: user.email }, user, account });
  assert.equal(token.role, 'user');
  assert.equal(token.needsMfa, true);
  const spoof = await callbacks.jwt({ token, trigger: 'update', session: { role: 'admin', mfaUntil: Infinity } });
  assert.equal(spoof.role, 'user');
  const update = (token, code) => callbacks.jwt({ token, trigger: 'update', session: { code } });
  assert.equal((await update(token, '000000')).role, 'user');
  const secondSession = { ...token };
  assert.equal((await update(token, '287082')).role, 'admin');
  assert.equal((await update(secondSession, '287082')).role, 'user');
  const active = await callbacks.session({ session: { user: {} }, token });
  assert.equal(active.user.role, 'admin');
  assert.equal(active.user.needsMfa, false);
  assert.equal(active.user.mfaKeyId, undefined);
  now += 8 * 3600000;
  assert.equal((await callbacks.jwt({ token: { ...token } })).role, 'user');
  now = 59000;
  process.env.ADMIN_TOTP_KEYS = JSON.stringify({ staff: 'A'.repeat(32) });
  assert.equal((await callbacks.jwt({ token: { ...token } })).role, 'user');
  row.role = 'user';
  assert.equal((await callbacks.jwt({ token })).role, 'user');
  assert.equal(token.mfaUntil, undefined);
});

test('COD and online checkout use the same quote and reject stale totals before writes', async () => {
  const { checkoutTotals } = load('@/lib/checkoutTotals');
  const data = {
    cartItems: [{ productId, quantity: 1, selectedPricing: pricing[0] }],
    paymentMethod: 'cash_on_delivery', totals: checkoutTotals(299, 15),
    shippingAddress: { fullName: 'Fixture', phone: '0000000000', addressLine1: 'Fixture', city: 'Fixture', state: 'Fixture' },
  };
  let providerOrder;
  const stored = [];
  mocks.razorpay = class { orders = { create: async input => {
    providerOrder = input;
    return { ...input, id: 'order_1' };
  } }; };
  Order.create = async order => stored.push(order);
  Order.prototype.save = async function () { stored.push(this.toObject()); };
  Cart.findOneAndUpdate = async () => {};
  const cod = load('@/app/api/orders/route').POST;
  const online = load('@/app/api/razorpay/create-order/route').POST;
  for (const handler of [cod, online])
    assert.equal((await handler(request({ ...data, totals: { ...data.totals, totalAmount: 383.99 } }))).status, 409);
  assert.equal(stored.length, 0);
  assert.equal(providerOrder, undefined);
  assert.equal((await cod(request(data))).status, 201);
  assert.equal((await online(request(data))).status, 200);
  assert.equal(stored[0].totalAmount * 100, providerOrder.amount);
  assert.equal(stored[1].totalAmount * 100, providerOrder.amount);
  assert.equal(stored[0].paymentStatus, 'pending');
  assert.equal(stored[1].orderStatus, 'pending');
});

test('online checkout rejects live preview keys, missing webhook keys and secret reuse', async () => {
  const route = load('@/app/api/razorpay/create-order/route');
  const mode = async () => (await (await route.GET()).json()).mode;
  try {
    process.env.RAZORPAY_KEY_ID = 'rzp_live_fixture';
    assert.equal(await mode(), null);
    assert.equal((await route.POST(request({}))).status, 503);
    process.env.VERCEL_ENV = 'production';
    assert.equal(await mode(), 'live');
    process.env.RAZORPAY_KEY_ID = 'rzp_test_fixture';
    assert.equal(await mode(), null);
    process.env.VERCEL_ENV = 'preview';
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    assert.equal(await mode(), null);
    process.env.RAZORPAY_WEBHOOK_SECRET = 'mock';
    assert.equal(await mode(), null);
  } finally {
    Object.assign(process.env, { VERCEL_ENV: 'preview', RAZORPAY_KEY_ID: 'rzp_test_fixture', RAZORPAY_WEBHOOK_SECRET: 'hook' });
  }
  assert.equal(await mode(), 'test');
});

test('base prices, mixed GST rates and decimal currency agree between cart and server', async () => {
  const { cartTotals, validGst, validPrice } = load('@/lib/checkoutTotals');
  const { quoteOrderFromCatalogue } = load('@/lib/orderPricing');
  const fixtures = [
    { ...product, pricing: [{ ...pricing[0], price: 299.75 }] },
    { ...product, _id: '112233445566778899001122', gstPercentage: 0 },
    { ...product, _id: '112233445566778899001123', gstPercentage: 12.5 },
  ];
  const lines = fixtures.map(product => ({ product, selectedPricing: product.pricing[0], quantity: 1 }));
  const original = Product.findById;
  Product.findById = id => ({ lean: async () => fixtures.find(p => p._id === id) });
  try {
    const totals = cartTotals(lines);
    assert.equal(totals.subtotal, 897.75);
    assert.equal(totals.productTax, 52);
    assert.equal(totals.amountInPaise, 101975);
    const { quote } = await quoteOrderFromCatalogue(lines);
    assert.equal(quote.amountInPaise, totals.amountInPaise);
    assert.equal(quote.orderItems[0].itemTotal, 299.75);
    for (const invalid of [-1, 100.001, NaN, '18', null]) assert.equal(validGst(invalid), false);
    for (const invalid of [0, 0.001, Infinity, '299']) assert.equal(validPrice(invalid), false);
    fixtures[0].gstPercentage = 101;
    assert.equal((await quoteOrderFromCatalogue(lines)).ok, false);
  } finally {
    Product.findById = original;
  }
});

test('checkout to signed capture and delayed partial and full refunds', async () => {
  const { cartTotals } = load('@/lib/checkoutTotals');
  const cartItems = [{ product, quantity: 1, selectedPricing: pricing[0] }];
  const totals = cartTotals(cartItems);
  const payment = { id: 'pay_demo', status: 'authorized', captured: false };
  const refunds = [];
  let record, clears = 0;
  mocks.razorpay = class {
    orders = { create: async input => {
      Object.assign(payment, { amount: input.amount, currency: input.currency, order_id: 'order_demo' });
      return { ...input, id: payment.order_id };
    } };
    payments = { fetch: async () => ({ ...payment }), fetchMultipleRefund: async () => ({ items: refunds }) };
  };
  Order.create = async data => { record = { _id: 'fixture', ...data }; };
  Order.findOne = async query => Object.keys(query).every(k => record[k] === query[k]) ? { ...record } : null;
  Order.findOneAndUpdate = async (query, patch) => {
    if (!Object.keys(query).every(k => (record[k] ?? null) === query[k])) return null;
    return Object.assign(record, patch.$set);
  };
  Cart.updateOne = async () => { clears++; };
  const create = load('@/app/api/razorpay/create-order/route').POST;
  const webhook = load('@/app/api/razorpay/webhook/route').POST;
  const response = await create(request({ cartItems, totals,
    shippingAddress: { fullName: 'Fixture', phone: '0000000000', addressLine1: 'Fixture', city: 'Fixture', state: 'Fixture' } }));
  const checkout = await response.json();
  assert.equal(checkout.keyId, 'rzp_test_fixture');
  assert.equal(checkout.amount, 38400);
  assert.equal(record.orderStatus, 'pending');
  const deliver = async (event, entity) => {
    const payload = { [event.split('.')[0]]: { entity } };
    const body = JSON.stringify({ event, payload }, null, 2);
    return webhook(new Request('https://example.org/api/razorpay/webhook', {
      method: 'POST', headers: { 'x-razorpay-signature': sign('hook', body) }, body,
    }));
  };
  assert.equal((await deliver('payment.captured', payment)).status, 503);
  assert.equal(clears, 0);
  Object.assign(payment, { status: 'captured', captured: true });
  assert.equal((await deliver('payment.captured', payment)).status, 200);
  assert.equal(record.orderStatus, 'confirmed');
  record.orderStatus = 'delivered';
  const first = { id: 'rfnd_1', payment_id: payment.id, status: 'processed', amount: 10000, currency: 'INR' };
  const second = { ...first, id: 'rfnd_2', amount: 28400 };
  refunds.push(first);
  payment.amount_refunded = first.amount;
  assert.equal((await deliver('refund.processed', first)).status, 200);
  assert.equal(record.orderStatus, 'delivered');
  assert.equal(record.processedRefundAmount, 100);
  assert.equal((await deliver('refund.processed', second)).status, 503);
  refunds.push(second);
  Object.assign(payment, { status: 'refunded', amount_refunded: 38400 });
  assert.equal((await deliver('refund.processed', second)).status, 200);
  assert.equal(record.refundStatus, 'refunded');
  assert.equal(record.processedRefundAmount, 384);
  assert.equal(clears, 1);
});

test('offline authenticator enrollment produces independent keys the verifier can read', async () => {
  const { enrollment } = require('../scripts/staff-mfa.cjs');
  const { staffKey } = load('@/lib/staffMfa');
  await assert.rejects(enrollment('invalid'));
  const first = await enrollment(productId);
  const next = await enrollment(productId);
  assert.ok(first.qr.length > 100);
  assert.ok(first.entry[productId] !== next.entry[productId]);
  process.env.ADMIN_TOTP_KEYS = JSON.stringify(first.entry);
  assert.equal(staffKey(productId).length, 20);
  assert.equal(staffKey('other'), null);
});

test('guest line import uses catalogue prices and retries without duplicating quantities', async () => {
  const route = load('@/app/api/cart/route');
  let saved;
  const save = async function () { saved = this.toObject(); };
  Cart.create = async data => save.call(new Cart(data));
  Cart.findOne = async () => saved && Object.assign(new Cart(saved), { save });
  Product.findById = async () => product;
  const line = { productId, quantity: 2, selectedPricing: { ...pricing[1], price: 1 }, guestLineId: crypto.randomUUID() };
  for (let i = 0; i < 2; i++) assert.equal((await route.POST(request(line))).status, 200);
  assert.equal(saved.items[0].quantity, 2);
  assert.equal(saved.items[0].selectedPricing.price, 549);
  assert.equal((await route.POST(request({ ...line, guestLineId: 'invalid' }))).status, 400);
  assert.equal((await route.POST(request({ ...line, guestLineId: crypto.randomUUID() }))).status, 200);
  assert.equal(saved.items[0].quantity, 4);
});

test('product evidence fields are allowlisted and legacy claims stay out of displayed names', () => {
  const { parseDetails, displayName } = load('@/lib/productDetails');
  assert.deepEqual(parseDetails({ nutrition: '  text  ', other: 'hidden' }), { nutrition: 'text' });
  assert.equal(parseDetails({ report: 'javascript:alert(1)' }), null);
  assert.equal(parseDetails({ labelImage: 'https://bad.example/p.png' }), null);
  assert.equal(displayName('Organic Moringa Leaf Powder (100g Sachet)'), 'Moringa Leaf Powder');
});
