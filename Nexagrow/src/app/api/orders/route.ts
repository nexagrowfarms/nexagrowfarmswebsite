import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Order, OrderStatus, PaymentStatus, PaymentMethod } from '@/models/Order';
import { Cart } from '@/models/Cart';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSessionAdmin, requireAdmin } from '@/lib/adminAuth';
import { generateOrderId, quoteOrderFromCatalogue, RequestedCartItem } from '@/lib/orderPricing';

// POST: Create a new COD order (prepaid Razorpay orders use /api/razorpay/create-order + /verify)
export async function POST(request: NextRequest) {
  try {
    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ error: 'Database connection unavailable' }, { status: 503 });
    }

    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      userEmail,
      shippingAddress,
      paymentMethod,
      notes,
      cartItems,
    }: {
      userEmail?: string;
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
      paymentMethod?: PaymentMethod;
      notes?: string;
      cartItems?: RequestedCartItem[];
    } = body;

    if (!shippingAddress?.fullName?.trim() || !shippingAddress?.phone?.trim() || !shippingAddress?.addressLine1?.trim() || !shippingAddress?.city?.trim() || !shippingAddress?.state?.trim() || !paymentMethod) {
      return NextResponse.json(
        { error: 'Missing required fields: shippingAddress or paymentMethod' },
        { status: 400 }
      );
    }

    if (paymentMethod !== PaymentMethod.CashOnDelivery) {
      return NextResponse.json(
        { error: 'Online payments must use /api/razorpay/create-order and /api/razorpay/verify' },
        { status: 400 }
      );
    }

    // Quote prices, product-specific GST, shipping, and delivery GST strictly on the server
    const quoted = await quoteOrderFromCatalogue(userId, cartItems);
    if (!quoted.ok) {
      return NextResponse.json({ error: quoted.error }, { status: quoted.status });
    }

    const { quote } = quoted;
    const orderId = await generateOrderId();

    const order = new Order({
      orderId,
      userId,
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
      paymentMethod: PaymentMethod.CashOnDelivery,
      subtotal: quote.subtotal,
      shippingCost: quote.shippingCost,
      tax: quote.tax,
      totalAmount: quote.totalAmount,
      notes: typeof notes === 'string' ? notes.slice(0, 500) : '',
      orderStatus: OrderStatus.Confirmed,
      paymentStatus: PaymentStatus.Pending,
      estimatedDelivery: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    await order.save();

    try {
      await Cart.findOneAndUpdate(
        { userId },
        { $set: { items: [] } },
        { new: true, upsert: true }
      );
    } catch (cartError) {
      console.error('Error clearing cart (non-critical):', cartError);
    }

    return NextResponse.json({
      success: true,
      message: 'Order placed successfully',
      order: {
        orderId: order.orderId,
        totalAmount: order.totalAmount,
        orderStatus: order.orderStatus,
        estimatedDelivery: order.estimatedDelivery,
      },
    }, { status: 201 });
  } catch (error) {
    console.error('Error creating order:', error);
    return NextResponse.json({ error: 'Failed to create order' }, { status: 500 });
  }
}

// GET: Fetch orders (for admin or customer)
export async function GET(request: NextRequest) {
  try {
    await connectDB();

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized - Please sign in' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedUserId = searchParams.get('userId');
    const isAdmin = searchParams.get('admin') === 'true';
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '10', 10) || 10));
    const skip = (page - 1) * limit;

    const query: Record<string, unknown> = {};

    if (isAdmin) {
      const hasAdminAccess = await isSessionAdmin(session);
      if (!hasAdminAccess) {
        return NextResponse.json({ error: 'Forbidden - Admin access required' }, { status: 403 });
      }
      if (requestedUserId) {
        query.userId = requestedUserId;
      }
    } else {
      query.userId = session.user?.id;
    }

    if (status && Object.values(OrderStatus).includes(status as OrderStatus)) {
      query.orderStatus = status;
    }

    // Strip internal staff fields (adminNotes, razorpay internals) from customer-facing responses
    const projection = isAdmin ? undefined : '-adminNotes';

    const orders = await Order.find(query, projection)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('items.productId', 'name image');

    const totalOrders = await Order.countDocuments(query);
    const totalPages = Math.ceil(totalOrders / limit);

    let stats = {};
    if (isAdmin) {
      const [
        totalOrdersCount,
        confirmedOrders,
        deliveredOrders,
        cancelledOrders,
        orderValueAgg,
        collectedRevenueAgg,
      ] = await Promise.all([
        Order.countDocuments(),
        Order.countDocuments({ orderStatus: OrderStatus.Confirmed }),
        Order.countDocuments({ orderStatus: OrderStatus.Delivered }),
        Order.countDocuments({ orderStatus: OrderStatus.Cancelled }),
        Order.aggregate([
          { $match: { orderStatus: { $ne: OrderStatus.Cancelled } } },
          { $group: { _id: null, total: { $sum: '$totalAmount' } } },
        ]),
        Order.aggregate([
          {
            $match: {
              orderStatus: { $ne: OrderStatus.Cancelled },
              paymentStatus: PaymentStatus.Paid,
            },
          },
          { $group: { _id: null, total: { $sum: '$totalAmount' } } },
        ]),
      ]);

      const collectedRevenue = collectedRevenueAgg[0]?.total || 0;
      const totalOrderValue = orderValueAgg[0]?.total || 0;

      stats = {
        totalOrders: totalOrdersCount,
        confirmedOrders,
        deliveredOrders,
        cancelledOrders,
        totalOrderValue,
        collectedRevenue,
        totalRevenue: collectedRevenue,
      };
    }

    return NextResponse.json({
      success: true,
      orders,
      pagination: {
        currentPage: page,
        totalPages,
        totalOrders,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      ...(isAdmin && { stats }),
    });
  } catch (error) {
    console.error('Error fetching orders:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500 });
  }
}

// PUT: Update order status (for admin)
export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    await connectDB();

    const body = await request.json();
    const { orderId, orderStatus, paymentStatus, adminNotes, refundStatus } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const existingOrder = await Order.findOne({ orderId });
    if (!existingOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    interface OrderUpdateData {
      orderStatus?: OrderStatus;
      deliveredAt?: Date;
      cancelledAt?: Date;
      paymentStatus?: PaymentStatus;
      adminNotes?: string;
      refundStatus?: 'none' | 'pending' | 'refunded';
      refundAmount?: number;
    }
    const updateData: OrderUpdateData = {};

    if (orderStatus && Object.values(OrderStatus).includes(orderStatus)) {
      updateData.orderStatus = orderStatus;
      if (orderStatus === OrderStatus.Delivered) {
        updateData.deliveredAt = new Date();
      }
      if (orderStatus === OrderStatus.Cancelled) {
        updateData.cancelledAt = new Date();
        if (existingOrder.paymentStatus === PaymentStatus.Paid && existingOrder.refundStatus !== 'refunded') {
          updateData.refundStatus = 'pending';
          updateData.refundAmount = existingOrder.totalAmount;
        }
      }
    }

    if (paymentStatus && Object.values(PaymentStatus).includes(paymentStatus)) {
      updateData.paymentStatus = paymentStatus;
    }

    if (refundStatus && ['none', 'pending', 'refunded'].includes(refundStatus)) {
      updateData.refundStatus = refundStatus;
    }

    if (adminNotes !== undefined) {
      updateData.adminNotes = adminNotes;
    }

    const order = await Order.findOneAndUpdate({ orderId }, updateData, { new: true });

    return NextResponse.json({
      success: true,
      message: 'Order updated successfully',
      order,
    });
  } catch (error) {
    console.error('Error updating order:', error);
    return NextResponse.json({ error: 'Failed to update order' }, { status: 500 });
  }
}

// DELETE: Cancel an order
export async function DELETE(request: NextRequest) {
  try {
    await connectDB();

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized - Please sign in' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('orderId');
    const requestedUserId = searchParams.get('userId');
    const isAdmin = searchParams.get('admin') === 'true';

    const body = await request.json().catch(() => ({}));
    const { cancellationReason } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    interface OrderQuery {
      orderId: string;
      userId?: string;
    }
    const query: OrderQuery = { orderId };

    if (isAdmin) {
      const hasAdminAccess = await isSessionAdmin(session);
      if (!hasAdminAccess) {
        return NextResponse.json({ error: 'Forbidden - Admin access required' }, { status: 403 });
      }
      if (requestedUserId) {
        query.userId = requestedUserId;
      }
    } else {
      query.userId = session.user?.id;
    }

    const order = await Order.findOne(query);
    if (!order) {
      return NextResponse.json(
        { error: 'Order not found or you do not have permission to cancel this order' },
        { status: 404 }
      );
    }

    if (order.orderStatus === OrderStatus.Delivered) {
      return NextResponse.json({ error: 'Cannot cancel a delivered order' }, { status: 400 });
    }

    if (order.orderStatus === OrderStatus.Cancelled) {
      return NextResponse.json({ error: 'Order is already cancelled' }, { status: 400 });
    }

    // Preserve PaymentStatus.Paid and track refund separately instead of resetting paid -> pending
    const isPaid = order.paymentStatus === PaymentStatus.Paid;
    const updatedOrder = await Order.findOneAndUpdate(
      query,
      {
        orderStatus: OrderStatus.Cancelled,
        cancelledAt: new Date(),
        cancellationReason: cancellationReason || 'Cancelled by user',
        ...(isPaid
          ? { refundStatus: 'pending', refundAmount: order.totalAmount }
          : {}),
      },
      { new: true }
    );

    return NextResponse.json({
      success: true,
      message: 'Order cancelled successfully',
      order: {
        orderId: updatedOrder.orderId,
        orderStatus: updatedOrder.orderStatus,
        cancelledAt: updatedOrder.cancelledAt,
        cancellationReason: updatedOrder.cancellationReason,
      },
    });
  } catch (error) {
    console.error('Error cancelling order:', error);
    return NextResponse.json({ error: 'Failed to cancel order' }, { status: 500 });
  }
}
