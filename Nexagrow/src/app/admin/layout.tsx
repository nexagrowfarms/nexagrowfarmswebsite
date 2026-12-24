'use client';

import { useSession, signOut } from 'next-auth/react';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { isStaff, operations, labels } from '@/lib/roles';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { data, update, status } = useSession();
  const [error, setError] = useState(false);
  const [enrollment, setEnrollment] = useState<{qr: string; secret: string}>();
  const [notice, setNotice] = useState('');
  async function enroll(action: string, code?: FormDataEntryValue | null) {
    setNotice('');
    try {
      const r = await fetch('/api/staff/enrollment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, code }) });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (action === 'start') setEnrollment(data);
      else { setEnrollment(undefined); await signOut({ callbackUrl: '/login?callbackUrl=/admin/staff' }); }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Please retry.'); }
  }
  const path = usePathname();
  const role = data?.user.role;
  if (status === 'loading') return <p className="p-10">Checking staff access…</p>;
  if (data?.user.needsEnrollment) return <main className="max-w-md mx-auto my-20 rounded-2xl bg-white p-8 space-y-5">
    <h1 className="text-2xl font-semibold">Set up your authenticator</h1>
    <p>Generate a QR code and scan it with your authenticator app. Enter the six-digit code within 10 minutes. Then sign in again and use a fresh code to open your dashboard.</p>
    {!enrollment ? <button className="ng-button" onClick={() => enroll('start')}>Generate QR code</button> :
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); enroll('confirm', new FormData(event.currentTarget).get('code')); }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={enrollment.qr} alt="Private authenticator enrollment QR" width={240} height={240} />
        <details><summary>Enter setup key manually</summary><code className="break-all">{enrollment.secret}</code></details>
        <label className="block">Authenticator code<input required name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" className="block border p-3 rounded w-full"/></label>
        <button className="ng-button">Confirm and sign in again</button>
        <button type="button" onClick={() => enroll('start')}>Refresh enrollment</button>
      </form>}
    {notice && <p role="alert">{notice}</p>}
    <button type="button" className="underline" onClick={() => signOut({ callbackUrl: '/login?callbackUrl=/admin/staff' })}>Sign out and sign in again</button>
  </main>;
  if (data?.user.needsMfa) return (
    <form className="max-w-md mx-auto my-20 rounded-2xl bg-white p-8 space-y-5" onSubmit={async event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('code');
      const session = await update({ code });
      setError(!isStaff(session?.user.role));
    }}>
      <h1 className="text-2xl">Staff sign-in</h1>
      <label className="block">Authenticator code
        <input required name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" className="block border rounded-lg p-3 w-full mt-2" />
      </label>
      <button className="ng-button">Verify staff access</button>
      {error && <p role="alert">Verification failed. Try a fresh code.</p>}
    </form>
  );
  if (!isStaff(role)) return <Link className="block p-10" href="/login?callbackUrl=/admin/staff">Sign in with a staff account</Link>;
  const manager = operations(role);
  return <>
    <nav className="flex flex-wrap items-center gap-5 bg-[#183829] text-white px-[5%] py-4 text-sm">
      <Link href="/admin/staff" className="font-bold">Staff dashboard</Link>
      {manager && <><Link href="/admin">Products</Link><Link href="/admin/orders">Orders</Link><Link href="/admin/enquiries">Enquiries</Link></>}
      <span className="ml-auto text-[#dfeacc]">{labels[role]}</span><Link href="/">Storefront ↗</Link>
    </nav>
    {manager || path === '/admin/staff' ? <div key={data?.user.staffId}>{children}</div> : <Link className="block p-10" href="/admin/staff">Open your staff dashboard →</Link>}
  </>;
}
