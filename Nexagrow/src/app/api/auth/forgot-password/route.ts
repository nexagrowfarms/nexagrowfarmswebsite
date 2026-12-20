import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { connectDB } from '@/lib/db';
import User from '@/lib/User';
import { sendPasswordResetEmail } from '@/lib/email';
import { BRAND } from '@/lib/brand';

const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds between reset emails per account
const GENERIC_SUCCESS_MESSAGE =
  'If an account exists with that email, we have sent a password reset link.';

export async function POST(req: NextRequest) {
  try {
    if (!process.env.RESEND_API_KEY?.trim()) {
      return NextResponse.json(
        { message: 'Password reset email service is not configured.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { email } = body as { email?: unknown };

    if (!email || typeof email !== 'string') {
      return NextResponse.json({ message: 'Email is required.' }, { status: 400 });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return NextResponse.json({ message: 'Please enter a valid email address.' }, { status: 400 });
    }

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ message: 'Service temporarily unavailable.' }, { status: 503 });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const user = await User.findOneAndUpdate({
      email: normalizedEmail,
      $or: [
        { resetPasswordExpires: null },
        { resetPasswordExpires: { $lte: new Date(Date.now() + RESET_TTL_MS - RESEND_COOLDOWN_MS) } },
      ],
      // Google/Yahoo staff must recover access through their enrolled identity provider.
      $nor: [{ provider: { $in: ['google', 'yahoo'] }, role: { $in: ['cto','founder','business','admin','support','marketing','content'] } }],
    }, { $set: {
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpires: new Date(Date.now() + RESET_TTL_MS),
    } }, { new: true });
    if (!user) return NextResponse.json({ message: GENERIC_SUCCESS_MESSAGE });

    const baseUrl = (process.env.NEXTAUTH_URL || BRAND.url).replace(/\/$/, '');
    const resetUrl = `${baseUrl}/reset-password?token=${rawToken}`;

    try {
      await sendPasswordResetEmail(user.email, resetUrl);
    } catch {
      console.error('[ForgotPassword] Email delivery failed');
      await User.updateOne({ _id: user._id, resetPasswordTokenHash: tokenHash },
        { $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 } });
      return NextResponse.json({ message: GENERIC_SUCCESS_MESSAGE });
    }

    return NextResponse.json({ message: GENERIC_SUCCESS_MESSAGE }, { status: 200 });
  } catch (error) {
    console.error('[ForgotPassword] Request failed');
    return NextResponse.json({ message: 'Something went wrong.' }, { status: 500 });
  }
}
