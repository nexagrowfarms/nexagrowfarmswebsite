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
const session = { user: { id: 'customer', email: 'customer@example.org' } };
const mocks = {
  'next/server': { ...require('next/server'), after: () => {} },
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

function observeOrderEmails(t) {
  const messages = [];
  const mail = load('@/lib/orderEmails');
  const mock = { ...mail, notifyOrder: (order, event, amount) => messages.push([order.orderId, event, amount]) };
  mocks['@/lib/orderEmails'] = mocks['./orderEmails'] = mock;
  t.after(() => { delete mocks['@/lib/orderEmails']; delete mocks['./orderEmails']; });
  return messages;
}

test('signed callbacks and webhook share an atomic capture transition', async t => {
  const messages = observeOrderEmails(t);
  const late = [];
  mocks['./notifications'] = { notifyCancelledPayment: order => late.push(order.orderId) };
  t.after(() => { delete mocks['./notifications']; });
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
  assert.deepEqual(messages, [['one', 'placed', undefined]]);
  assert.equal(updates, 1);
  assert.equal(clears, 1);
  assert.equal((await callback('bad')).status, 400);
  record = { ...pending, orderStatus: 'cancelled' };
  await hook();
  assert.equal(record.orderStatus, 'cancelled');
  assert.equal(record.refundStatus, 'pending');
  assert.equal(record.refundAmount, 384);
  await hook();
  assert.deepEqual(late, ['one']);
  assert.equal(messages.length, 1); // Late capture must not re-confirm a cancelled order.
  payment.amount_refunded = 10000;
  await hook();
  assert.equal(record.processedRefundAmount, 100);
  assert.equal(record.refundAmount, 284);
  Object.assign(payment, { status: 'refunded', amount_refunded: 38400 });
  await hook();
  assert.equal(record.refundStatus, 'refunded');
  assert.equal(clears, 1);
  assert.deepEqual(messages.slice(1), [['one','refunded',100], ['one','refunded',284]]);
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
  const staff = { user: { staffId: 'staff', email: 'staff@example.org', role: 'admin', accessVersion: 1 } };
  let row = { _id: 'staff', email: staff.user.email, role: 'admin', emailVerified: true, accessVersion: 1 };
  User.exists = async query => Object.keys(query).every(k => row[k] === query[k]);
  assert.equal(await isSessionAdmin(staff), true);
  assert.equal(await isSessionAdmin({ user: { ...staff.user, role: 'user' } }), false);
  assert.equal(await isSessionAdmin({ user: { ...staff.user, accessVersion: 2 } }), false);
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

test('product details look up only the selected ID and handle offline links', async t => {
  const { productById } = load('@/lib/catalogue');
  const all = t.mock.method(Product, 'find', () => { throw new Error('Unexpected full catalogue query'); });
  const one = t.mock.method(Product, 'findById', id => ({ lean: async () => id === productId ? product : null }));
  assert.deepEqual(await productById(productId), product);
  assert.equal(one.mock.calls[0].arguments[0], productId);
  assert.equal(await productById('0'.repeat(24)), null);
  assert.equal(await productById('invalid'), null);
  assert.equal(await productById('seed-product-1'), undefined);
  assert.equal(one.mock.callCount(), 2);
  t.mock.method(mocks['@/lib/db'], 'connectDB', async () => null);
  assert.equal(await productById(productId), undefined);
  assert.equal((await productById('seed-product-1')).isUnavailable, true);
  assert.equal(all.mock.callCount(), 0);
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
  const wrongProvider = await callbacks.jwt({ token: {}, user: { ...user, id: row._id },
    account: { provider: 'credentials' } });
  assert.equal(wrongProvider.role, 'user');
  assert.equal(wrongProvider.staffId, undefined);
  assert.equal(wrongProvider.needsMfa, false);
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
  row.accessVersion = 2;
  assert.equal((await callbacks.jwt({ token: { ...token } })).role, 'user');
  row.accessVersion = 0;
  now += 8 * 3600000;
  assert.equal((await callbacks.jwt({ token: { ...token } })).role, 'user');
  now = 59000;
  process.env.ADMIN_TOTP_KEYS = JSON.stringify({ staff: 'A'.repeat(32) });
  assert.equal((await callbacks.jwt({ token: { ...token } })).role, 'user');
  row.role = 'user';
  assert.equal((await callbacks.jwt({ token })).role, 'user');
  assert.equal(token.mfaUntil, undefined);
});

test('COD and online checkout use the same quote and reject stale totals before writes', async t => {
  const messages = observeOrderEmails(t);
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
  assert.deepEqual(messages, [[stored[0].orderId, 'placed', undefined]]);
  assert.equal(stored[0].userEmail, session.user.email);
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

test('checkout to signed capture and delayed partial and full refunds', async t => {
  t.mock.method(Order, 'updateOne', async () => ({ modifiedCount: 0 }));
  const { cartTotals } = load('@/lib/checkoutTotals');
  const cartItems = [{ product, quantity: 1, selectedPricing: pricing[0] }];
  const totals = cartTotals(cartItems);
  const events = [];
  mocks['./notifications'] = mocks['@/lib/notifications'] = {
    notifyRefund: (_order, _request, event) => events.push(event),
  };
  t.after(() => { delete mocks['./notifications']; delete mocks['@/lib/notifications']; });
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

test('staff hierarchy checks both sides of every role change', () => {
  const { roles, canChange, finance } = load('@/lib/roles');
  const teams = ['user', 'support', 'content', 'marketing'];
  const grantable = { business: teams, admin: teams, founder: [...teams, 'business', 'admin'],
    cto: [...teams, 'business', 'admin', 'founder'] };
  for (const actor of roles) {
    assert.equal(finance(actor), ['cto', 'founder'].includes(actor));
    const targets = grantable[actor] || [];
    for (const current of roles) for (const next of roles) {
      assert.equal(canChange(actor, current, next),
        next !== 'admin' && current !== next && targets.includes(current) && targets.includes(next),
        [actor, current, next].join(' / '));
    }
  }
});

test('only managers review and senior approval or removal takes precedence', () => {
  const { canDecide, canSubmit } = load('@/lib/roles');
  assert.ok(canSubmit('content', 'story') && canSubmit('marketing', 'banner'));
  assert.ok(!canSubmit('content', 'banner') && !canSubmit('marketing', 'story'));
  for (const kind of ['story', 'banner', 'decision']) {
    for (const role of ['user', 'marketing', 'content', 'support']) assert.ok(!canDecide(role, kind));
    assert.equal(canDecide('business', kind), kind !== 'decision');
    assert.ok(!canDecide('business', kind, 'founder'));
    assert.ok(canDecide('founder', kind, 'business'));
    assert.ok(!canDecide('founder', kind, 'cto'));
    assert.ok(canDecide('cto', kind, 'founder'));
  }
  const { instagramEmbed } = load('@/lib/editorial');
  assert.equal(instagramEmbed('https://instagram.com/reel/Ab_c/?utm=abc'), 'https://www.instagram.com/reel/Ab_c/');
  assert.equal(instagramEmbed('https://www.instagram.com.other.example/p/abc/'), '');
  assert.equal(instagramEmbed('https://instagram.com/p/abc/other'), '');
});

test('dashboard enforces read-only support access and team separation on the server', async t => {
  const User = load('@/lib/User').default;
  const { POST } = load('@/app/api/staff/route');
  const { requireAdmin } = load('@/lib/adminAuth');
  const previous = session.user;
  t.after(() => { session.user = previous; });
  t.mock.method(User, 'exists', async query => query.role === session.user.role);
  t.mock.method(Order, 'findOne', (filter, fields) => {
    assert.deepEqual(filter, { orderId: 'ORD-TEST' });
    assert.match(fields, /paymentStatus/);
    assert.match(fields, /shippingAddress.phone/);
    assert.doesNotMatch(fields, /totalAmount|razorpay|adminNotes|addressLine/);
    return { lean: async () => filter };
  });
  const post = data => POST({ ...request(data), headers: new Headers({ 'content-type': 'application/json' }) });
  for (const role of ['support', 'content', 'marketing', 'user']) {
    session.user = { id: 'fixture', staffId: 'fixture', email: 'test@example.org', role, accessVersion: 1 };
    assert.equal((await requireAdmin()).ok, false);
    assert.equal((await post({ action: 'lookup', orderId: 'ORD-TEST' })).status, role === 'support' ? 200 : 403);
    assert.equal((await post({ action: 'access', current: 'user', next: 'business' })).status, 403);
    assert.equal((await post({ action: 'review', state: 'approved' })).status, 403);
    assert.equal((await post({ action: 'submit', kind: role === 'content' ? 'banner' : 'story' })).status, 403);
  }
});

test('role assignment needs a fresh code, records who acted and invalidates old sessions', async t => {
  const User = load('@/lib/User').default;
  const { POST } = load('@/app/api/staff/route');
  const previous = session.user;
  const keys = process.env.ADMIN_TOTP_KEYS;
  t.after(() => {
    session.user = previous;
    if (keys === undefined) delete process.env.ADMIN_TOTP_KEYS;
    else process.env.ADMIN_TOTP_KEYS = keys;
  });
  process.env.ADMIN_TOTP_KEYS = JSON.stringify({ staff: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', target: 'A'.repeat(32) });
  t.mock.method(Date, 'now', () => 59000);
  session.user = { staffId: 'staff', email: 'cto@example.org', role: 'cto', accessVersion: 1 };
  t.mock.method(User, 'exists', async () => true);
  t.mock.method(User, 'findOne', query => ({
    select() { return this; },
    lean: async () => ({ _id: 'target', role: query.role, accessVersion: 3, emailVerified: true }),
  }));
  const writes = [];
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (filter._id === 'target') writes.push({ filter, update });
    return { modifiedCount: 1 };
  });
  const assign = code => POST({ ...request({ action: 'access', email: 'owner@example.org', current: 'user', next: 'founder', code }),
    headers: new Headers({ 'content-type': 'application/json' }) });
  assert.equal((await assign('000000')).status, 403);
  assert.equal(writes.length, 0);
  assert.equal((await assign('287082')).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].filter.accessVersion, 3);
  assert.equal(writes[0].filter.role, 'user');
  assert.equal(writes[0].update.$inc.accessVersion, 1);
  assert.equal(writes[0].update.$set.role, 'founder');
  assert.equal(writes[0].update.$set.mfaSetupAllowed, true);
  assert.equal(writes[0].update.$push.accessHistory.by, 'staff');
});

test('founder can reverse a business review and public reads require approval', async t => {
  const User = load('@/lib/User').default;
  const { Publication } = load('@/models/Publication');
  const { POST } = load('@/app/api/staff/route');
  const { published } = load('@/lib/published');
  const previous = session.user;
  t.after(() => { session.user = previous; });
  session.user = { staffId: 'staff', email: 'owner@example.org', role: 'founder', accessVersion: 1 };
  t.mock.method(User, 'exists', async () => true);
  const row = { _id: productId, kind: 'story', state: 'removed', reviewer: 'business', updatedAt: new Date() };
  t.mock.method(Publication, 'findById', async () => row);
  t.mock.method(Publication, 'updateOne', async (filter, update) => {
    assert.equal(filter.updatedAt, row.updatedAt);
    Object.assign(row, update.$set);
    return { modifiedCount: 1 };
  });
  t.mock.method(Publication, 'find', filter => ({
    sort() { return this; }, limit() { return this; },
    lean: async () => Object.keys(filter).every(k => filter[k] === row[k]) ? [row] : [],
  }));
  const review = state => POST({ ...request({ action: 'review', id: productId, updatedAt: row.updatedAt.toISOString(), state }),
    headers: new Headers({ 'content-type': 'application/json' }) });
  assert.equal((await published('story')).length, 0);
  assert.equal((await review('approved')).status, 200);
  assert.equal((await published('story', 'post-' + productId)).length, 1);
  session.user.role = 'business';
  assert.equal((await review('removed')).status, 403);
  session.user.role = 'cto';
  assert.equal((await review('removed')).status, 200);
  assert.equal((await published('story')).length, 0);
});

test('paid order to requested, reviewed, submitted and reconciled refunds with timeouts and duplicate events', async t => {
  const previous = session.user;
  const keys = process.env.ADMIN_TOTP_KEYS;
  t.after(() => {
    session.user = previous;
    if (keys === undefined) delete process.env.ADMIN_TOTP_KEYS;
    else process.env.ADMIN_TOTP_KEYS = keys;
  });
  const User = load('@/lib/User').default;
  t.mock.method(User, 'exists', async () => true);
  t.mock.method(User, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(Date, 'now', () => 59000);
  process.env.ADMIN_TOTP_KEYS = JSON.stringify({ staff: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' });
  const events = [];
  mocks['./notifications'] = mocks['@/lib/notifications'] = {
    notifyRefund: (_order, _request, event) => events.push(event),
  };
  t.after(() => { delete mocks['./notifications']; delete mocks['@/lib/notifications']; });
  const payment = { id: 'pay_demo', order_id: 'order_demo', amount: 38400, currency: 'INR',
    status: 'captured', captured: true, amount_refunded: 0, fee: 930, tax: 142 };
  const record = { _id: 'fixture', orderId: 'ORD-TEST', paymentStatus: 'paid', paymentMethod: 'razorpay',
    orderStatus: 'delivered', userId: 'buyer', totalAmount: 384, currency: 'INR', razorpayPaymentId: payment.id,
    razorpayOrderId: payment.order_id, refundHistory: [] };
  const refunds = [];
  const submissions = [];
  mocks.razorpay = class {
    payments = { fetch: async () => payment, fetchMultipleRefund: async () => ({ items: refunds }) };
  };
  const matches = filter => Object.entries(filter).every(([k,v]) => {
    if (k === '$or') return v.some(matches);
    const value = k.split('.').reduce((o,key) => o?.[key],record) ?? null;
    return v?.$in ? v.$in.includes(value) : value === v;
  });
  t.mock.method(Order, 'findOne', async filter => matches(filter) ? structuredClone(record) : null);
  t.mock.method(Order, 'updateOne', async (filter, patch) => {
    if (!matches(filter)) return { modifiedCount: 0 };
    if (patch.$push) record.refundHistory.push(patch.$push.refundHistory);
    for (const [key,value] of Object.entries(patch.$set)) {
      if (key.includes('.')) record.refundRequest[key.split('.')[1]] = value;
      else record[key] = value;
    }
    return { modifiedCount: 1 };
  });
  t.mock.method(Order, 'findOneAndUpdate', async (filter, patch) => {
    if (!matches(filter)) return null;
    await Order.updateOne(filter, patch);
    return structuredClone(record);
  });
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (opts.method === 'GET') return Response.json(url.includes('?') ? { items: refunds } : payment);
    assert.equal(url, 'https://api.razorpay.com/v1/payments/pay_demo/refund');
    const data = JSON.parse(opts.body);
    assert.equal(opts.headers['X-Refund-Idempotency'], data.receipt);
    submissions.push(data);
    const refund = { id: 'rfnd_' + submissions.length, payment_id: payment.id,
      amount: data.amount, receipt: data.receipt, currency: 'INR', status: 'pending' };
    refunds.push(refund);
    if (submissions.length === 1) throw Error('response lost');
    return Response.json(refund);
  });
  const { POST } = load('@/app/api/refunds/route');
  const webhook = load('@/app/api/razorpay/webhook/route').POST;
  const post = (action, amount = 10000, code = '287082') => POST(new Request('https://example.org/api/refunds', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, amount, code, id: record.refundRequest?.id, orderId: record.orderId, reason: 'Damaged pack', explanation: action === 'reject' ? 'The pack is outside the return window.' : undefined }),
  }));
  const deliver = (entity, status) => {
    entity.status = status;
    const body = JSON.stringify({ event: 'refund.' + status, payload: { refund: { entity } } });
    return webhook(new Request('https://example.org', { method: 'POST', body,
      headers: { 'x-razorpay-signature': sign('hook',body) } }));
  };
  session.user = { id: 'other' };
  assert.equal((await post('request')).status,404);
  session.user.id = 'buyer';
  assert.equal((await post('request', 38401)).status,400);
  assert.deepEqual(await (await post('quote')).json(), { total: 38400, processed: 0, maximum: 38400 });
  assert.equal((await post('request', 38400)).status,200);
  assert.equal(record.refundRequest.amount,38400);
  assert.equal((await post('request')).status,409);
  assert.equal((await post('approve')).status,403);
  session.user = { id: 'agent', staffId: 'staff', role: 'support', email: 'test@example.org' };
  assert.equal((await post('approve')).status,403);
  session.user.role = 'business';
  assert.equal((await post('reject')).status,200);
  session.user.role = 'support';
  assert.equal((await post('request')).status,200);
  session.user.role = 'founder';
  assert.equal((await post('approve', 10000, '000000')).status,403);
  assert.equal((await post('approve')).status,503);
  assert.equal(record.refundRequest.state,'submitting');
  assert.equal((await post('retry')).status,200);
  assert.equal(submissions.length,1);
  assert.equal((await post('approve')).status,409);
  assert.equal((await deliver(refunds[0],'failed')).status,200);
  assert.equal(record.refundRequest.state,'failed');
  assert.equal((await deliver(refunds[0],'failed')).status,200);
  assert.deepEqual(events, ['requested','rejected','requested','uncertain','pending','failed']);
  assert.equal((await post('request')).status,200);
  assert.equal((await post('approve')).status,200);
  payment.amount_refunded = 10000;
  for (let i=0;i<2;i++) assert.equal((await deliver(refunds[1],'processed')).status,200);
  assert.equal(record.processedRefundAmount,100);
  assert.equal(record.refundRequest.state,'processed');
  assert.equal((await (await post('quote')).json()).maximum,28400);
  assert.equal((await post('request',28401)).status,400);
  session.user.role = 'cto';
  assert.equal((await post('request',28400)).status,200);
  assert.equal((await post('approve')).status,200);
  assert.equal(submissions[2].amount,28400);
  payment.amount_refunded = 38400;
  payment.status = 'refunded';
  assert.equal((await deliver(refunds[2],'processed')).status,200);
  assert.equal(record.refundStatus,'refunded');
  assert.equal(record.processedRefundAmount,384);
  assert.equal(record.refundAmount,384);
  assert.equal((await post('request',1)).status,400);
  assert.deepEqual(record.refundHistory.map(x => x.state),['rejected','failed','processed']);
});

test('customer cancellation reserves the outstanding balance without issuing a refund', async t => {
  const previous = session.user;
  t.after(() => { session.user = previous; });
  session.user = { id: 'buyer' };
  const record = { userId: 'buyer', orderId: 'ORD-CANCEL', orderStatus: 'confirmed', paymentMethod: 'razorpay',
    paymentStatus: 'paid', totalAmount: 384, processedRefundAmount: 100 };
  t.mock.method(Order, 'findOne', async q => q.userId === record.userId && q.orderId === record.orderId ? record : null);
  t.mock.method(Order, 'findOneAndUpdate', async (filter, patch) => {
    assert.equal(filter.processedRefundAmount, 100);
    return Object.assign(record,patch);
  });
  const messages = observeOrderEmails(t);
  const cancel = load('@/app/api/orders/route').DELETE;
  const call = () => cancel(new Request('https://example.org/api/orders?orderId=ORD-CANCEL', { method: 'DELETE' }));
  assert.equal((await call()).status,200);
  assert.equal(record.orderStatus,'cancelled');
  assert.deepEqual(messages, [['ORD-CANCEL', 'cancelled', undefined]]);
  assert.equal(record.paymentStatus,'paid');
  assert.equal(record.refundStatus,'pending');
  assert.equal(record.refundAmount,284);
  assert.equal((await call()).status,400);
  record.orderStatus = 'delivered';
  assert.equal((await call()).status,400);
});

test('generic refund rejection checks the INR shortfall once and preserves the receipt for retry', async t => {
  const { submitRefund } = load('@/lib/refunds');
  const request = { id: 'same-approved-request', amount: 60100 };
  let submissions = 0;
  let balance = 58898;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/balance')) return Response.json({ balance, currency: 'INR', refund_credits: 0 });
    if (url.endsWith('/refund')) {
      submissions++;
      assert.equal(options.headers['X-Refund-Idempotency'], request.id);
      assert.deepEqual(JSON.parse(options.body), { amount: 60100, receipt: request.id, speed: 'normal' });
      return Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'invalid request sent' } }, { status: 400 });
    }
    if (url.includes('/refunds?')) return Response.json({ items: [] });
    return Response.json({ id: 'pay_demo', order_id: 'order_demo', amount: 60100,
      currency: 'INR', captured: true, status: 'captured', amount_refunded: 0 });
  });
  const send = () => submitRefund('pay_demo', 'order_demo', 60100, 0, request);
  const result = await send();
  assert.equal(result.status,409);
  assert.match((await result.json()).error,/₹12\.02 short/);
  assert.equal(submissions,1);
  balance = 65000;
  assert.doesNotMatch((await (await send()).json()).error,/short/);
  assert.equal(submissions,2);
});

test('refunds include the full payment and subtract only previously processed amounts', () => {
  const { remainingRefund, cancellationBalance } = load('@/lib/refundAmounts');
  for (const paymentMethod of ['razorpay', 'cash_on_delivery']) {
    const order = { paymentMethod, totalAmount: 1000.50 };
    assert.deepEqual(cancellationBalance(order), { refundStatus: 'pending', refundAmount: 1000.50 });
    assert.equal(cancellationBalance({ ...order, processedRefundAmount: 250 }).refundAmount, 750.50);
    assert.equal(cancellationBalance({ ...order, processedRefundAmount: 1000.50 }).refundStatus, 'refunded');
  }
  assert.equal(remainingRefund(100000, 97000), 3000);
  assert.equal(remainingRefund(100000, 99999), 1);
  assert.equal(remainingRefund(100000, 100000), 0);
  assert.equal(remainingRefund(100000, 100001), 0);
});

test('password reset claims the cooldown atomically and consumes the token while invalidating staff access', async t => {
  const User = load('@/lib/User').default;
  const originalKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'fixture';
  t.after(() => {
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
  });
  let claim;
  let tokenHash;
  let consumed = false;
  t.mock.method(User, 'findOneAndUpdate', async (filter, update) => {
    if (filter.email) {
      assert.ok(filter.$or);
      assert.ok(filter.$nor);
      if (claim) return null;
      claim = update.$set;
      tokenHash = claim.resetPasswordTokenHash;
      return { _id: 'fixture', email: 'buyer@example.org' };
    }
    assert.ok(filter.$nor);
    assert.equal(update.$inc.accessVersion, 1);
    if (consumed || filter.resetPasswordTokenHash !== tokenHash) return null;
    consumed = true;
    return { _id: 'fixture' };
  });
  let rawToken;
  let emails = 0;
  t.mock.method(global, 'fetch', async (_url, options) => {
    emails++;
    assert.match(JSON.parse(options.body).reply_to, /^support@/);
    rawToken = JSON.parse(options.body).text.match(/token=([a-f0-9]{64})/)[1];
    return Response.json({ id: 'fixture' });
  });
  const forgot = load('@/app/api/auth/forgot-password/route').POST;
  const reset = load('@/app/api/auth/reset-password/route').POST;
  await Promise.all([forgot(request({ email: 'buyer@example.org' })), forgot(request({ email: 'buyer@example.org' }))]);
  assert.equal(emails, 1);
  assert.equal(crypto.createHash('sha256').update(rawToken).digest('hex'), tokenHash);
  assert.equal((await reset(request({ token: rawToken, password: 'fixture-password' }))).status, 200);
  assert.equal((await reset(request({ token: rawToken, password: 'fixture-password' }))).status, 400);
});

test('only newly assigned staff can start setup and they have no staff permissions yet', async t => {
  const User = load('@/lib/User').default;
  const { authOptions: { callbacks } } = load('./lib/auth');
  const id = '1234567890abcdef12345678';
  const row = { _id: id, email: 'staff@example.org', role: 'support', emailVerified: true,
    provider: 'google', providerSubject: 'fixture', accessVersion: 1 };
  t.mock.method(User, 'findOne', () => ({ select() { return this; }, lean: async () => row }));
  t.mock.method(User, 'findById', () => ({ select() { return this; }, lean: async () => row }));
  const login = () => callbacks.jwt({ token: { email: row.email }, user: { id: 'fixture', email: row.email },
    account: { provider: 'google', providerAccountId: 'fixture' } });
  assert.equal((await login()).needsEnrollment, false);
  row.mfaSetupAllowed = true;
  const pending = await login();
  assert.equal(pending.needsEnrollment, true);
  assert.equal(pending.needsMfa, true);
  assert.equal(pending.role, 'user');
  row.accessVersion++;
  const revoked = await callbacks.jwt({ token: pending });
  assert.equal(revoked.needsEnrollment, false);
  assert.equal(revoked.staffId, undefined);
});

test('dashboard enrollment is private, encrypted, single-use and requires the assigned staff session', async t => {
  const User = load('@/lib/User').default;
  const previous = session.user;
  const old = process.env.NEXTAUTH_SECRET;
  process.env.NEXTAUTH_SECRET = 'test-only-encryption-secret';
  t.after(() => { session.user = previous; if (old === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = old; });
  const id = 'abcdefabcdefabcdefabcdef';
  const entry = { _id: id, email: 'newstaff@example.org', role: 'marketing', emailVerified: true, accessVersion: 1 };
  const { openSecret } = load('@/lib/staffMfa');
  t.mock.method(User, 'findOne', filter => ({ select() { return this; }, lean: async () =>
    filter._id === id && filter.accessVersion === entry.accessVersion && filter.mfaSetupAllowed === true && entry.mfaSetupAllowed && filter.mfaSecret === null && !entry.mfaSecret ? { ...entry } : null }));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (filter.accessVersion !== entry.accessVersion || entry.mfaSecret) return { modifiedCount: 0 };
    if (filter.mfaPending != null && filter.mfaPending !== entry.mfaPending) return { modifiedCount: 0 };
    Object.assign(entry, update.$set);
    for (const k of Object.keys(update.$unset || {})) delete entry[k];
    if (update.$inc) entry.accessVersion += update.$inc.accessVersion;
    return { modifiedCount: 1 };
  });
  const { POST } = load('@/app/api/staff/enrollment/route');
  const call = body => POST(new Request('https://example.org/api/staff/enrollment', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body) }));
  session.user = { id: 'customer', email: entry.email };
  assert.equal((await call({action:'start'})).status,403);
  session.user = { id, staffId:id, email:entry.email, needsEnrollment:true, accessVersion:1, signedInAt:Date.now() };
  // An existing staff account whose key went missing has no setup invitation.
  assert.equal((await call({action:'start'})).status,409);
  entry.mfaSetupAllowed = true;
  const start = await call({action:'start'});
  assert.equal(start.status,200);
  assert.equal(start.headers.get('cache-control'),'private, no-store');
  const {secret,qr} = await start.json();
  assert.match(qr,/^data:image\/png;base64,/);
  assert.notEqual(entry.mfaPending,secret);
  assert.equal(openSecret(id,entry.mfaPending), secret);
  assert.throws(() => openSecret('another-account',entry.mfaPending));
  const key = load('@/lib/staffMfa').base32Key(secret);
  const counter=Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest=crypto.createHmac('sha1',key).update(counter).digest();
  const code=String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
  assert.equal((await call({action:'confirm',code})).status,200);
  assert.equal(openSecret(id,entry.mfaSecret),secret);
  assert.equal(entry.mfaSetupAllowed,undefined);
  assert.equal(entry.mfaPending,undefined);
  assert.equal(entry.accessVersion,2);
  assert.equal((await call({action:'start'})).status,409);

  // After enrollment, a new sign-in still requires a fresh code.
  const { authOptions: { callbacks } } = load('./lib/auth');
  entry.provider = 'google';
  entry.providerSubject = 'fixture';
  t.mock.method(User, 'findOne', () => ({ select() { return this; }, lean: async () => entry }));
  t.mock.method(User, 'findById', () => ({ select() { return this; }, lean: async () => entry }));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (update.$set.lastStep && filter.$or[1].lastStep.$lt <= entry.lastStep) return { modifiedCount: 0 };
    Object.assign(entry, update.$set);
    return { modifiedCount: 1 };
  });
  const token = await callbacks.jwt({ token: { email: entry.email }, user: { id: 'fixture', email: entry.email },
    account: { provider: 'google', providerAccountId: 'fixture' } });
  assert.equal(token.needsEnrollment, false);
  assert.equal(token.needsMfa, true);
  assert.equal(token.role, 'user');
  const verify = code => callbacks.jwt({ token, trigger: 'update', session: { code } });
  assert.equal((await verify(code)).role, 'user');
  const nextStep = entry.lastStep + 1;
  t.mock.method(Date, 'now', () => nextStep * 30000);
  counter.writeBigUInt64BE(BigInt(nextStep));
  const nextDigest = crypto.createHmac('sha1', key).update(counter).digest();
  const fresh = String((nextDigest.readUInt32BE(nextDigest[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
  assert.equal((await verify(fresh)).role, entry.role);
});

test('order emails use separate recipients, a verified founder and escaped order details', async t => {
  const User = load('@/lib/User').default;
  const previous = { VERCEL_ENV: process.env.VERCEL_ENV, RESEND_API_KEY: process.env.RESEND_API_KEY };
  t.after(() => {
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.VERCEL_ENV = 'production';
  process.env.RESEND_API_KEY = 'offline-fixture';
  const jobs = [], sent = [], filters = [];
  t.mock.method(mocks['next/server'], 'after', fn => jobs.push(fn));
  t.mock.method(User, 'findOne', filter => {
    filters.push(filter);
    return { lean: async () => ({ email: 'founder@example.org' }) };
  });
  t.mock.method(global, 'fetch', async (url, opts) => {
    sent.push({ url, key: opts.headers['Idempotency-Key'], ...JSON.parse(opts.body) });
    return Response.json({ id: 'fixture' });
  });
  const { notifyOrder, notifyOrderChange, orderEmail } = load('@/lib/orderEmails');
  const order = {
    orderId: 'ORD-TEST', userEmail: 'buyer@example.org', orderStatus: 'confirmed', paymentMethod: 'cash_on_delivery',
    paymentStatus: 'pending', items: [{ quantity: 2, productName: 'Powder <em>test</em>', itemTotal: 598,
      selectedPricing: { quantity: 100, unit: 'gm' } }],
    subtotal: 598, shippingCost: 59, tax: 41, totalAmount: 698, adminNotes: 'Private notes',
    shippingAddress: { fullName: 'Test Person', phone: '0000000000', addressLine1: 'Private address', city: 'Test City' },
  };
  assert.equal(orderEmail('a@example.org,b@example.org'), null);
  assert.equal(orderEmail(['test@example.org']), null);
  assert.equal(orderEmail('  buyer@example.org  '),order.userEmail);
  notifyOrder(order, 'placed');
  notifyOrderChange(order, { ...order, orderStatus: 'shipped' });
  notifyOrderChange(order, { ...order, orderStatus: 'delivered' });
  notifyOrderChange(order, { ...order, orderStatus: 'cancelled' });
  notifyOrderChange(order, { ...order, refundStatus: 'pending' });
  notifyOrderChange(order, { ...order, refundStatus: 'refunded', refundAmount: 698 });
  notifyOrderChange(order, { ...order, adminNotes: 'New note' });
  notifyOrder({ ...order, paymentMethod: 'razorpay', processedRefundAmount: 100 }, 'refunded', 100);
  notifyOrder({ ...order, paymentMethod: 'razorpay', processedRefundAmount: 698 }, 'refunded', 598);
  assert.equal(sent.length, 0);
  for (const job of jobs) await job();
  assert.equal(sent.length, 9);
  assert.equal(new Set(sent.map(m => m.key)).size, 9);
  assert.deepEqual(filters, Array(2).fill({ role: 'founder', emailVerified: true }));
  const internal = sent.filter(m => m.to[0] === 'founder@example.org');
  assert.equal(internal.length,2);
  assert.match(internal[0].subject, /New order/);
  assert.match(internal[1].subject, /cancelled/);
  for (const mail of sent) {
    assert.equal(mail.url, 'https://api.resend.com/emails');
    assert.match(mail.subject,/ORD-TEST/);
    assert.equal(mail.to.length,1);
    const { inbox } = load('@/lib/email');
    assert.ok(mail.from.endsWith('<' + inbox.orders + '>'));
    assert.equal(mail.reply_to, internal.includes(mail) ? load('@/lib/brand').BRAND.email : inbox.orders);
    assert.match(mail.text,/₹698.00/);
    assert.doesNotMatch(mail.html,/<em>test|Private notes/);
    assert.match(mail.html,/&lt;em&gt;/);
    if (internal.includes(mail)) {
      assert.match(mail.text,/Private address/);
      assert.match(mail.text,/admin\/orders/);
    } else {
      assert.equal(mail.to[0],order.userEmail);
      assert.doesNotMatch(mail.text,/Private address|founder@example.org/);
      assert.match(mail.text,/my-orders/);
    }
  }
  assert.match(sent[0].text,/pay ₹698.00/i);
  assert.match(sent.at(-2).subject,/Partial refund/);
  assert.match(sent.at(-2).text,/₹100.00/);
  assert.match(sent.at(-1).text,/₹598.00/);

  // Missing founder configuration must not prevent customer delivery or fall back to staff.
  t.mock.method(User, 'findOne', () => ({ lean: async () => null }));
  const warnings = t.mock.method(console, 'warn', () => {});
  notifyOrder({ ...order, orderId: 'ORD-NO-FOUNDER' }, 'placed');
  await jobs.at(-1)();
  assert.equal(sent.length,10);
  assert.deepEqual(sent.at(-1).to, [order.userEmail]);
  assert.equal(warnings.mock.callCount(),1);
});

test('staff status changes notify once after a successful write and COD refund confirmation', async t => {
  const oldAuth = mocks['@/lib/adminAuth'];
  mocks['@/lib/adminAuth'] = { requireAdmin: async () => ({ ok: true }) };
  t.after(() => { if (oldAuth) mocks['@/lib/adminAuth'] = oldAuth; else delete mocks['@/lib/adminAuth']; });
  const fixture = { orderId: 'ORD-TEST', paymentMethod: 'cash_on_delivery', paymentStatus: 'paid',
    orderStatus: 'confirmed', totalAmount: 500, userEmail: 'buyer@example.org' };
  t.mock.method(Order, 'findOne', async () => ({ ...fixture }));
  t.mock.method(Order, 'findOneAndUpdate', async (query, patch) => {
    if (query.deliveryAttemptedAt === null && fixture.deliveryAttemptedAt) return null;
    if (query.refundStatus && fixture.refundStatus !== query.refundStatus) return null;
    return Object.assign(fixture, patch.$set ?? patch);
  });
  const queued = [];
  const previousKey = process.env.RESEND_API_KEY;
  const previousEnv = process.env.VERCEL_ENV;
  process.env.RESEND_API_KEY = 'mock';
  process.env.VERCEL_ENV = 'production';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    process.env.VERCEL_ENV = previousEnv;
  });
  t.mock.method(mocks['next/server'], 'after', () => queued.push(fixture.refundStatus === 'refunded' ? 'refunded' : fixture.orderStatus));
  const { PUT } = load('@/app/api/orders/route');
  const change = body => PUT(request({ orderId: fixture.orderId, ...body }));
  const missed = () => change({ action: 'missed-delivery' });
  assert.equal((await missed()).status,409);
  assert.equal((await change({ orderStatus: 'shipped' })).status,200);
  assert.equal((await missed()).status,200);
  assert.equal(fixture.orderStatus, 'shipped');
  assert.equal((await missed()).status,409);
  for (const orderStatus of ['shipped','delivered']) assert.equal((await change({ orderStatus })).status,200);
  assert.equal((await change({ orderStatus:'shipped' })).status,409);
  assert.equal((await change({ orderStatus:'cancelled' })).status,200);
  assert.equal((await change({ refundStatus:'refunded' })).status,200);
  assert.equal((await change({ refundStatus:'refunded' })).status,409);
  assert.deepEqual(queued,['shipped','shipped','delivered','cancelled','cancelled','refunded']);
});

function captureNotices(t) {
  const previous = { VERCEL_ENV: process.env.VERCEL_ENV, RESEND_API_KEY: process.env.RESEND_API_KEY };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.VERCEL_ENV = 'production';
  process.env.RESEND_API_KEY = 'fixture';
  const jobs = [], sent = [];
  t.mock.method(mocks['next/server'], 'after', job => jobs.push(job));
  t.mock.method(global, 'fetch', async (_url, options) => {
    sent.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] });
    return Response.json({ id: 'fixture' });
  });
  return async () => {
    await Promise.all(jobs.splice(0).map(fn => fn()));
    return sent.splice(0);
  };
}

test('enquiries get a shared reference and a private team copy with customer Reply-To', async t => {
  const flush = captureNotices(t);
  const { BRAND } = load('@/lib/brand');
  const { inbox } = load('@/lib/email');
  const Enquiry = load('@/models/Enquiry').default;
  t.mock.method(Enquiry.prototype, 'save', async function () { return this; });
  const { POST } = load('@/app/api/enquiries/route');
  const submit = email => POST(new Request('https://example.org/api/enquiries', {
    method: 'POST', body: JSON.stringify({ name: 'Test', phone: '9876543210',
      email, product: 'Moringa', message: '<strong>Test</strong>' }),
  }));
  assert.equal((await submit('x@example.org,b@example.org')).status, 400);
  assert.deepEqual(await flush(), []);
  const response = await submit('buyer@example.org');
  assert.equal(response.status, 201);
  const reference = (await response.json()).data.id.toUpperCase();
  const [team, customer] = await flush();
  assert.deepEqual(team.to, [BRAND.email]);
  assert.equal(team.reply_to, 'buyer@example.org');
  assert.deepEqual(customer.to, ['buyer@example.org']);
  assert.equal(customer.reply_to, inbox.support);
  for (const message of [team, customer]) {
    assert.ok(message.subject.includes(reference));
    assert.ok(message.from.includes('<' + inbox.support + '>'));
    assert.match(message.html, /&lt;strong&gt;Test/);
  }
  assert.doesNotMatch(customer.text, /9876543210|admin\//);
});

test('refund, delivery and security emails route separately and keep team details private', async t => {
  const flush = captureNotices(t);
  const { inbox } = load('@/lib/email');
  const { notifyRefund, notifyMissedDelivery, notifySecurity, notifyCancelledPayment } = load('@/lib/notifications');
  const buyer = 'customer@example.org';
  const order = { orderId: 'TEST', userEmail: buyer };
  const request = { id: 'fixture', amount: 10000 };
  notifyRefund(order, request, 'requested');
  notifyRefund(order, request, 'rejected', 'Outside <window>');
  notifyRefund(order, request, 'failed');
  notifyRefund(order, request, 'uncertain');
  notifyRefund(order, request, 'pending');
  notifyMissedDelivery(order);
  notifyCancelledPayment(order);
  notifySecurity(buyer, 'Password updated', false);
  notifySecurity('staff@example.org', 'Staff role changed', true);
  const sent = await flush();
  assert.equal(new Set(sent.map(item => item.key)).size, 12);
  assert.equal(sent.filter(item => item.to[0] === inbox.finance).length, 4);
  assert.equal(sent.filter(item => item.to[0] === inbox.security).length, 1);
  const customer = sent.filter(item => item.to[0] === buyer);
  assert.deepEqual(customer.map(item => item.reply_to), [inbox.orders, inbox.support, inbox.support,
    inbox.orders, inbox.orders, inbox.security]);
  assert.match(customer[1].html, /Outside &lt;window&gt;/);
  for (const item of sent) {
    assert.equal(item.to.length, 1);
    if (item.to[0] === buyer) assert.doesNotMatch(item.text, /admin\/|fixture|staff@example/);
  }
});

test('product gallery uploads require staff access and edits preserve the chosen cover and order', async t => {
  const priorAuth = mocks['@/lib/adminAuth'];
  const priorCloud = mocks['@/lib/cloudinary'];
  t.after(() => {
    if (priorAuth) mocks['@/lib/adminAuth'] = priorAuth;
    else delete mocks['@/lib/adminAuth'];
    if (priorCloud) mocks['@/lib/cloudinary'] = priorCloud;
    else delete mocks['@/lib/cloudinary'];
  });
  let authorized = false;
  mocks['@/lib/adminAuth'] = { requireAdmin: async () => authorized
    ? { ok: true }
    : { ok: false, response: new Response(null, { status: 403 }) } };
  const first = 'https://res.cloudinary.com/demo/image/upload/products/front.webp';
  const second = 'https://res.cloudinary.com/demo/image/upload/products/back.webp';
  const uploading = t.mock.fn(async () => ({ secure_url: first }));
  mocks['@/lib/cloudinary'] = { uploader: { upload: uploading } };
  const upload = load('@/app/api/product/photos/route').POST;
  const data = new FormData();
  data.set('photo', new File(['fixture bytes'], 'front.webp', { type: 'image/webp' }));
  assert.equal((await upload({})).status, 403);
  assert.equal(uploading.mock.callCount(), 0);
  authorized = true;
  assert.deepEqual(await (await upload({ headers: new Headers(), formData: async () => data })).json(), { url: first });

  let saved;
  t.mock.method(Product, 'findOne', async () => null);
  t.mock.method(Product, 'create', async fields => {
    saved = new Product(fields).toObject();
    return saved;
  });
  t.mock.method(Product, 'findByIdAndUpdate', async (_id, fields) => {
    saved = { ...saved, ...fields };
    return saved;
  });
  const create = load('@/app/api/product/route').POST;
  const update = load('@/app/api/product/[id]/route').PUT;
  const params = { params: Promise.resolve({ id: productId }) };
  assert.equal((await create(request({
    name: 'Moringa Powder', description: 'Milled leaves', pricing, galleryImages: [first, second],
  }))).status, 201);
  assert.equal(saved.image, first);
  assert.deepEqual(saved.galleryImages, [first, second]);
  assert.equal((await update(request({ galleryImages: [second, first] }), params)).status, 200);
  assert.equal(saved.image, second);
  const { productPhotos } = load('@/lib/productGallery');
  assert.deepEqual(productPhotos(saved).map(photo => photo.src), [second, first]);
  assert.equal((await update(request({ galleryImages: [] }), params)).status, 400);
  assert.equal((await update(request({ galleryImages: ['https://invalid.example/image.png'] }), params)).status, 400);
  assert.equal((await update(request({ description: 'New description' }), params)).status, 200);
  assert.deepEqual(saved.galleryImages, [second, first]);
  assert.deepEqual(productPhotos({ ...saved, galleryImages: undefined, details: { labelImage: first } })
    .slice(0, 2).map(photo => photo.src), [second, first]);
});
