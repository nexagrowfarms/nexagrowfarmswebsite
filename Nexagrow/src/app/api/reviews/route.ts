import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Review from '@/models/Review';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import mongoose from 'mongoose';
import { Order } from '@/models/Order';
import User from '@/lib/User';

export async function GET(req: NextRequest) {
  try {
    const productId = req.nextUrl.searchParams.get('productId');
    if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ message: 'productId is required' }, { status: 400 });
    }

    await connectDB();

    const reviews = await Review.find({ productId })
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json(
      reviews.map((r) => ({
        _id: r._id,
        userName:
          typeof r.userName === 'string' && r.userName.includes('@')
            ? 'Customer'
            : r.userName || 'Customer',
        rating: r.rating,
        comment: r.comment,
        verifiedPurchase: r.verifiedPurchase,
        createdAt: r.createdAt,
      })),
      { status: 200 }
    );
  } catch (err) {
    console.error('[Reviews] GET error', err);
    return NextResponse.json({ message: 'Failed to load reviews' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id || !session.user.email) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { productId, comment, rating } = body as {
      productId?: string;
      comment?: string;
      rating?: number;
    };

    if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ message: 'Valid productId is required' }, { status: 400 });
    }
    if (rating !== undefined && (!Number.isInteger(rating) || !rating || rating < 1 || rating > 5)) {
      return NextResponse.json({ message: 'Choose a rating from 1 to 5' }, { status: 400 });
    }
    if (!comment || typeof comment !== 'string' || !comment.trim() || comment.length > 1500) {
      return NextResponse.json({ message: 'Comment is required' }, { status: 400 });
    }

    await connectDB();

    const author = await User.findOne({ email: session.user.email }).select('_id');
    if (!author) return NextResponse.json({ message: 'Sign in again' }, { status: 401 });
    const safeUserName =
      session.user.name && !session.user.name.includes('@')
        ? session.user.name.trim()
        : 'Customer';

    const delivered = await Order.exists({
      userId: session.user.id, orderStatus: 'delivered', 'items.productId': productId,
    });
    const review = await Review.create({
      verifiedPurchase: Boolean(delivered),
      productId,
      userId: author._id,
      userName: safeUserName,
      rating: typeof rating === 'number' ? rating : undefined,
      comment: comment.trim(),
    });

    return NextResponse.json(
      {
        _id: review._id,
        userName: review.userName,
        rating: review.rating,
        comment: review.comment,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[Reviews] POST error', err);
    return NextResponse.json({ message: 'Failed to submit review' }, { status: 500 });
  }
}

