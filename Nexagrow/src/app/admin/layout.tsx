'use client';

import { useSession } from 'next-auth/react';
import { useState } from 'react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { data, update, status } = useSession();
  const [error, setError] = useState(false);
  if (status === 'loading') return null;
  if (!data?.user.needsMfa) return children;
  return (
    <form className="mx-auto max-w-sm py-24 space-y-4" onSubmit={async event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('code');
      const session = await update({ code });
      setError(session?.user.role !== 'admin');
    }}>
      <label className="block">Authenticator code
        <input required name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" className="block border p-2" />
      </label>
      <button className="rounded bg-green-800 text-white p-2">Verify staff access</button>
      {error && <p role="alert">Verification failed. Wait a few seconds and use a fresh code.</p>}
    </form>
  );
}
