'use client';

import { useEffect, useState } from 'react';

type Entry = { id: string; state: string; amount: number; reason?: string; requestedAt?: string };
type Purchase = {
  orderId: string; totalAmount?: number; paymentStatus: string; paymentMethod: string;
  refundStatus?: string; processedRefundAmount?: number; refundRequest?: Entry; refundHistory?: Entry[];
};
const rupees = (paise: number) => '₹' + (paise / 100).toFixed(2);

export function RefundPanel({ order, manager = false, refresh }: {
  order: Purchase; manager?: boolean; refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const current = order.refundRequest;
  const remaining = order.totalAmount === undefined ? undefined :
    Math.round(order.totalAmount * 100) - Math.round((order.processedRefundAmount || 0) * 100);
  if (order.paymentMethod !== 'razorpay' || order.paymentStatus !== 'paid') return null;
  const pending = current && ['requested','pending','submitting'].includes(current.state);
  async function send(action: string, fields?: FormData) {
    if (action !== 'request' && !window.confirm(action + ' ' + rupees(current!.amount) + ' for ' + order.orderId + '?')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/refunds', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, orderId: order.orderId, id: current?.id,
          amount: Math.round(Number(fields?.get('amount')) * 100), reason: fields?.get('reason'), code: fields?.get('code') }) });
      const result = await res.json();
      setNotice(result.error || 'Refund ' + result.state);
    } catch { setNotice('Refresh to check the refund status before retrying.'); }
    finally { setBusy(false); refresh(); }
  }
  return <div className="my-4 space-y-2 text-sm text-green-950">
    {!!order.processedRefundAmount && <p>Refund processed · ₹{order.processedRefundAmount.toFixed(2)}</p>}
    {order.refundHistory?.map((entry,i) => <p key={i}>{rupees(entry.amount)} · {entry.state} · {new Date(entry.requestedAt!).toLocaleDateString()}</p>)}
    {current && <p>Refund {rupees(current.amount)} · {current.state} {current.reason && ' · ' + current.reason}</p>}
    {!pending && (remaining === undefined || remaining > 0) && order.refundStatus !== 'refunded' && <details>
      <summary className="cursor-pointer underline">Request a refund</summary>
      <form className="my-3 grid gap-2 max-w-md" onSubmit={e => { e.preventDefault(); send('request',new FormData(e.currentTarget)); }}>
        <label>Amount in ₹ {remaining !== undefined && '(up to ' + rupees(remaining) + ')'}<input className="block border rounded p-2" required type="number" name="amount" min="0.01" max={remaining && remaining / 100} defaultValue={remaining && remaining / 100} step="0.01"/></label>
        <label>Reason<textarea className="block w-full border rounded p-2" required name="reason" maxLength={500}/></label>
        <button className="bg-green-900 text-white p-2 rounded" disabled={busy}>Submit for review</button>
      </form>
    </details>}
    {manager && pending && <form key={current.state} className="flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault();
      send(current.state === 'requested' ? 'approve' : 'retry',new FormData(e.currentTarget));
      e.currentTarget.reset();
    }}>
      <label>Fresh authenticator code<input required name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="off"/></label>
      <button disabled={busy}>{current.state === 'requested' ? 'Approve and refund' : 'Check / retry'}</button>
      {current.state === 'requested' && <button type="button" disabled={busy} onClick={() => send('reject')}>Reject</button>}
    </form>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export function RefundQueue({ version, refresh }: { version: number; refresh: () => void }) {
  const [orders, setOrders] = useState<Purchase[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    fetch('/api/refunds', { cache: 'no-store' }).then(async r => {
      if (!r.ok) throw Error();
      const data = await r.json();
      if (active) { setOrders(data.orders); setError(false); }
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [version]);
  return <section><h2>Refunds</h2>
    {error ? <p>Unable to load refunds. Refresh to retry.</p> : !orders.length && <p>No requests. Use order lookup to start a refund.</p>}
    {!error && orders.map(order => <div key={order.orderId} className="pt-3 border-t">
      <strong>{order.orderId}</strong> · ₹{order.totalAmount}
      {order.refundStatus === 'pending' && ' · Cancellation balance due'}
      <RefundPanel order={order} manager refresh={refresh}/>
    </div>)}
  </section>;
}
