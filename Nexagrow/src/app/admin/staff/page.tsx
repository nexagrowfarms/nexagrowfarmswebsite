'use client';

import { useEffect, useState } from 'react';
import { RefundQueue, RefundPanel } from '@/components/Refunds';
import Image from 'next/image';
import { canChange, canDecide, canSubmit, finance, kinds, labels, operations, roles, type Kind, type Role } from '@/lib/roles';
import type { Entry } from '@/lib/editorial';
import './staff.css';

type Person = { email: string; role: Role; lastChange?: string };
type Workspace = { role: Role; people: Person[]; entries: Entry[] };
type Order = {
  orderId: string; totalAmount?: number; paymentMethod: string; paymentStatus: string; orderStatus: string; userEmail: string;
  shippingAddress?: { fullName: string; phone: string }; estimatedDelivery?: string;
  items: { productName: string; quantity: number; selectedPricing?: { sizeLabel: string } }[];
};
const names = { story: 'Journal post', banner: 'Homepage banner', decision: 'Business decision' };
const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);
const customer: Person = { email: '', role: 'user' };

async function read(url: string, data?: object) {
  const response = await fetch(url, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Please sign in again.');
  return result;
}

async function picture(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) return;
  if (file.size > 3 * 1024 * 1024) throw new Error('Please select an image under 3 MB.');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}

export default function StaffDashboard() {
  const [version, setVersion] = useState(0);
  const [space, setSpace] = useState<Workspace>();
  const [stats, setStats] = useState<Record<string, number>>();
  const [person, select] = useState<Person>(customer);
  const [kind, setKind] = useState<Kind>();
  const [order, show] = useState<Order>();
  const [busy, setBusy] = useState(false);
  const [notice, tell] = useState('');

  async function refresh() {
    const workspace: Workspace = await read('/api/staff');
    setSpace(workspace);
    setVersion(v => v + 1);
    if (finance(workspace.role)) {
      setStats(await read('/api/orders?admin=true&limit=1').then(result => result.stats).catch(() => undefined));
    }
  }
  useEffect(() => { refresh().catch(error => tell(error.message)); }, []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    tell('');
    try { await task(); }
    catch (error) { tell(error instanceof Error ? error.message : 'Please retry.'); }
    finally { setBusy(false); }
  }
  async function save(data: object, message: string) {
    await read('/api/staff', data);
    tell(message);
    await refresh().catch(() => tell(message + ' Reload to see the latest changes.'));
  }

  if (!space) return <p className="p-10" role="status">{notice || 'Opening workspace…'}</p>;
  const { role, people, entries } = space;
  const manager = operations(role);
  const options = kinds.filter(k => canSubmit(role, k));
  const active = kind || options[0];
  const pending = entries.filter(entry => entry.state === 'pending');
  return <main className="staff">
    <div className="max-w-6xl mx-auto space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div><p className="uppercase text-xs tracking-widest">Nexa Grow Farms · {labels[role]}</p>
          <h1 className="font-serif text-4xl mt-2">Staff dashboard</h1></div>
        <button disabled={busy} onClick={() => run(async () => { show(undefined); await refresh(); })}>Refresh</button>
      </header>
      {(busy || notice) && <div role="status" className="sticky top-2 z-10 rounded-xl bg-[#173729] text-white p-4">{busy ? 'Working…' : notice}</div>}
      {finance(role) && <section><h2>Business overview · all time</h2>
        {stats ? <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries({
            'Net collected': money(stats.collectedRevenue - stats.refunded),
            'Paid orders · gross': money(stats.collectedRevenue),
            'Refunded': money(stats.refunded), 'Pending refunds': money(stats.pendingRefunds),
            'Orders': stats.totalOrders, 'Confirmed': stats.confirmedOrders,
            'Shipped': stats.shippedOrders, 'Delivered': stats.deliveredOrders, 'Cancelled': stats.cancelledOrders,
          }).map(([key,value]) => <div key={key}><dt>{key}</dt><dd className="text-2xl font-semibold">{value}</dd></div>)}
        </dl> : <p>Financial totals unavailable. Refresh to retry.</p>}
      </section>}
      {(manager || role === 'support') && <section>
        <h2>Order lookup</h2>
        <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
          event.preventDefault();
          const orderId = new FormData(event.currentTarget).get('orderId');
          show(undefined);
          run(async () => show((await read('/api/staff', { action: 'lookup', orderId })).order));
        }}>
          <label className="grow">Exact order number<input name="orderId" required maxLength={100}/></label>
          <button disabled={busy}>Find order</button>
          {order && <button type="button" onClick={() => show(undefined)}>Clear result</button>}
        </form>
        {order && <div className="mt-5 space-y-2">
          <strong>{order.orderId} · {order.orderStatus} · Payment {order.paymentStatus}</strong>
          <p>{order.shippingAddress?.fullName} · {order.shippingAddress?.phone} · {order.userEmail}</p>
          {order.items.map((item,i) => <p key={i}>{item.quantity} × {item.productName} {item.selectedPricing?.sizeLabel}</p>)}
          <RefundPanel order={order} refresh={() => run(async () => {
            show((await read('/api/staff', { action: 'lookup', orderId: order.orderId })).order);
            await refresh();
          })}/>
          {order.estimatedDelivery && <p>Estimated delivery {new Date(order.estimatedDelivery).toLocaleDateString()}</p>}
        </div>}
      </section>}
      {manager && <RefundQueue version={version} refresh={() => run(async () => { show(undefined); await refresh(); })}/>}
      {active && <div className="grid gap-6 lg:grid-cols-[2fr_3fr] items-start">
        <section><h2>New submission</h2>
          <label>Type<select value={active} onChange={event => setKind(event.target.value as Kind)}>
            {options.map(k => <option value={k} key={k}>{names[k]}</option>)}
          </select></label>
          <form className="space-y-4 mt-4" key={active} onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            run(async () => {
              await save({ action: 'submit', kind: active, title: fields.get('title'), body: fields.get('body'),
                instagram: fields.get('instagram'), image: await picture(fields.get('image')) }, 'Submitted for approval.');
              form.reset();
            });
          }}>
            <label>Title<input name="title" required maxLength={140}/></label>
            <label>{active === 'banner' ? 'Short description' : 'Details'}
              <textarea name="body" rows={6} required={active !== 'banner'} maxLength={active === 'banner' ? 220 : 24000}/></label>
            {active !== 'decision' && <label>Image · JPEG, PNG or WebP up to 3 MB
              <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required={active === 'banner'}/></label>}
            {active === 'story' && <label>Public Instagram post or reel (optional)<input name="instagram" type="url"/></label>}
            <p>{active === 'decision' ? 'Internal only. Approval records a decision without executing it.' :
              'Approval publishes this on the storefront.'}</p>
            <button disabled={busy}>Submit for approval</button>
          </form>
        </section>
        <section><h2>{manager ? 'Review queue' : 'My submissions'} · {pending.length} pending</h2>
          {!entries.length && <p>No submissions yet.</p>}
          {[...pending, ...entries.filter(entry => entry.state !== 'pending')].map(entry => {
            const review = (state: Entry['state']) => {
              if (window.confirm('Mark “' + entry.title + '” as ' + state + '?')) {
                run(() => save({ action: 'review', id: entry.id, updatedAt: entry.updatedAt, state }, 'Review saved.'));
              }
            };
            return <details key={entry.id} className="border-t border-[#dfe6db] py-4">
              <summary className="cursor-pointer">{names[entry.kind]} · {entry.state} {entry.reviewer && 'by ' + labels[entry.reviewer]}
                <strong className="block mt-1 text-lg">{entry.title}</strong></summary>
              {entry.image && <Image src={entry.image} width={700} height={400} alt="" className="mt-4 w-full h-auto"/>}
              <p className="whitespace-pre-wrap my-4">{entry.body}</p>
              {entry.instagram && <a className="underline" href={entry.instagram} target="_blank" rel="noopener noreferrer">View on Instagram ↗</a>}
              {canDecide(role, entry.kind, entry.reviewer) && <div className="flex flex-wrap gap-3 mt-4">
                {(entry.state !== 'approved' || (finance(role) && role !== entry.reviewer)) &&
                  <button disabled={busy} onClick={() => review('approved')}>{entry.state === 'approved' ? 'Endorse approval' : 'Approve'}</button>}
                {(entry.state !== 'removed' || (finance(role) && role !== entry.reviewer)) &&
                  <button disabled={busy} onClick={() => review('removed')}>{entry.state === 'removed' ? 'Endorse removal' : 'Remove'}</button>}
              </div>}
            </details>;
          })}
        </section>
      </div>}
      {manager && <section>
        <h2>Staff access</h2>
        <p>New staff need a verified account. Once you assign them a role, they can set up their own authenticator in the Staff dashboard. Choose role as &apos;Customer&apos; to revoke staff access.</p>
        <form key={person.email} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end my-6" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const next = fields.get('next') as Role;
          const email = fields.get('email');
          const code = fields.get('code');
          if (window.confirm(String(email) + ' · ' + labels[person.role] + ' → ' + labels[next] + '?')) {
            run(async () => {
              await save({ action: 'access', email, current: person.role, next, code }, next === 'user'
                ? 'Staff access removed. Their shopping account is still active.'
                : 'Role saved. Ask them to sign in again at /admin/staff and follow the prompts.');
              form.reset();
              select(customer);
            });
          }
        }}>
          <label>Account email<input type="email" required name="email" defaultValue={person.email} readOnly={!!person.email}/></label>
          <label>New role<select name="next" required defaultValue=""><option value="" disabled>Select role</option>
            {roles.filter(r => canChange(role,person.role,r)).map(r => <option key={r} value={r}>{labels[r]}</option>)}
          </select></label>
          <label>Your fresh authenticator code<input required name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="off"/></label>
          <div className="flex flex-wrap gap-2"><button disabled={busy}>Save role</button>
            {person.email && <button type="button" onClick={() => select(customer)}>Cancel</button>}</div>
        </form>
        {people.map(p => <div key={p.email} className="border-t border-[#dfe6db] py-3 flex flex-wrap gap-3 items-center">
          <strong>{p.email}</strong><span>{labels[p.role]}</span>
          {p.lastChange && <small>Updated {new Date(p.lastChange).toLocaleDateString()}</small>}
          <button className="ml-auto" disabled={busy} onClick={() => select(p)}>Change role</button>
        </div>)}
      </section>}
    </div>
  </main>;
}
