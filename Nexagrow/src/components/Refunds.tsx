'use client';

import { useEffect, useState } from 'react';

type Entry = { id: string; state: string; amount: number; reason?: string; explanation?: string; requestedAt?: string };
type Purchase = {
  orderId: string; totalAmount?: number; paymentStatus: string; paymentMethod: string;
  refundStatus?: string; processedRefundAmount?: number; refundRequest?: Entry; refundHistory?: Entry[];
};
const rupees = (paise: number) => '₹' + (paise / 100).toFixed(2);

type Quote = { total: number; processed: number; maximum: number };

function RefundForm({ orderId, id, busy, submit }: {
  orderId: string; id?: string; busy: boolean; submit: (fields: FormData) => void;
}) {
  const [quote, setQuote] = useState<Quote>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/refunds', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: controller.signal, body: JSON.stringify({ action: 'quote', orderId, id }),
    }).then(async response => {
      const data = await response.json();
      if (response.ok) setQuote(data);
      else setError(data.error || 'Unable to load refund details.');
    }).catch(() => {
      if (!controller.signal.aborted) setError('Unable to load refund details. Close and reopen to retry.');
    });
    return () => controller.abort();
  }, [orderId, id]);

  if (!quote) return <p role="status">{error || 'Calculating your refund…'}</p>;
  const { total, processed, maximum } = quote;
  return <div className="my-3 max-w-md">
    <dl className="grid grid-cols-[1fr_auto] gap-2 rounded bg-green-50 p-3 tabular-nums">
      <dt>Paid</dt><dd>{rupees(total)}</dd>
      {processed > 0 && <><dt>Already refunded</dt><dd>−{rupees(processed)}</dd></>}
      <dt className="font-semibold">Available to request</dt><dd className="font-semibold">{rupees(maximum)}</dd>
    </dl>
    {maximum > 0 && <form className="my-3 grid gap-2" onSubmit={e => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <label>Amount in ₹<input className="block border rounded p-2" required type="number" name="amount" min="0.01" max={maximum / 100} defaultValue={(maximum / 100).toFixed(2)} step="0.01"/></label>
      <label>Reason<textarea className="block w-full border rounded p-2" required name="reason" maxLength={500}/></label>
      <button className="bg-green-900 text-white p-2 rounded" disabled={busy}>Submit for review</button>
    </form>}
  </div>;
}

export function RefundPanel({ order, manager = false, refresh }: {
  order: Purchase; manager?: boolean; refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState(false);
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
          amount: Math.round(Number(fields?.get('amount')) * 100), reason: fields?.get('reason'), explanation: fields?.get('explanation'), code: fields?.get('code') }) });
      const result = await res.json();
      setNotice(result.error || 'Refund ' + result.state);
    } catch { setNotice('Refresh to check the refund status before retrying.'); }
    finally { setBusy(false); refresh(); }
  }
  return <div className="my-4 space-y-2 text-sm text-green-950">
    {!!order.processedRefundAmount && <p>Refund processed · ₹{order.processedRefundAmount.toFixed(2)}</p>}
    {order.refundHistory?.map((entry,i) => <p key={i}>{rupees(entry.amount)} · {entry.state} · {new Date(entry.requestedAt!).toLocaleDateString()}</p>)}
    {current && <p>Refund {rupees(current.amount)} · {current.state} {current.reason && ' · ' + current.reason}{current.explanation && ' · ' + current.explanation}</p>}
    {!pending && (remaining === undefined || remaining > 0) && order.refundStatus !== 'refunded' && <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer underline">Request a refund</summary>
      {open && <RefundForm key={JSON.stringify([order.orderId, current?.id, remaining])}
        orderId={order.orderId} id={current?.id} busy={busy} submit={fields => send('request', fields)}/>}
    </details>}
    {manager && pending && <form key={current.state} className="flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault();
      send(current.state === 'requested' ? 'approve' : 'retry',new FormData(e.currentTarget));
      e.currentTarget.reset();
    }}>
      <label>Fresh authenticator code<input required name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="off"/></label>
      <button disabled={busy}>{current.state === 'requested' ? 'Approve and refund' : 'Check / retry'}</button>
      {current.state === 'requested' && <>
        <label>Reason if declining (sent to the customer)
          <input className="block border p-2" name="explanation" maxLength={300} />
        </label>
        <button type="button" disabled={busy} onClick={e => {
          const form = e.currentTarget.form!;
          const fields = new FormData(form);
          if (!String(fields.get('explanation')).trim()) {
            setNotice('Enter a customer-facing reason before declining.');
            return;
          }
          send('reject', fields);
        }}>Reject</button>
      </>}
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
