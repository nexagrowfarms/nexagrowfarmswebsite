import { syncRefund } from '@/lib/refunds';
import { connectDB } from '@/lib/db';
import { NextResponse } from 'next/server';
import { validSignature, reconcile } from '@/lib/razorpay';

export async function POST(request: Request) {
  const body = await request.text();
  if (!validSignature(process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '', body, request.headers.get('x-razorpay-signature'))) {
    console.warn('Razorpay webhook signature rejected');
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }
  try {
    const { event, payload } = JSON.parse(body);
    if (!['payment.captured', 'refund.processed', 'refund.failed'].includes(event)) return NextResponse.json({ ignored: true });
    if (event === 'payment.captured') {
      const result = await reconcile(payload.payment.entity.id);
      console.info('Razorpay signed event', { event, status: result.status });
      return result;
    }
    const refund = payload.refund.entity;
    if (typeof refund.id !== 'string' || !refund.id) {
      return NextResponse.json({ error: 'Missing refund ID' }, { status: 400 });
    }
    if (refund.status !== event.split('.')[1] || !await connectDB()) {
      return NextResponse.json({ error: 'Refund status unavailable' }, { status: 503 });
    }
    const result = await syncRefund(refund);
    console.info('Razorpay signed event', { event, status: result.status });
    return result;
  } catch {
    console.warn('Razorpay webhook reconciliation unavailable');
    return NextResponse.json({ error: 'Reconciliation unavailable' }, { status: 503 });
  }
}
