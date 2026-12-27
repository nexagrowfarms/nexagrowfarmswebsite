import { notifyCancelledPayment } from './notifications';
import { after } from 'next/server';
import { BRAND } from '@/lib/brand';
import { sendEmail, escapeHtml, inbox } from '@/lib/email';
import User from '@/lib/User';
import { type IOrder, OrderStatus, PaymentMethod, PaymentStatus } from '@/models/Order';

type Event = 'placed' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
type Audience = 'customer' | 'founder';
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const money = (amount: number) => inr.format(amount);

// Checkout allows a contact email different from the user's sign-in address.
export function orderEmail(input: unknown, fallback?: string | null) {
  const address = input || fallback;
  if (typeof address !== 'string') return null;
  const email = address.trim();
  return email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : null;
}

function message(order: IOrder, event: Event, audience: Audience, refund: number) {
  const founder = audience === 'founder';
  const cod = order.paymentMethod === PaymentMethod.CashOnDelivery;
  const paid = order.paymentStatus === PaymentStatus.Paid;
  const partial = (order.processedRefundAmount ?? refund) < order.totalAmount;
  const titles = {
    placed: founder ? 'New order' : 'Order confirmed',
    shipped: 'Order shipped',
    delivered: 'Order delivered',
    cancelled: 'Order cancelled',
    refunded: partial ? 'Partial refund processed' : 'Refund processed',
  };
  const { orderId, shippingAddress: address } = order;
  const total = money(order.totalAmount);
  const intro = {
    placed: founder ? 'A new order is ready for fulfilment.' :
      cod ? `Thank you for your order. Please pay ${total} when it arrives.` :
        `Thank you for your order. We received your payment of ${total}.`,
    shipped: 'Your order has shipped and is on its way to you.',
    delivered: 'Your order has been marked as delivered. If it hasn’t arrived, please contact us with your order ID.',
    cancelled: founder ? 'This order has been cancelled.' :
      order.refundStatus === 'pending' ? 'Your order has been cancelled. We’ll email you when the refund is processed.' :
        'Your order has been cancelled.',
    refunded: cod ? `We’ve recorded a refund of ${money(refund)} for your order.` :
      `A refund of ${money(refund)} has been processed to your original payment method. Your bank may take time to show the credit.`,
  };
  const title = titles[event];
  const lines = order.items.map(item => {
    const pack = item.selectedPricing;
    const size = pack.sizeLabel || `${pack.quantity} ${pack.unit}`;
    return `${item.quantity} × ${item.productName} (${size}) · ${money(item.itemTotal)}`;
  });
  const payment = (cod ? 'Cash on delivery' : 'Online') + ' · ' +
    (paid ? 'Paid' : cod && event !== 'cancelled' ? 'Pay on delivery' : 'Payment not recorded');
  const details = [
    ...lines,
    '',
    'Subtotal: ' + money(order.subtotal),
    'Shipping: ' + money(order.shippingCost),
    'GST: ' + money(order.tax),
    'Order total: ' + total,
    'Payment: ' + payment,
  ];
  if (event === 'refunded') details.push('Total refunded: ' + money(order.processedRefundAmount ?? refund));
  if (founder) {
    details.push('', 'Customer: ' + address.fullName, order.userEmail || '', address.phone,
      [address.addressLine1, address.addressLine2, address.city, address.state, address.pincode].filter(Boolean).join(', '));
    if (address.landmark) details.push('Landmark: ' + address.landmark);
    if (event === 'cancelled' && order.cancellationReason) details.push('Cancellation reason: ' + order.cancellationReason);
    if (order.refundStatus === 'pending') details.push('Refund pending: ' + money(order.refundAmount || 0));
  }
  const link = BRAND.url + (founder ? '/admin/orders' : '/my-orders');
  const action = founder ? 'Open orders dashboard' : 'View my orders';
  const subject = `${BRAND.shortName} · ${title} · ${orderId}`;
  const text = [subject, '', intro[event], '', ...details, '', action + ': ' + link, inbox.orders].join('\n');
  const html = `<div style="max-width:560px;margin:auto;font:16px/1.5 Arial,sans-serif;color:#183829">
    <p>${escapeHtml(BRAND.name)}</p>
    <h1 style="font-size:23px">${title}</h1>
    <strong>${escapeHtml(orderId)}</strong>
    <p>${escapeHtml(intro[event])}</p>
    <div style="background:#f4f5ec;padding:18px;border-radius:10px">${details.map(escapeHtml).join('<br>')}</div>
    <p><a style="color:#204735" href="${link}">${action}</a></p>
    <p>Questions? <a href="mailto:${inbox.orders}">${inbox.orders}</a></p>
  </div>`;
  return { subject, text, html };
}

async function deliver(order: IOrder, event: Event, audience: Audience, refund: number) {
  let recipient = order.userEmail;
  if (audience === 'founder') {
    const founder = await User.findOne({ role: 'founder', emailVerified: true }, 'email')
      .lean<{ email: string } | null>();
    if (!founder) {
      console.warn('[Order email] No verified Founder assigned', { orderId: order.orderId, event });
      return;
    }
    recipient = founder.email;
  }
  const to = orderEmail(recipient);
  if (!to) throw Error('No eligible recipient');
  const revision = event === 'refunded' ? '/' + Math.round((order.processedRefundAmount ?? 0) * 100) : '';
  await sendEmail({ to, sender: 'orders', replyTo: audience === 'founder' ? BRAND.email : inbox.orders,
    ...message(order, event, audience, refund) },
    `order/${order.orderId}/${event}/${audience}${revision}`);
}

// Schedule only after a successful database transition. A mail outage must not fail checkout.
export function notifyOrder(order: IOrder, event: Event, refund = 0) {
  if (process.env.VERCEL_ENV === 'preview') return;
  if (!process.env.RESEND_API_KEY?.trim()) {
    console.error('[Order email] Missing Resend configuration');
    return;
  }
  if (event === 'cancelled' && order.refundStatus === 'pending') notifyCancelledPayment(order);
  const audiences: Audience[] = event === 'placed' || event === 'cancelled' ? ['customer', 'founder'] : ['customer'];
  after(async () => {
    await Promise.all(audiences.map(async audience => {
      try {
        await deliver(order, event, audience, refund);
      } catch {
        console.error('[Order email] Send failed', { orderId: order.orderId, event, audience });
      }
    }));
  });
}

export function notifyOrderChange(before: IOrder, order: IOrder) {
  if (before.orderStatus !== order.orderStatus) {
    if (order.orderStatus === OrderStatus.Shipped) notifyOrder(order, 'shipped');
    if (order.orderStatus === OrderStatus.Delivered) notifyOrder(order, 'delivered');
    if (order.orderStatus === OrderStatus.Cancelled) notifyOrder(order, 'cancelled');
  }
  if (order.refundStatus === 'refunded' && before.refundStatus !== 'refunded') {
    notifyOrder(order, 'refunded', order.refundAmount ?? order.totalAmount);
  }
}
