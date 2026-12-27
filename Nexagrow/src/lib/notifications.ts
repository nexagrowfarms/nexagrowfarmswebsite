import { randomUUID } from 'node:crypto';
import { BRAND } from './brand';
import { inbox, scheduleNotice } from './email';
import type { IOrder, RefundRequest } from '@/models/Order';

const myOrders = { path: '/my-orders', label: 'Check My Orders' };
const queue = { path: '/admin/staff', label: 'Review the refund queue' };

type EnquiryInfo = {
  name: string; email: string; phone: string; product: string;
  quantity: string; price: string; message: string;
};

export function notifyEnquiry(id: string, enquiry: EnquiryInfo) {
  const reference = 'ENQ-' + id.toUpperCase();
  const title = 'New enquiry · ' + reference;
  const details = ['Product: ' + enquiry.product, 'Quantity: ' + enquiry.quantity,
    'Price range: ' + enquiry.price, 'Message:\n' + enquiry.message];

  scheduleNotice('enquiry/' + id + '/team', {
    sender: 'support', to: BRAND.email, replyTo: enquiry.email, title,
    lines: ['Customer: ' + enquiry.name, enquiry.email, enquiry.phone, ...details],
    link: { path: '/admin/enquiries', label: 'Open enquiries' },
  });
  scheduleNotice('enquiry/' + id + '/customer', {
    sender: 'support', to: enquiry.email, title: 'We received your enquiry · ' + reference,
    lines: ['Thanks for getting in touch. Our team will reply within 24 hours.',
      'Here’s a copy of your enquiry.', ...details,
      'Reply to this email if you’d like to add anything.'],
  });
}

export function notifySecurity(email: string, change: string, staff: boolean) {
  if (!email) return;
  const key = 'security/' + randomUUID();
  const time = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
  scheduleNotice(key + '/account', {
    sender: 'security', to: email, title: 'Account security update',
    lines: [change, time, 'If you didn’t expect this change, contact ' + inbox.security +
      ' immediately. Never share a password or authenticator code.'],
  });
  if (staff) scheduleNotice(key + '/team', {
    sender: 'security', to: inbox.security, title: 'Staff access updated',
    lines: ['Account: ' + email, change, time],
    link: { path: '/admin/staff', label: 'Check staff access' },
  });
}

export function notifyMissedDelivery(order: Pick<IOrder,'orderId'|'userEmail'>) {
  if (!order.userEmail) return;
  scheduleNotice('delivery/' + order.orderId + '/missed', {
    sender: 'orders', to: order.userEmail, title: 'Delivery attempt missed · ' + order.orderId,
    lines: ['Our delivery partner couldn’t complete your delivery.',
      'Please reply with a convenient time for another attempt and confirm that your phone number is up to date.'],
    link: myOrders,
  });
}

export function notifyCancelledPayment(order: Pick<IOrder, 'orderId'>) {
  scheduleNotice('payment/' + order.orderId + '/cancelled', {
    sender: 'orders', to: inbox.finance, replyTo: inbox.finance,
    title: 'Payment on cancelled order · ' + order.orderId,
    lines: ['Order ' + order.orderId + ' has a payment awaiting refund.',
      'Check the outstanding balance and any existing refund requests before taking action.'],
    link: { path: '/admin/orders', label: 'Review the order' },
  });
}

type RefundEvent = 'requested' | 'rejected' | 'failed' | 'pending' | 'uncertain';
type RefundOrder = Pick<IOrder,'orderId'|'userEmail'>;
export function notifyRefund(order: RefundOrder, request: Pick<RefundRequest,'id'|'amount'>,
  event: RefundEvent, explanation?: string) {
  const key = 'refund/' + request.id + '/' + event;
  const amount = (request.amount / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
  const reference = 'Order ' + order.orderId + ' · ' + amount;
  if (event === 'requested' || event === 'failed' || event === 'uncertain') {
    const subject = { requested: 'Refund awaiting review', failed: 'Refund failed', uncertain: 'Check refund status' };
    scheduleNotice(key + '/finance', {
      sender: 'orders', to: inbox.finance, replyTo: inbox.finance, title: subject[event] + ' · ' + order.orderId,
      lines: [reference, 'Request reference: ' + request.id, event === 'requested'
        ? 'Review the request and the customer’s reason in the staff dashboard.'
        : 'Check the provider status and the existing request before taking further action.'], link: queue,
    });
  }
  if (!order.userEmail || event === 'uncertain') return;
  const updates = {
    requested: ['Refund request received', 'We’ll review your request and email you with an update. You can check its status in My Orders.'],
    rejected: ['Refund request declined', 'We couldn’t approve your refund request.'],
    pending: ['Refund in progress', 'Your refund is still being processed. You don’t need to submit another request. We’ll email you when it’s complete.'],
    failed: ['Refund delayed', 'The payment provider couldn’t complete your refund. Our team will need to review it. Please contact support with your order ID for an update.'],
  };
  const [title, body] = updates[event];
  const lines = [reference, body];
  if (event === 'rejected') {
    if (explanation) lines.push('Reason: ' + explanation);
    lines.push('Reply to this email with your order ID if you’d like us to review the decision.');
  }
  scheduleNotice(key + '/customer', {
    sender: event === 'rejected' || event === 'failed' ? 'support' : 'orders',
    to: order.userEmail, title: title + ' · ' + order.orderId, lines, link: myOrders,
  });
}
