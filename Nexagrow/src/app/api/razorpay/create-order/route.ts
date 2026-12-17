import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '@/models/Order';
import { generateOrderId, quoteOrderFromCatalogue, RequestedCartItem } from '@/lib/orderPricing';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      cartItems,
      shippingAddress,
      userEmail,
    }: {
      cartItems?: RequestedCartItem[];
      shippingAddress?: {
        fullName?: string;
        phone?: string;
        addressLine1?: string;
        addressLine2?: string;
        city?: string;
        state?: string;
        pincode?: string;
        landmark?: string;
      };
      userEmail?: string;
    } = body;

    if (
      !shippingAddress?.fullName?.trim() ||
      !shippingAddress?.phone?.trim() ||
      !shippingAddress?.addressLine1?.trim() ||
      !shippingAddress?.city?.trim() ||
      !shippingAddress?.state?.trim()
    ) {
      return NextResponse.json(
        { error: 'Complete shipping address is required before creating a payment order' },
        { status: 400 }
      );
    }

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ error: 'Database connection unavailable' }, { status: 503 });
    }

    const quoted = await quoteOrderFromCatalogue(session.user.id, cartItems);
    if (!quoted.ok) {
      return NextResponse.json({ error: quoted.error }, { status: quoted.status });
    }

    const { quote } = quoted;
    const keyId = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      return NextResponse.json({ error: 'Razorpay credentials not configured' }, { status: 500 });
    }

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const orderId = await generateOrderId();
    const shortId = String(session.user.id).slice(-8);
    const receipt = `rec_${Date.now().toString(36)}_${shortId}`.slice(0, 40);

    const rzpOrder = await razorpay.orders.create({
      amount: quote.amountInPaise,
      currency: 'INR',
      receipt,
    });

    await Order.create({
      orderId,
      userId: session.user.id,
      userEmail: userEmail || session.user.email,
      items: quote.orderItems,
      shippingAddress: {
        fullName: shippingAddress.fullName.trim(),
        phone: shippingAddress.phone.trim(),
        addressLine1: shippingAddress.addressLine1.trim(),
        addressLine2: shippingAddress.addressLine2?.trim() || '',
        city: shippingAddress.city.trim(),
        state: shippingAddress.state.trim(),
        pincode: shippingAddress.pincode?.trim() || '',
        landmark: shippingAddress.landmark?.trim() || '',
      },
      paymentMethod: PaymentMethod.Razorpay,
      paymentStatus: PaymentStatus.Pending,
      orderStatus: OrderStatus.Confirmed,
      razorpayOrderId: rzpOrder.id,
      currency: 'INR',
      subtotal: quote.subtotal,
      shippingCost: quote.shippingCost,
      tax: quote.tax,
      totalAmount: quote.totalAmount,
      estimatedDelivery: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    return NextResponse.json({
      orderId: rzpOrder.id,
      amount: quote.amountInPaise,
      currency: rzpOrder.currency,
      totalAmount: quote.totalAmount,
    });
  } catch (error: unknown) {
    console.error('Razorpay create order error:', error);
    const statusCode =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      (error as { statusCode?: number }).statusCode === 401
        ? 401
        : 500;
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'error' in error
          ? String((error as { error?: { description?: string } }).error?.description || 'Failed to create order')
          : 'Failed to create order';
    return NextResponse.json({ error: message }, { status: statusCode });
  }
}
