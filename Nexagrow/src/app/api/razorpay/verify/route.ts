import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import { connectDB } from '@/lib/db';
import { Order, OrderStatus, PaymentStatus } from '@/models/Order';
import { Cart } from '@/models/Cart';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { error: 'Missing payment verification data' },
        { status: 400 }
      );
    }

    const keyId = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      return NextResponse.json({ error: 'Razorpay not configured' }, { status: 500 });
    }

    await connectDB();

    const userId = session.user.id;
    const pendingOrder = await Order.findOne({
      razorpayOrderId: razorpay_order_id,
      userId,
    });

    if (!pendingOrder) {
      return NextResponse.json(
        { error: 'No matching pending order found for this payment' },
        { status: 404 }
      );
    }

    // Idempotent handling for repeated/delayed confirmations
    if (pendingOrder.paymentStatus === PaymentStatus.Paid) {
      if (pendingOrder.razorpayPaymentId === razorpay_payment_id) {
        return NextResponse.json({
          success: true,
          orderId: pendingOrder.orderId,
          razorpayPaymentId: razorpay_payment_id,
        });
      }
      return NextResponse.json(
        { error: 'Order is already paid with a different payment ID' },
        { status: 409 }
      );
    }

    // Reject if this payment ID was already used on another order
    const duplicatePayment = await Order.findOne({
      razorpayPaymentId: razorpay_payment_id,
      _id: { $ne: pendingOrder._id },
    });
    if (duplicatePayment) {
      return NextResponse.json(
        { error: 'Payment ID already recorded' },
        { status: 409 }
      );
    }

    // Verify HMAC-SHA256 signature using the stored razorpayOrderId
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${pendingOrder.razorpayOrderId}|${razorpay_payment_id}`)
      .digest('hex');

    const sigBuf = Buffer.from(String(razorpay_signature), 'utf8');
    const expBuf = Buffer.from(expectedSignature, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return NextResponse.json({ error: 'Payment verification failed' }, { status: 400 });
    }

    // Confirm captured amount, currency, and order with Razorpay
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    const expectedPaise = Math.round(Number(pendingOrder.totalAmount) * 100);

    if (
      payment.order_id !== pendingOrder.razorpayOrderId ||
      payment.currency !== 'INR' ||
      Number(payment.amount) !== expectedPaise ||
      (payment.status !== 'captured' && payment.status !== 'authorized')
    ) {
      return NextResponse.json(
        { error: 'Payment details did not match order quote' },
        { status: 400 }
      );
    }

    pendingOrder.paymentStatus = PaymentStatus.Paid;
    pendingOrder.orderStatus = OrderStatus.Confirmed;
    pendingOrder.razorpayPaymentId = razorpay_payment_id;
    pendingOrder.notes = `Razorpay Payment ID: ${razorpay_payment_id}, Order ID: ${pendingOrder.razorpayOrderId}`;
    await pendingOrder.save();

    await Cart.findOneAndUpdate({ userId }, { $set: { items: [] } }, { upsert: true });

    return NextResponse.json({
      success: true,
      orderId: pendingOrder.orderId,
      razorpayPaymentId: razorpay_payment_id,
    });
  } catch (error) {
    console.error('Razorpay verify error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Verification failed' },
      { status: 500 }
    );
  }
}
