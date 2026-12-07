'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Invalid or missing reset link. Please request a new one.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Unable to reset password.');
        setLoading(false);
        return;
      }

      setSuccess(true);
      setTimeout(() => router.push('/login'), 2000);
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div className="text-center space-y-4">
        <p className="text-sm text-red-600">
          This password reset link is missing a token or is invalid.
        </p>
        <Link
          href="/forgot-password"
          className="inline-block font-semibold text-sm hover:underline"
          style={{ color: 'var(--leaf-600)' }}
        >
          Request a new reset link
        </Link>
      </div>
    );
  }

  if (success) {
    return (
      <div className="text-center space-y-4">
        <p className="text-sm font-medium" style={{ color: 'var(--leaf-700)' }}>
          Your password has been updated. Redirecting to sign in…
        </p>
        <Link
          href="/login"
          className="inline-block font-semibold text-sm hover:underline"
          style={{ color: 'var(--leaf-600)' }}
        >
          Sign in now
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label
          htmlFor="password"
          className="block text-sm font-medium mb-1.5"
          style={{ color: 'var(--leaf-800)' }}
        >
          New password (min 8 characters)
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password"
          required
          minLength={8}
          className="w-full px-4 py-3 rounded-xl border-2 text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2"
          style={{ borderColor: 'var(--leaf-200)' }}
          disabled={loading}
        />
      </div>

      <div>
        <label
          htmlFor="confirm-password"
          className="block text-sm font-medium mb-1.5"
          style={{ color: 'var(--leaf-800)' }}
        >
          Confirm new password
        </label>
        <input
          id="confirm-password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Confirm new password"
          required
          minLength={8}
          className="w-full px-4 py-3 rounded-xl border-2 text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2"
          style={{ borderColor: 'var(--leaf-200)' }}
          disabled={loading}
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="w-full py-3.5 rounded-xl font-semibold text-white transition-all disabled:opacity-60"
        style={{ backgroundColor: 'var(--leaf-600)' }}
      >
        {loading ? 'Updating password…' : 'Update password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div
      className="min-h-screen"
      style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--cream))' }}
    >
      <Navbar />
      <main className="pt-12 md:pt-16 pb-16 px-4 flex flex-col items-center justify-center">
        <div
          className="w-full max-w-md bg-white rounded-2xl shadow-xl border-2 p-8"
          style={{ borderColor: 'var(--leaf-200)' }}
        >
          <h1 className="text-2xl font-bold text-center mb-6" style={{ color: 'var(--leaf-800)' }}>
            Set new password
          </h1>
          <Suspense
            fallback={
              <div className="flex justify-center py-6">
                <div
                  className="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent"
                  style={{ borderColor: 'var(--leaf-600)' }}
                />
              </div>
            }
          >
            <ResetPasswordForm />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
