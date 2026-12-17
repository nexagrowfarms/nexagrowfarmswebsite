import { NextResponse } from 'next/server';
import { validSignature, reconcile } from '@/lib/razorpay';

export async function POST(request: Request) {
  const body = await request.text();
  if (!validSignature(process.env.RAZORPAY_WEBHOOK_SECRET || '', body, request.headers.get('x-razorpay-signature')))
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  try {
    const { event, payload } = JSON.parse(body);
    if (!['payment.captured', 'refund.processed'].includes(event)) return NextResponse.json({ ignored: true });
    const id = event === 'payment.captured' ? payload.payment.entity.id : payload.refund.entity.payment_id;
    return await reconcile(id, undefined, event === 'refund.processed');
  } catch {
    return NextResponse.json({ error: 'Reconciliation unavailable' }, { status: 503 });
  }
}
