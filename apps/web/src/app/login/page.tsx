'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { ApiError } from '../../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell title="Sign in">
      <div className="max-w-md mx-auto mt-8 rounded-2xl border border-[#e5e3da] bg-white p-8">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
          Welcome back
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Sign in to Morrow</h1>
        <p className="mt-1 text-sm text-[#5c645a]">
          Continue your learning path, quizzes, and certificates.
        </p>

        {error && (
          <div className="mt-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="demo@morrow.local"
              className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#335443]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#335443]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#335443] py-2.5 text-sm font-semibold text-white hover:bg-[#274234] disabled:opacity-60 transition cursor-pointer"
          >
            {submitting ? 'Signing in...' : 'Sign in →'}
          </button>
        </form>

        <div className="mt-6 rounded-xl bg-[#f4f3ed] p-3.5 text-xs text-[#5c645a]">
          <p className="font-semibold text-[#2d342b]">Local seeded accounts</p>
          <p className="mt-1">
            Student: <code>demo@morrow.local</code> · Instructor: <code>mina@morrow.local</code> ·
            Admin: <code>admin@morrow.local</code>
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-[#5c645a]">
          New to Morrow?{' '}
          <Link href="/register" className="font-semibold text-[#335443] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </AppShell>
  );
}
