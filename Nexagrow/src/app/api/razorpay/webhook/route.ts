import { NextResponse } from 'next/server';
import { validSignature, reconcile } from '@/lib/razorpay';

export async function POST(request: Request) {
  const body = await request.text();
  if (!validSignature(process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '', body, request.headers.get('x-razorpay-signature')))
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  try {
    const { event, payload } = JSON.parse(body);
    if (!['payment.captured', 'refund.processed'].includes(event)) return NextResponse.json({ ignored: true });
    if (event === 'payment.captured') return await reconcile(payload.payment.entity.id);
    const refund = payload.refund.entity;
    if (typeof refund.id !== 'string' || !refund.id) {
      return NextResponse.json({ error: 'Missing refund ID' }, { status: 400 });
    }
    return await reconcile(refund.payment_id, undefined, refund.id);
  } catch {
    return NextResponse.json({ error: 'Reconciliation unavailable' }, { status: 503 });
  }
}
