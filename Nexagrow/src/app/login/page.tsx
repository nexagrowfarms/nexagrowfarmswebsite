'use client';

import { loginDestination } from '@/lib/loginDestination';
import React, { useState, useEffect } from 'react';
import { getProviders, signIn, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';

const GoogleIcon = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
  </svg>
);

const YahooIcon = () => (
  <span className="text-lg font-bold shrink-0" style={{ color: '#6001d2' }}>Y!</span>
);

export default function LoginPage() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const callbackUrl = typeof window === 'undefined' ? '/' : loginDestination(
    new URLSearchParams(window.location.search).get('callbackUrl'), window.location.origin
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [providers, setProviders] = useState<string[]>([]);
  useEffect(() => {
    getProviders().then(list => setProviders(Object.keys(list || {}))).catch(() => setProviders([]));
  }, []);

  // Redirect to home (or callbackUrl) when already signed in
  useEffect(() => {
    if (status === 'authenticated') {
      router.replace(callbackUrl);
      router.refresh();
    }
  }, [status, session, router, callbackUrl]);

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await signIn('credentials', {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });
      if (res?.error) {
        setError(res.error === 'CredentialsSignin'
          ? 'Invalid email or password.'
          : 'Sign-in is temporarily unavailable. Please try again later.');
        setLoading(false);
        return;
      }
      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError('Something went wrong.');
      setLoading(false);
    }
  };

  const handleOAuth = (provider: 'google' | 'yahoo') => {
    signIn(provider, { callbackUrl });
  };

  // Don't show login form while checking session or when authenticated (redirecting)
  if (status === 'loading' || status === 'authenticated') {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--cream))' }}>
        <Navbar />
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-t-transparent mt-32" style={{ borderColor: 'var(--leaf-600)' }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--cream))' }}>
      <Navbar />
      <main className="pt-12 md:pt-16 pb-16 px-4 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border-2 p-8" style={{ borderColor: 'var(--leaf-200)' }}>
          <h1 className="text-2xl font-bold text-center mb-8" style={{ color: 'var(--leaf-800)' }}>
            Sign in
          </h1>

          <form onSubmit={handleCredentialsSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-1.5" style={{ color: 'var(--leaf-800)' }}>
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
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="password" className="block text-sm font-medium" style={{ color: 'var(--leaf-800)' }}>
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-sm hover:underline"
                  style={{ color: 'var(--leaf-600)' }}
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="password"
                required
                className="w-full px-4 py-3 rounded-xl border-2 text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2"
                style={{ borderColor: 'var(--leaf-200)' }}
                disabled={loading}
              />
            </div>
            {error && (
              <p className="text-sm text-red-600">{error}</p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl font-semibold text-white transition-all disabled:opacity-60"
              style={{ backgroundColor: 'var(--leaf-600)' }}
            >
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          {(providers.includes('google') || providers.includes('yahoo')) && <>
          <div className="relative my-8">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" style={{ borderColor: 'var(--leaf-200)' }} />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-white px-3 text-sm" style={{ color: 'var(--leaf-600)' }}>or</span>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {providers.includes('google') && <button
              type="button"
              onClick={() => handleOAuth('google')}
              className="flex items-center justify-center gap-3 w-full py-3.5 rounded-xl border-2 font-medium text-gray-800 bg-white hover:bg-gray-50 transition-colors"
              style={{ borderColor: 'var(--leaf-200)' }}
            >
              <GoogleIcon />
              Sign in with Google
            </button>}
            {providers.includes('yahoo') && <button
              type="button"
              onClick={() => handleOAuth('yahoo')}
              className="flex items-center justify-center gap-3 w-full py-3.5 rounded-xl border-2 font-medium text-gray-800 bg-white hover:bg-gray-50 transition-colors"
              style={{ borderColor: 'var(--leaf-200)' }}
            >
              <YahooIcon />
              Sign in with Yahoo
            </button>}
          </div>

          </>}
          <p className="text-center text-sm mt-6" style={{ color: 'var(--leaf-700)' }}>
            Don&apos;t have an account?{' '}
            <Link href="/register" className="font-semibold hover:underline" style={{ color: 'var(--leaf-600)' }}>
              Sign up
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
