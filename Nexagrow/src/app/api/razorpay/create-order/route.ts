import { checkoutCredentials } from '@/lib/razorpayConfig';
import { orderEmail } from '@/lib/orderEmails';
import { matchesQuote } from '@/lib/checkoutTotals';
import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '@/models/Order';
import { generateOrderId, quoteOrderFromCatalogue, RequestedCartItem } from '@/lib/orderPricing';

export async function GET() {
  return NextResponse.json({ mode: checkoutCredentials()?.mode ?? null },
    { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const credentials = checkoutCredentials();
    if (!credentials) {
      return NextResponse.json({ error: 'Online payment unavailable. Choose cash on delivery.' }, { status: 503 });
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

    const contact = orderEmail(userEmail, session.user.email);
    if (!contact) return NextResponse.json({ error: 'Enter one valid email address for order updates.' }, { status: 400 });

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ error: 'Database connection unavailable' }, { status: 503 });
    }

    const quoted = await quoteOrderFromCatalogue(cartItems);
    if (!quoted.ok) {
      return NextResponse.json({ error: quoted.error }, { status: quoted.status });
    }

    const { quote } = quoted;
    if (!matchesQuote(quote, body.totals)) {
      return NextResponse.json({ error: 'Quote changed. Refresh your cart and confirm the new total.' }, { status: 409 });
    }
    const { key_id, key_secret } = credentials;
    const razorpay = new Razorpay({ key_id, key_secret });
    const orderId = generateOrderId();
    const receipt = orderId;

    const rzpOrder = await razorpay.orders.create({
      amount: quote.amountInPaise,
      currency: 'INR',
      receipt,
    });

    if (Number(rzpOrder.amount) !== quote.amountInPaise || rzpOrder.currency !== 'INR') {
      return NextResponse.json({ error: 'Payment quote mismatch' }, { status: 502 });
    }
    await Order.create({
      orderId,
      userId: session.user.id,
      userEmail: contact,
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
      orderStatus: OrderStatus.Pending,
      razorpayOrderId: rzpOrder.id,
      currency: 'INR',
      subtotal: quote.subtotal,
      shippingCost: quote.shippingCost,
      tax: quote.tax,
      totalAmount: quote.totalAmount,
      estimatedDelivery: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    return NextResponse.json({
      keyId: key_id,
      orderId: rzpOrder.id,
      amount: quote.amountInPaise,
      currency: rzpOrder.currency,
      totalAmount: quote.totalAmount,
    });
  } catch {
    return NextResponse.json({ error: 'Could not create payment order' }, { status: 503 });
  }
}
