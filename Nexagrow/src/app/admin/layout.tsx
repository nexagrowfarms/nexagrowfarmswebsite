'use client';

import { useSession } from 'next-auth/react';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { isStaff, operations, labels } from '@/lib/roles';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { data, update, status } = useSession();
  const [error, setError] = useState(false);
  const path = usePathname();
  const role = data?.user.role;
  if (status === 'loading') return <p className="p-10">Checking staff access…</p>;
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
