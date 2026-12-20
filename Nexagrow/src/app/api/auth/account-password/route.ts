import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User, { type IUser } from '@/lib/User';
import { isStaff } from '@/lib/roles';
import { isSessionStaff } from '@/lib/adminAuth';
import { enrolledKey, verifyStaffCode } from '@/lib/staffMfa';
import bcrypt from 'bcryptjs';

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const actor = session?.user;
  const fail = (error: string, status = 400) => Response.json({ error }, { status });
  if (!actor?.email || !actor.id) return fail('Sign in first.', 401);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('JSON required', 415);
  const data = await request.json().catch(() => null);
  if (typeof data?.password !== 'string' || data.password.length < 12 || Buffer.byteLength(data.password) > 72)
    return fail('Use at least 12 characters and at most 72 UTF-8 bytes.');
  if (!await connectDB()) return fail('Database unavailable', 503);
  const user = await User.findOne({ email: actor.email.toLowerCase() }).lean<IUser | null>();
  if (!user) return fail('Account unavailable', 404);
  const id = String(user._id);
  const expected = user.provider === 'credentials' ? id : user.providerSubject || id;
  if (actor.id !== expected) return fail('Sign in again.', 403);
  if (isStaff(user.role)) {
    if (!await isSessionStaff(session)) return fail('Verify staff access first.', 403);
    const key = await enrolledKey(id);
    if (!key || !await verifyStaffCode(id, key, data.code)) return fail('Enter a fresh authenticator code.', 403);
  } else if (user.password) {
    if (typeof data.current !== 'string' || !await bcrypt.compare(data.current, user.password)) return fail('Current password is incorrect.', 403);
  } else if (!user.emailVerified || !['google','yahoo'].includes(actor.authMethod || '') ||
      typeof actor.signedInAt !== 'number' || Date.now() - actor.signedInAt > 15 * 60_000) {
    return fail('Sign out and sign in with Google again before setting a password.', 403);
  }
  const password = await bcrypt.hash(data.password, 12);
  const result = await User.updateOne({ _id: user._id, role: user.role ?? { $exists: false },
    password: user.password ?? null, accessVersion: user.accessVersion ?? { $exists: false } },
  { $set: { password }, $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 }, $inc: { accessVersion: 1 } });
  return result.modifiedCount ? Response.json({ ok: true }) : fail('Account changed. Sign in again.', 409);
}
