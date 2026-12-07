'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Unable to process request.');
        setLoading(false);
        return;
      }
      setMessage(
        data.message || 'If an account exists with that email, we have sent a password reset link.'
      );
      setEmail('');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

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
          <h1 className="text-2xl font-bold text-center mb-3" style={{ color: 'var(--leaf-800)' }}>
            Forgot password
          </h1>
          <p className="text-sm text-center mb-6" style={{ color: 'var(--leaf-600)' }}>
            Enter your account email and we&apos;ll send you a link to reset or set your password.
          </p>

          {message ? (
            <div className="space-y-5 text-center">
              <p
                className="text-sm rounded-xl p-4 border"
                style={{
                  color: 'var(--leaf-800)',
                  backgroundColor: 'var(--leaf-50)',
                  borderColor: 'var(--leaf-200)',
                }}
              >
                {message}
              </p>
              <Link
                href="/login"
                className="inline-block font-semibold text-sm hover:underline"
                style={{ color: 'var(--leaf-600)' }}
              >
                ← Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium mb-1.5"
                  style={{ color: 'var(--leaf-800)' }}
                >
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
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
                {loading ? 'Sending link…' : 'Send reset link'}
              </button>

              <p className="text-center text-sm" style={{ color: 'var(--leaf-700)' }}>
                Remember your password?{' '}
                <Link
                  href="/login"
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--leaf-600)' }}
                >
                  Sign in
                </Link>
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
