import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User, { type UserRole } from '@/lib/User';

type AdminCheckSuccess = {
  ok: true;
  session: Session;
};

type AdminCheckFailure = {
  ok: false;
  response: NextResponse;
};

export type AdminCheckResult = AdminCheckSuccess | AdminCheckFailure;

/**
 * Verifies whether a NextAuth session belongs to an active, verified admin in MongoDB.
 * Never approves by email alone, and reflects role revocations immediately.
 */
export async function isSessionAdmin(session: Session | null): Promise<boolean> {
  if (!session?.user?.email) return false;

  const conn = await connectDB();
  if (!conn) {
    return false;
  }

  const dbUser = await User.findOne({
    email: session.user.email.toLowerCase().trim(),
  })
    .select('role emailVerified provider')
    .lean<{ role?: UserRole; emailVerified?: boolean; provider?: string } | null>();

  if (!dbUser || dbUser.role !== 'admin') {
    return false;
  }

  const isVerifiedIdentity =
    dbUser.emailVerified === true || (Boolean(dbUser.provider) && dbUser.provider !== 'credentials');

  return isVerifiedIdentity;
}

/**
 * Enforces admin authentication & authorization on API route handlers.
 * Returns 401 when unauthenticated and 403 when authenticated without admin role.
 */
export async function requireAdmin(): Promise<AdminCheckResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized - Please sign in',
          message: 'Unauthorized - Please sign in',
        },
        { status: 401 }
      ),
    };
  }

  const isAdmin = await isSessionAdmin(session);
  if (!isAdmin) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error: 'Forbidden - Admin access required',
          message: 'Forbidden - Admin access required',
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}
