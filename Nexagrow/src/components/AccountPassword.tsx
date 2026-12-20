'use client';
import { useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { isStaff } from '@/lib/roles';

export default function AccountPassword() {
  const { data } = useSession();
  const staff = isStaff(data?.user.role);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className="bg-white rounded-lg shadow-sm p-6 mb-8">
    <h2 className="text-xl font-semibold mb-3">Set or change your password</h2>
    <p className="text-sm mb-4">Use a password as an additional sign-in method. {staff ? 'Enter a fresh authenticator code.' : 'If you already have a password, enter it below.'}</p>
    <form className="grid gap-3 max-w-md" onSubmit={async event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      if (fields.get('password') !== fields.get('confirm')) { setNotice('Passwords do not match.'); return; }
      setBusy(true);
      try {
        const r = await fetch('/api/auth/account-password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: fields.get('password'), current: fields.get('current'), code: fields.get('code') }) });
        const result = await r.json();
        if (!r.ok) throw Error(result.error);
        await signOut({ callbackUrl: '/login' });
      } catch (error) { setNotice(error instanceof Error ? error.message : 'Please retry.'); }
      finally { setBusy(false); }
    }}>
      {staff ? <label>Fresh authenticator code<input className="block border p-2 rounded w-full" autoComplete="one-time-code" required name="code" pattern="[0-9]{6}" inputMode="numeric"/></label> :
        <label>Current password (if set)<input className="block border p-2 rounded w-full" name="current" type="password" autoComplete="current-password"/></label>}
      <label>New password<input className="block border p-2 rounded w-full" required name="password" type="password" minLength={12} autoComplete="new-password"/></label>
      <label>Confirm password<input className="block border p-2 rounded w-full" required name="confirm" type="password" minLength={12} autoComplete="new-password"/></label>
      <button className="ng-button" disabled={busy}>Save password</button>
      {notice && <p role="alert">{notice}</p>}
    </form>
  </section>;
}
