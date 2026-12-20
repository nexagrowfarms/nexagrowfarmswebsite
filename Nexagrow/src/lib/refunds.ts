import { Order, type RefundRequest } from '@/models/Order';
import { checkoutCredentials } from './razorpayConfig';
import { reconcile } from './razorpay';

interface ProviderRefund {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string;
}

export async function syncRefund(refund: ProviderRefund) {
  if (!refund?.payment_id || !refund.id || refund.currency !== 'INR' ||
      !Number.isSafeInteger(refund.amount) || !['processed','failed','pending'].includes(refund.status)) {
    throw Error('Invalid provider response');
  }
  if (refund.status === 'processed') {
    const result = await reconcile(refund.payment_id, undefined, refund.id);
    if (!result.ok) return result;
  }
  const match = [{ 'refundRequest.providerId': refund.id },
    ...(refund.receipt ? [{ 'refundRequest.id': refund.receipt }] : [])];
  await Order.updateOne({
    razorpayPaymentId: refund.payment_id,
    'refundRequest.state': { $in: ['submitting','pending'] },
    'refundRequest.amount': refund.amount,
    $or: match,
  }, { $set: {
    'refundRequest.providerId': refund.id,
    'refundRequest.state': refund.status,
    ...(refund.status === 'pending' ? {} : { 'refundRequest.finishedAt': new Date() }),
  } });
  return Response.json({ state: refund.status });
}

export async function submitRefund(paymentId: string, orderId: string, total: number,
  processed: number, request: RefundRequest) {
  const keys = checkoutCredentials();
  if (!keys || !/^pay_[a-zA-Z0-9]+$/.test(paymentId)) throw Error('Missing payment configuration');
  const endpoint = 'https://api.razorpay.com/v1/payments/' + paymentId;
  const authorization = 'Basic ' + Buffer.from(keys.key_id + ':' + keys.key_secret).toString('base64');
  async function call(path: string, post = false) {
    const response = await fetch(endpoint + path, {
      method: post ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { authorization, ...(post ? {
        'Content-Type': 'application/json', 'X-Refund-Idempotency': request.id,
      } : {}) },
      body: post ? JSON.stringify({ amount: request.amount, receipt: request.id, speed: 'normal' }) : undefined,
    });
    if (!response.ok) throw Error('Provider status uncertain');
    return response.json();
  }
  const payment = await call('');
  if (payment.id !== paymentId || payment.order_id !== orderId || payment.currency !== 'INR' ||
      payment.amount !== total) throw Error('Payment mismatch');
  const refunds: ProviderRefund[] = (await call('/refunds?count=100')).items;
  const existing = refunds.find(r => r.receipt === request.id || (request.providerId && r.id === request.providerId));
  if (!existing && (request.providerId || refunds.length >= 100 || payment.status !== 'captured' ||
      payment.captured !== true || payment.amount_refunded !== processed ||
      refunds.some(r => r.status === 'pending') || request.amount > total - processed)) {
    throw Error('Check payment and outstanding refunds');
  }
  const refund: ProviderRefund = existing || await call('/refund', true);
  if (refund.payment_id !== paymentId || refund.amount !== request.amount ||
      refund.receipt !== request.id) throw Error('Refund mismatch');
  return syncRefund(refund);
}
