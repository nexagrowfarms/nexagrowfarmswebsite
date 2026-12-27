import { notifySecurity } from '@/lib/notifications';
import { isStaff } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/db';
import User from '@/lib/User';

const SALT_ROUNDS = 12;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { token, password } = body as { token?: unknown; password?: unknown };

    if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token.trim())) {
      return NextResponse.json(
        { message: 'Invalid or expired reset link. Please request a new one.' },
        { status: 400 }
      );
    }

    if (!password || typeof password !== 'string') {
      return NextResponse.json({ message: 'Password is required.' }, { status: 400 });
    }

    if (password.length < 8) {
      return NextResponse.json(
        { message: 'Password must be at least 8 characters.' },
        { status: 400 }
      );
    }

    if (Buffer.byteLength(password, 'utf8') > 72) {
      return NextResponse.json(
        { message: 'Password must be 72 UTF-8 bytes or fewer.' },
        { status: 400 }
      );
    }

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ message: 'Service temporarily unavailable.' }, { status: 503 });
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    const updatedUser = await User.findOneAndUpdate(
      {
        resetPasswordTokenHash: tokenHash,
        $nor: [{ provider: { $in: ['google', 'yahoo'] }, role: { $in: ['cto','founder','business','admin','support','marketing','content'] } }],
        resetPasswordExpires: { $gt: new Date() },
      },
      {
        $set: { password: hashedPassword },
        $inc: { accessVersion: 1 },
        $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 },
      },
      { new: true }
    );

    if (!updatedUser) {
      return NextResponse.json(
        { message: 'Invalid or expired reset link. Please request a new one.' },
        { status: 400 }
      );
    }

    notifySecurity(updatedUser.email, 'Your account password has been changed.', isStaff(updatedUser.role));
    return NextResponse.json(
      { message: 'Password updated successfully. You can now sign in.' },
      { status: 200 }
    );
  } catch (error) {
    console.error('[ResetPassword] Request failed');
    return NextResponse.json({ message: 'Something went wrong.' }, { status: 500 });
  }
}
