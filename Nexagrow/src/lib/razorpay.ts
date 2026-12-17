import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { NextResponse } from 'next/server';
import { connectDB } from './db';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '@/models/Order';
import { Cart } from '@/models/Cart';

export function validSignature(secret: string, body: string, signature: unknown) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function reconcile(paymentId: string, owner?: { userId: string; razorpayOrderId: string }, refundEvent = false) {
  if (!/^pay_[a-zA-Z0-9]+$/.test(paymentId)) return fail('Invalid payment ID', 400);
  const key_id = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
  const key_secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!key_id || !key_secret || !await connectDB()) return fail('Verification unavailable', 503);
  const { payments } = new Razorpay({ key_id, key_secret });
  const payment = await payments.fetch(paymentId);
  if (payment.id !== paymentId || !payment.order_id || payment.currency !== 'INR' ||
      (owner && owner.razorpayOrderId !== payment.order_id)) return fail('Payment mismatch', 400);

  const query = { ...owner, razorpayOrderId: payment.order_id, paymentMethod: PaymentMethod.Razorpay };
  const order = await Order.findOne(query);
  if (!order) return fail('Order not found', 404);
  if (Math.round(order.totalAmount * 100) !== Number(payment.amount) || order.currency !== 'INR')
    return fail('Payment amount or currency mismatch', 400);
  if (payment.status === 'authorized')
    return NextResponse.json({ pending: true, orderId: order.orderId }, { status: 202 });

  if (payment.status !== 'refunded' && (payment.status !== 'captured' || payment.captured !== true))
    return fail('Payment not captured', 400);

  let processed = 0;
  if (refundEvent || payment.status === 'refunded' || Number(payment.amount_refunded) > 0) {
    const refunds = await payments.fetchMultipleRefund(paymentId, { count: 100 });
    processed = refunds.items.reduce((sum, refund) =>
      refund.status === 'processed' && refund.payment_id === paymentId && refund.currency === 'INR'
        ? sum + Number(refund.amount) : sum, 0);
    if (!Number.isSafeInteger(processed) || processed > Number(payment.amount) ||
        (refundEvent && !processed)) return fail('Refund needs review', 503);
  }
  const refundStarted = payment.status === 'refunded' || Number(payment.amount_refunded) > 0 || processed > 0;
  const fullRefund = payment.status === 'refunded' || Number(payment.amount_refunded) === Number(payment.amount);
  const refunded = processed === Number(payment.amount);

  // A cancellation can race capture. Retry against the winning state without reopening the order.
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = attempt ? await Order.findById(order._id) : order;
    if (!current || (current.razorpayPaymentId && current.razorpayPaymentId !== paymentId))
      return fail('Payment conflict', 409);
    const cancelled = current.orderStatus === OrderStatus.Cancelled;
    const success = () => cancelled || fullRefund || refunded
      ? NextResponse.json({ cancelled: true, error: 'Order cancelled. Check refund status in My Orders.' })
      : NextResponse.json({ success: true, orderId: order.orderId, razorpayPaymentId: paymentId });
    const paid = current.paymentStatus === PaymentStatus.Paid;
    if (paid && current.razorpayPaymentId !== paymentId) return fail('Payment conflict', 409);
    if (paid && (!refundStarted || current.refundStatus === 'refunded' ||
        (!fullRefund && processed <= Math.round((current.processedRefundAmount || 0) * 100)))) return success();
    if (!paid && !cancelled && ![OrderStatus.Pending, OrderStatus.Confirmed].includes(current.orderStatus))
      return fail('Order needs review', 409);

    const updated = await Order.findOneAndUpdate({
      ...query, _id: order._id, orderStatus: current.orderStatus, paymentStatus: current.paymentStatus,
      processedRefundAmount: current.processedRefundAmount ?? null,
      razorpayPaymentId: current.razorpayPaymentId ?? null, totalAmount: order.totalAmount,
    }, { $set: {
      razorpayPaymentId: paymentId, paymentStatus: PaymentStatus.Paid,
      orderStatus: cancelled || fullRefund || refunded ? OrderStatus.Cancelled : OrderStatus.Confirmed,
      ...(refundStarted ? { processedRefundAmount: processed / 100 } : {}),
      ...(cancelled || fullRefund || refunded ? {
        refundStatus: refunded ? 'refunded' : 'pending',

        refundAmount: refunded ? order.totalAmount : (Number(payment.amount) - processed) / 100,
        cancelledAt: current.cancelledAt || new Date(),
      } : {}),
    } });
    if (!updated) continue;
    if (!paid && !cancelled && !refundStarted) {
      // Leave carts edited after checkout intact, including when a webhook arrives much later.
      await Cart.updateOne({ userId: order.userId, updatedAt: { $lte: order.createdAt } },
        { $set: { items: [] } }).catch(() => console.warn('Cart cleanup failed after capture'));
    }
    return success();
  }
  return fail('Order changed during verification', 409);
}
