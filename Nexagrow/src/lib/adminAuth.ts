import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { operations, isStaff } from './roles';
import User from '@/lib/User';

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
export async function isSessionAdmin(session: Session | null) {
  return operations(session?.user?.role) && isSessionStaff(session);
}

export async function isSessionStaff(session: Session | null): Promise<boolean> {
  if (!session?.user?.email || !session.user.staffId || !isStaff(session.user.role)) return false;
  try {
    if (!await connectDB()) return false;
    return Boolean(await User.exists({
      _id: session.user.staffId, email: session.user.email.trim().toLowerCase(),
      role: session.user.role, emailVerified: true,
      accessVersion: session.user.accessVersion || { $in: [0, null] },
    }));
  } catch {
    return false;
  }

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
