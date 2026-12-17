import { NextRequest, NextResponse } from 'next/server';
import { validSignature, reconcile } from '@/lib/razorpay';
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

    const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!secret || typeof razorpay_order_id !== 'string' || typeof razorpay_payment_id !== 'string' ||
        !validSignature(secret, razorpay_order_id + '|' + razorpay_payment_id, razorpay_signature)) {
      return NextResponse.json({ error: 'Payment verification failed' }, { status: 400 });
    }
    return await reconcile(razorpay_payment_id, { userId: session.user.id, razorpayOrderId: razorpay_order_id });
  } catch {
    return NextResponse.json({ error: 'Verification unavailable' }, { status: 503 });
  }
}
