import { notifySecurity } from '@/lib/notifications';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User, { type IUser } from '@/lib/User';
import { base32Key, matchesCode, newSecret, openSecret, sealSecret, staffKey } from '@/lib/staffMfa';
import { roles, isStaff } from '@/lib/roles';
import QRCode from 'qrcode';

const reply = (data: object, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const actor = session?.user;
  if (!actor?.staffId || !actor.needsEnrollment || !actor.email ||
      typeof actor.signedInAt !== 'number' || Date.now() - actor.signedInAt > 15 * 60_000) {
    return reply({ error: 'Sign in again to enroll your authenticator.' }, 403);
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({ error: 'JSON required' }, 415);
  if (!await connectDB()) return reply({ error: 'Database unavailable' }, 503);
  const id = actor.staffId;
  const filter = { _id: id, email: actor.email.toLowerCase(), emailVerified: true,
    role: { $in: roles.filter(isStaff) }, accessVersion: actor.accessVersion ?? 0, mfaSetupAllowed: true, mfaSecret: null };
  if (staffKey(id)) return reply({ error: 'Already enrolled.' }, 409);
  const user = await User.findOne(filter).select('+mfaPending +mfaExpires').lean<IUser | null>();
  if (!user) return reply({ error: 'Account changed. Sign in again.' }, 409);
  const data = await request.json().catch(() => null);
  if (data?.action === 'start') {
    let secret: string;
    if (user.mfaPending && user.mfaExpires && user.mfaExpires > new Date()) {
      secret = openSecret(id, user.mfaPending);
    } else {
      secret = newSecret();
      const written = await User.updateOne({ ...filter, mfaPending: user.mfaPending ?? null },
        { $set: { mfaPending: sealSecret(id, secret), mfaExpires: new Date(Date.now() + 10 * 60_000) } });
      if (!written.modifiedCount) return reply({ error: 'Enrollment changed. Try again.' }, 409);
    }
    const uri = 'otpauth://totp/' + encodeURIComponent('NexaGrow:' + actor.email) +
      '?issuer=NexaGrow&secret=' + secret + '&algorithm=SHA1&digits=6&period=30';
    return reply({ qr: await QRCode.toDataURL(uri), secret });
  }
  if (data?.action !== 'confirm' || typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)) {
    return reply({ error: 'Enter a six-digit code.' }, 400);
  }
  if (!user.mfaPending || !user.mfaExpires || user.mfaExpires <= new Date()) return reply({ error: 'Enrollment expired. Start again.' }, 409);
  const pending = { ...filter, mfaPending: user.mfaPending, mfaExpires: { $gt: new Date() } };
  const attempt = await User.updateOne({ ...pending,
    $or: [{ lastAttempt: null }, { lastAttempt: { $lte: new Date(Date.now() - 5000) } }],
  }, { $set: { lastAttempt: new Date() } });
  if (!attempt.modifiedCount) return reply({ error: 'Wait a few seconds before retrying.' }, 429);
  const key = base32Key(openSecret(id, user.mfaPending));
  const now = Math.floor(Date.now() / 30000);
  const step = key && [now, now - 1, now + 1].find(s => matchesCode(key, s, data.code));
  if (step == null) return reply({ error: 'Invalid authenticator code.' }, 400);
  const result = await User.updateOne(pending, {
    $set: { mfaSecret: user.mfaPending, lastStep: step },
    $unset: { mfaSetupAllowed: 1, mfaPending: 1, mfaExpires: 1 }, $inc: { accessVersion: 1 },
  });
  if (!result.modifiedCount) return reply({ error: 'Enrollment changed.' }, 409);
  notifySecurity(actor.email, 'An authenticator was set up for your staff account.', true);
  return reply({ ok: true });
}
