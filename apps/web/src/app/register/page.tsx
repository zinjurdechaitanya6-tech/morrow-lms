'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { ApiError } from '../../lib/api';

const INTEREST_OPTIONS = [
  'design',
  'product',
  'data',
  'writing',
  'technology',
  'ai',
  'leadership',
  'storytelling',
];

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'INSTRUCTOR'>('STUDENT');
  const [interests, setInterests] = useState<string[]>(['design', 'product']);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function toggleInterest(tag: string) {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register({ name, email, password, role, interests });
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to register');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell title="Create account">
      <div className="max-w-md mx-auto mt-6 rounded-2xl border border-[#e5e3da] bg-white p-8">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
          Start learning
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Create your Morrow account</h1>
        <p className="mt-1 text-sm text-[#5c645a]">
          Pick your role and interests to personalize your feed.
        </p>

        {error && (
          <div className="mt-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Full name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Sam Taylor"
              className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#335443]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sam@example.com"
              className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#335443]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">
              Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#335443]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Role</label>
            <div className="grid grid-cols-2 gap-2">
              {(['STUDENT', 'INSTRUCTOR'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setRole(option)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                    role === option
                      ? 'border-[#335443] bg-[#e7ece5] text-[#244032]'
                      : 'border-[#d9d7cd] bg-[#f8f8f5] text-[#5c645a]'
                  }`}
                >
                  {option === 'STUDENT' ? 'Learner' : 'Instructor'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3f463d] mb-1.5">Interests</label>
            <div className="flex flex-wrap gap-1.5">
              {INTEREST_OPTIONS.map((tag) => {
                const selected = interests.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleInterest(tag)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                      selected
                        ? 'bg-[#335443] text-white'
                        : 'bg-[#f2f1eb] text-[#5c645a] hover:bg-[#e5e3da]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#335443] py-2.5 text-sm font-semibold text-white hover:bg-[#274234] disabled:opacity-60 transition cursor-pointer"
          >
            {submitting ? 'Creating account...' : 'Create account →'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[#5c645a]">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-[#335443] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AppShell>
  );
}
