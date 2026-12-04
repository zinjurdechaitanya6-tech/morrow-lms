'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { apiFetch, ApiError } from '../../lib/api';
import { AuthUser } from '../../lib/types';

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [profile, setProfile] = useState<AuthUser | null>(null);
  const [weeklyMinutes, setWeeklyMinutes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }

    let active = true;
    Promise.all([
      apiFetch<AuthUser>('/auth/me'),
      apiFetch<{ weeklyLearningMinutes: number }>('/progress/me'),
    ])
      .then(([me, prog]) => {
        if (!active) return;
        setProfile(me);
        setWeeklyMinutes(prog.weeklyLearningMinutes);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load profile');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, router]);

  return (
    <AppShell title="Profile">
      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : loading || !profile ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading your profile…
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-3xl border border-[#e5e3da] bg-white p-7 md:p-9 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="h-14 w-14 rounded-2xl bg-[#335443] text-white flex items-center justify-center text-xl font-bold">
                {profile.name.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-2xl font-bold tracking-tight">{profile.name}</h1>
                  <span className="rounded-full bg-[#e7ece5] text-[#244032] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                    {profile.role}
                  </span>
                </div>
                <p className="text-sm text-[#5c645a] mt-0.5">{profile.email}</p>
                {profile.headline && (
                  <p className="text-xs text-[#3f463d] mt-1">{profile.headline}</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-[#f8f8f5] border border-[#e5e3da] px-5 py-3 text-xs">
              Weekly learning focus: <strong className="text-sm">{weeklyMinutes} min</strong>
            </div>
          </section>

          {profile.bio && (
            <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#335443] mb-2">
                About
              </h2>
              <p className="text-sm text-[#2d342b] leading-relaxed">{profile.bio}</p>
            </section>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
              <h2 className="text-lg font-bold mb-3">Interests</h2>
              {profile.interests.length === 0 ? (
                <p className="text-sm text-[#5c645a]">No interests recorded yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {profile.interests.map((interest) => (
                    <Link
                      key={interest}
                      href={`/explore?tags=${encodeURIComponent(interest)}`}
                      className="rounded-full bg-[#f2f1eb] hover:bg-[#e5e3da] px-3.5 py-1.5 text-xs font-medium text-[#2d342b] transition"
                    >
                      {interest}
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
              <h2 className="text-lg font-bold mb-3">Acquired Skills</h2>
              {!profile.skills || profile.skills.length === 0 ? (
                <p className="text-sm text-[#5c645a]">
                  Complete courses or pass quizzes to earn skills.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {profile.skills.map((skill) => (
                    <div
                      key={skill.id}
                      className="rounded-xl border border-[#ebeae2] px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-[#181c17]">{skill.name}</span>
                      <span className="text-[#5c645a] uppercase tracking-wider text-[10px]">
                        {skill.source} · {new Date(skill.acquiredAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
