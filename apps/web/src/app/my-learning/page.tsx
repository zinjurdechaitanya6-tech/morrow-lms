'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { apiFetch } from '../../lib/api';
import { EnrollmentItem } from '../../lib/types';

export default function MyLearningPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [skills, setSkills] = useState<Array<{ id: string; name: string; source: string }>>([]);
  const [weeklyMinutes, setWeeklyMinutes] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }

    Promise.all([
      apiFetch<{ items: EnrollmentItem[] }>('/enrollments/me'),
      apiFetch<{
        weeklyLearningMinutes: number;
        skills: Array<{ id: string; name: string; source: string }>;
      }>('/progress/me'),
    ])
      .then(([enr, prog]) => {
        setEnrollments(enr.items);
        setWeeklyMinutes(prog.weeklyLearningMinutes);
        setSkills(prog.skills);
      })
      .finally(() => setLoading(false));
  }, [authLoading, user, router]);

  return (
    <AppShell title="My learning">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
            Your progress
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">My learning</h1>
        </div>
        <div className="rounded-xl border border-[#e5e3da] bg-white px-4 py-2.5 text-xs">
          Weekly focus: <strong>{weeklyMinutes} min</strong> · Earned skills:{' '}
          <strong>{skills.length}</strong>
        </div>
      </div>

      {skills.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-1.5">
          {skills.map((s) => (
            <span
              key={s.id}
              className="rounded-full bg-[#e7ece5] text-[#244032] px-3 py-1 text-xs font-medium"
            >
              {s.name}
            </span>
          ))}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading your courses…
        </div>
      ) : enrollments.length === 0 ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          You haven’t enrolled in any courses yet.{' '}
          <Link href="/explore" className="text-[#335443] font-semibold underline">
            Explore catalog
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {enrollments.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-[#e5e3da] bg-white p-6 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#335443]">
                  <span>{item.course.category}</span>
                  <span>{item.status}</span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold">{item.course.title}</h2>
                <p className="mt-1 text-xs text-[#5c645a]">{item.course.instructor.name}</p>
                <div className="mt-4 h-2 w-full rounded-full bg-[#ebeae2] overflow-hidden">
                  <div
                    className="h-full bg-[#335443]"
                    style={{ width: `${item.progressPercent}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-[#5c645a]">
                  {item.completedLessons} of {item.totalLessons} lessons ({item.progressPercent}%)
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#f0efe8]">
                <Link
                  href={`/courses/${item.course.id}`}
                  className="text-xs font-medium text-[#5c645a] hover:underline"
                >
                  Course details
                </Link>
                <Link
                  href={`/learn/${item.course.id}`}
                  className="rounded-xl bg-[#335443] px-4 py-2 text-xs font-semibold text-white hover:bg-[#274234]"
                >
                  {item.status === 'COMPLETED' ? 'Review' : 'Continue →'}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
