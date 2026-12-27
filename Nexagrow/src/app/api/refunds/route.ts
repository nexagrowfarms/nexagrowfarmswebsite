import { remainingRefund } from '@/lib/refundAmounts';
import { notifyRefund } from '@/lib/notifications';
import { randomUUID } from 'node:crypto';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSessionStaff } from '@/lib/adminAuth';
import { connectDB } from '@/lib/db';
import { Order, type RefundRequest } from '@/models/Order';
import { operations } from '@/lib/roles';
import { enrolledKey, verifyStaffCode } from '@/lib/staffMfa';
import { submitRefund } from '@/lib/refunds';
import { checkoutCredentials } from '@/lib/razorpayConfig';

const error = (message: string, status = 400) => Response.json({ error: message }, { status });
const conflict = () => error('Order changed. Refresh before continuing.', 409);
const active = ['requested', 'submitting', 'pending'];

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!operations(session?.user.role) || !await isSessionStaff(session)) return error('Manager required', 403);
  const orders = await Order.find({
    paymentMethod: 'razorpay', paymentStatus: 'paid',
    $or: [{ refundRequest: { $exists: true } }, { refundStatus: 'pending' }],
  }, 'orderId totalAmount processedRefundAmount refundRequest refundHistory refundStatus paymentMethod paymentStatus')
    .sort({ updatedAt: -1 }).lean();
  return Response.json({ orders }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return error('Sign in first', 401);
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return error('JSON required', 415);
  const data = await req.json().catch(() => null);
  if (typeof data?.orderId !== 'string' || !data.orderId || data.orderId.length > 100) return error('Invalid order');
  const staff = (operations(session.user.role) || session.user.role === 'support') && await isSessionStaff(session);
  const manager = staff && operations(session.user.role);
  if (data.action !== 'request' && data.action !== 'quote' && !manager) return error('Manager required', 403);
  if (!await connectDB()) return error('Database unavailable', 503);
  const order = await Order.findOne({ orderId: data.orderId, ...(staff ? {} : { userId: session.user.id }) });
  if (!order) return error('Order unavailable', 404);
  if (order.paymentMethod !== 'razorpay' || order.paymentStatus !== 'paid' ||
      !order.razorpayPaymentId || !order.razorpayOrderId || order.currency !== 'INR') {
    return error('Only captured Razorpay payments are eligible.');
  }
  const total = Math.round(order.totalAmount * 100);
  const processed = Math.round((order.processedRefundAmount || 0) * 100);
  const maximum = remainingRefund(total, processed);
  const previous: RefundRequest | undefined = order.refundRequest;
  const filter = {
    _id: order._id, paymentStatus: 'paid', razorpayPaymentId: order.razorpayPaymentId,
    processedRefundAmount: order.processedRefundAmount ?? null,
    'refundRequest.id': previous?.id ?? null, 'refundRequest.state': previous?.state ?? null,
  };
  const actor = staff ? session.user.staffId : session.user.id;
  if (data.action === 'request' || data.action === 'quote') {
    if (previous?.id !== data.id || (previous && active.includes(previous.state))) return conflict();
    if (order.refundStatus === 'refunded') return error('Refund already completed.');
    if (data.action === 'quote') return Response.json({ total, processed, maximum });
    if (!Number.isSafeInteger(data.amount) || data.amount <= 0 || data.amount > maximum ||
        typeof data.reason !== 'string' || !data.reason.trim() || data.reason.length > 500) {
      return error('Check refund amount and reason.');
    }

    const id = randomUUID();
    const result = await Order.updateOne(filter, {
      $set: {
        ...(order.refundStatus === 'pending' ? { refundAmount: maximum / 100 } : {}),
        refundRequest: { id, amount: data.amount, reason: data.reason.trim(),
          state: 'requested', requestedBy: actor, requestedAt: new Date() } },
      ...(previous ? { $push: { refundHistory: previous } } : {}),
    });
    if (!result.modifiedCount) return conflict();
    notifyRefund(order, { id, amount: data.amount }, 'requested');
    return Response.json({ state: 'requested' });
  }
  if (!previous || previous.id !== data.id) return conflict();
  const review = { 'refundRequest.reviewedBy': actor, 'refundRequest.reviewedAt': new Date() };
  if (data.action === 'reject' && previous.state === 'requested') {
    const explanation = typeof data.explanation === 'string' ? data.explanation.trim() : '';
    if (!explanation || explanation.length > 300) return error('Enter a customer-facing reason in 1–300 characters.');
    const result = await Order.updateOne(filter, { $set: {
      ...review, 'refundRequest.state': 'rejected', 'refundRequest.explanation': explanation,
    } });
    if (!result.modifiedCount) return conflict();
    notifyRefund(order, previous, 'rejected', explanation);
    return Response.json({ state: 'rejected' });
  }
  const first = previous.state === 'requested' && data.action === 'approve';
  if (!first && !(data.action === 'retry' && ['submitting','pending'].includes(previous.state))) return conflict();
  if (!checkoutCredentials()) return error('Check Razorpay credentials and webhook configuration.', 503);
  if (first && (previous.amount > maximum || order.refundStatus === 'refunded')) {
    return error('Balance changed. Reject this request and check the remaining balance.', 409);
  }
  const key = await enrolledKey(session.user.staffId!);
  if (!key || !await verifyStaffCode(session.user.staffId!, key, data.code)) return error('Enter a fresh authenticator code.', 403);
  if (first) {
    const result = await Order.updateOne(filter, { $set: { ...review, 'refundRequest.state': 'submitting' } });
    if (!result.modifiedCount) return conflict();
  }
  try {
    const response = await submitRefund(order.razorpayPaymentId, order.razorpayOrderId, total, processed, previous);
    if (!response.ok && first) notifyRefund(order, previous, 'uncertain');
    return response;
  } catch {
    if (first) notifyRefund(order, previous, 'uncertain');
    return error('Check Razorpay. Use Check / retry on this same request if its status is uncertain.', 503);
  }
}
