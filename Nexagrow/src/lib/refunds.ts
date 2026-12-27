import { Order, type RefundRequest } from '@/models/Order';
import { checkoutCredentials } from './razorpayConfig';
import { notifyRefund } from './notifications';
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
  // Only the first transition can send a pending or failure notice, including webhook retries.
  const updated = await Order.findOneAndUpdate({
    razorpayPaymentId: refund.payment_id,
    'refundRequest.state': refund.status === 'pending' ? 'submitting' : { $in: ['submitting','pending'] },
    'refundRequest.amount': refund.amount,
    $or: match,
  }, { $set: {
    'refundRequest.providerId': refund.id,
    'refundRequest.state': refund.status,
    ...(refund.status === 'pending' ? {} : { 'refundRequest.finishedAt': new Date() }),
  } }, { new: true, projection: { orderId: 1, userEmail: 1, refundRequest: 1 } });
  if (updated?.refundRequest && (refund.status === 'pending' || refund.status === 'failed')) {
    notifyRefund(updated, updated.refundRequest, refund.status);
  }
  return Response.json({ state: refund.status });
}

// Razorpay can return a generic HTTP 400 when fees leave too little balance.
// Check after rejection only. Existing refunds must still reconcile at low balance.
async function balanceWarning(authorization: string, amount: number) {
  try {
    const response = await fetch('https://api.razorpay.com/v1/balance', {
      headers: { authorization }, cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return;
    const { currency, balance, refund_credits } = await response.json();
    if (currency !== 'INR' || !Number.isSafeInteger(balance) || balance >= amount || refund_credits) return;
    const shortfall = ((amount - balance) / 100).toFixed(2);
    return 'Razorpay rejected the refund. Available balance is ₹' + shortfall +
      ' short. Check the balance, then retry this request.';
  } catch {
    return;
  }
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
    if (!response.ok) {
      console.warn('Razorpay refund API error', { operation: post ? 'submit' : 'lookup', status: response.status });
      if (post && response.status === 400) {
        const warning = await balanceWarning(authorization, request.amount);
        return Response.json({ error: warning ||
          'Razorpay rejected the request. Check the payment and available refund balance before retrying.' },
          { status: 409 });
      }
      throw Error('Provider status uncertain');
    }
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
  const result = existing || await call('/refund', true);
  if (result instanceof Response) return result;
  const refund: ProviderRefund = result;
  if (refund.payment_id !== paymentId || refund.amount !== request.amount ||
      refund.receipt !== request.id) throw Error('Refund mismatch');
  return syncRefund(refund);
}
