import { createHmac, timingSafeEqual } from 'node:crypto';
import { roles } from './roles';
import User from './User';

// One independently provisioned Base32 authenticator key per MongoDB user ID.
export function staffKey(id: string): Buffer | null {
  const secret = JSON.parse(process.env.ADMIN_TOTP_KEYS || '{}')[id];
  if (typeof secret !== 'string' || !/^[A-Z2-7]{32}$/.test(secret)) return null;
  const bits = [...secret].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2)));
}

export function matchesCode(key: Buffer, step: number, code: string) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
  return timingSafeEqual(Buffer.from(String(value % 1000000).padStart(6, '0')), Buffer.from(code));
}

export async function verifyStaffCode(id: string, key: Buffer, code: unknown) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const step = Math.floor(Date.now() / 30000);
  const staff = { _id: id, role: { $in: roles.filter(role => role !== 'user') }, emailVerified: true };
  const attempted = await User.updateOne({
    ...staff, $or: [{ lastAttempt: null }, { lastAttempt: { $lte: new Date(Date.now() - 5000) } }],
  }, { $set: { lastAttempt: new Date() } });
  if (!attempted.modifiedCount) return false;
  const matched = [step, step - 1, step + 1].find(t => matchesCode(key, t, code));
  if (!matched) return false;
  const used = await User.updateOne({
    ...staff, $or: [{ lastStep: null }, { lastStep: { $lt: matched } }],
  }, { $set: { lastStep: matched } });
  return used.modifiedCount === 1;
}
