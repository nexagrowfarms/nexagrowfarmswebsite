import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import { authOptions, isAdminEmail } from '@/lib/auth';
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
 * Verifies whether a NextAuth session belongs to an active admin.
 * Checks ADMIN_EMAILS first, then verifies session role against MongoDB.
 */
export async function isSessionAdmin(session: Session | null): Promise<boolean> {
  if (!session?.user) return false;

  if (isAdminEmail(session.user.email)) {
    return true;
  }

  if (session.user.role !== 'admin') {
    return false;
  }

  if (!session.user.email) {
    return false;
  }

  const conn = await connectDB();
  if (!conn) {
    return false;
  }

  const dbUser = await User.findOne({
    email: session.user.email.toLowerCase().trim(),
  })
    .select('role')
    .lean<{ role?: UserRole } | null>();

  return dbUser?.role === 'admin';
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
