import { notifySecurity } from '@/lib/notifications';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { isSessionStaff } from '@/lib/adminAuth';
import { labels, canChange, canDecide, canSubmit, isRole, isStaff, manages, operations, roles, type Role } from '@/lib/roles';
import { enrolledKey, verifyStaffCode } from '@/lib/staffMfa';
import { instagramEmbed } from '@/lib/editorial';
import User from '@/lib/User';
import { Order } from '@/models/Order';
import { Publication } from '@/models/Publication';
import cloudinary from '@/lib/cloudinary';

async function identity() {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (!user?.staffId || !isStaff(user.role) || !await isSessionStaff(session)) return null;
  return { id: user.staffId, role: user.role };
}
const fail = (error = 'Staff permission required', status = 403) => NextResponse.json({ error }, { status });
const conflict = () => fail('This record changed. Refresh before continuing.', 409);

export async function GET() {
  const actor = await identity();
  if (!actor) return fail();
  const manager = operations(actor.role);
  const people = manager ? await User.find({ role: { $in: roles.filter(isStaff) } },
    'email role accessHistory').sort({ email: 1 }).lean() : [];
  const entries = actor.role === 'support' ? [] : await Publication.find(manager ? {} : {
    author: actor.id, kind: actor.role === 'marketing' ? 'banner' : 'story',
  }).sort({ updatedAt: -1 }).lean();

  return NextResponse.json({
    role: actor.role,
    people: people.filter(p => manages(actor.role, p.role)).map(p => ({
      email: p.email, role: p.role, lastChange: p.accessHistory?.at(-1)?.at,
    })),
    entries: entries.map(p => ({ id: String(p._id), title: p.title, body: p.body, kind: p.kind,
      author: p.author, state: p.state, reviewer: p.reviewer, updatedAt: p.updatedAt,
      image: p.image, instagram: p.instagram })),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function assign(actor: {id: string; role: Role}, data: Record<string,unknown>) {
  const { email, next, current, code } = data;
  if (!isRole(next) || !isRole(current) || !canChange(actor.role, current, next) ||
      typeof email !== 'string' || !email.trim()) return fail();
  const target = await User.findOne({ email: email.trim().toLowerCase(), role: current })
    .select('email emailVerified role accessVersion').lean<Record<string,unknown> | null>();
  if (!target || String(target._id) === actor.id) return fail('Check the account and current role.', 400);
  if (next !== 'user' && !target.emailVerified) {
    return fail('The account needs a verified email first.', 400);
  }
  const key = await enrolledKey(actor.id);
  if (!key || !await verifyStaffCode(actor.id, key, code)) return fail('Enter a fresh authenticator code.');
  const result = await User.updateOne({ _id: target._id, role: current,
    accessVersion: target.accessVersion ?? { $exists: false },
    ...(next !== 'user' ? { emailVerified: true } : {}),
  }, {
    $set: {
      role: next,
      ...(current === 'user' ? { mfaSetupAllowed: true } : {}),
    },
    $unset: {
      mfaPending: 1, mfaExpires: 1,
      ...(next === 'user' ? { mfaSetupAllowed: 1, mfaSecret: 1 } : {}),
    },
    $inc: { accessVersion: 1 },
    $push: { accessHistory: { by: actor.id, previous: current, next, at: new Date() } },
  });
  if (!result.modifiedCount) return conflict();
  const change = 'Your role changed from ' + labels[current] + ' to ' + labels[next] + '.';
  notifySecurity(String(target.email || email.trim().toLowerCase()), change + (next === 'user'
    ? ' Staff access has been removed.'
    : ' Sign in again and open the Staff dashboard to continue.'), true);
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const actor = await identity();
  if (!actor) return fail();
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return fail('Expected a JSON request.', 415);
  }
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== 'object') return fail('Invalid request', 400);
  if (data.action === 'access') return assign(actor, data);
  if (data.action === 'lookup') {
    if (actor.role !== 'support' && !operations(actor.role)) return fail();
    if (typeof data.orderId !== 'string' || !data.orderId.trim() || data.orderId.length > 100) return fail('Enter an order number.',400);
    const order = await Order.findOne({ orderId: data.orderId.trim() },
      '-_id orderId orderStatus paymentStatus paymentMethod refundStatus refundRequest.state refundRequest.amount refundRequest.id userEmail shippingAddress.fullName shippingAddress.phone items.productName items.quantity items.selectedPricing.sizeLabel estimatedDelivery' +
      (operations(actor.role) ? ' totalAmount processedRefundAmount' : '')).lean();
    return order ? NextResponse.json({ order }) : fail('No matching order.',404);
  }
  if (data.action === 'submit') {
    const { kind, title, body, image, instagram } = data;
    if (!canSubmit(actor.role, kind)) return fail();
    if (typeof title !== 'string' || !title.trim() || title.length > 140 ||
        typeof body !== 'string' || body.length > (kind === 'banner' ? 220 : 24000) ||
        (kind !== 'banner' && !body.trim())) return fail('Check your title and text.',400);
    if (instagram && (kind !== 'story' || typeof instagram !== 'string' || !instagramEmbed(instagram))) {
      return fail('Use a public Instagram post or reel URL.',400);
    }
    if (kind === 'banner' && !image) return fail('Select a banner image.',400);
    let url;
    if (image) {
      if (kind === 'decision' || typeof image !== 'string' || image.length > 4200000 ||
          !/^data:image\/(jpeg|png|webp);base64,/.test(image)) return fail('Use a JPEG, PNG or WebP up to 3 MB.',400);
      try {
        const uploaded = await cloudinary.uploader.upload(image, {
          resource_type: 'image', folder: 'editorial', allowed_formats: ['jpg','jpeg','png','webp'],
        });
        url = uploaded.secure_url;
      } catch { return fail('Image upload failed. Check image format and Cloudinary setup.',502); }
    }
    await Publication.create({ kind, title: title.trim(), body: body.trim(), image: url,
      instagram: instagram ? instagramEmbed(instagram) : undefined, author: actor.id });
    return NextResponse.json({ ok: true }, { status: 201 });
  }
  if (data.action === 'review' && operations(actor.role)) {
    if (!['approved','removed'].includes(data.state) || typeof data.id !== 'string' ||
        !/^[0-9a-f]{24}$/.test(data.id) || typeof data.updatedAt !== 'string') return fail('Invalid review.',400);
    const entry = await Publication.findById(data.id);
    if (!entry || entry.updatedAt.toISOString() !== data.updatedAt) return conflict();
    if (!canDecide(actor.role, entry.kind, entry.reviewer)) return fail();
    const result = await Publication.updateOne({ _id: entry._id, updatedAt: entry.updatedAt }, {
      $set: { state: data.state, reviewer: actor.role },
      $push: { history: { by: actor.id, role: actor.role, at: new Date(), action: data.state } },
    });
    return result.modifiedCount ? NextResponse.json({ ok: true }) : conflict();
  }
  return fail();
}
