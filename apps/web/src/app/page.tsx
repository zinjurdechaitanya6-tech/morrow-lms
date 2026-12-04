'use client';

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import { AppShell } from '../components/app-shell';
import { useAuth } from '../components/auth-provider';
import { CourseCard } from '../components/course-card';
import { apiFetch } from '../lib/api';
import { recordRecommendationImpressions } from '../lib/reco-telemetry';
import {
  AVAILABLE_TARGET_SKILLS,
  buildSkillGapPath,
  CAREER_TARGET_PRESETS,
  selectCareerPreset,
  toggleTargetSkill,
} from '../lib/skillgap';
import { CourseSummary, EnrollmentItem } from '../lib/types';

export default function HomePage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<'user' | 'skillgap' | 'catalog'>('user');
  const [selectedCareer, setSelectedCareer] = useState<string>('all');
  const [targetSkills, setTargetSkills] = useState<string[]>([]);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [becauseWatchedTitle, setBecauseWatchedTitle] = useState<string | null>(null);
  const [becauseWatchedCourses, setBecauseWatchedCourses] = useState<CourseSummary[]>([]);
  const [weeklyMinutes, setWeeklyMinutes] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seenImpressionsRef = useRef<Set<string>>(new Set());

  const mainPlacement = !user
    ? undefined
    : tab === 'catalog'
      ? 'catalog'
      : tab === 'user'
        ? 'home-recommended'
        : 'home-skillgap';

  useEffect(() => {
    if (!user || !mainPlacement || loading || courses.length === 0) return;
    void recordRecommendationImpressions(
      user.id,
      mainPlacement,
      courses.map((c) => c.id),
      seenImpressionsRef.current,
    );
  }, [user, mainPlacement, loading, courses]);

  useEffect(() => {
    if (!user || becauseWatchedCourses.length === 0) return;
    void recordRecommendationImpressions(
      user.id,
      'home-because-watched',
      becauseWatchedCourses.map((c) => c.id),
      seenImpressionsRef.current,
    );
  }, [user, becauseWatchedCourses]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (!user || tab === 'catalog') {
          const catalog = await apiFetch<{ items: CourseSummary[] }>('/courses?limit=8', {
            skipAuth: true,
          });
          if (active) setCourses(catalog.items);
        } else if (tab === 'user') {
          const reco = await apiFetch<{ items: CourseSummary[] }>('/recommendations/user?limit=8');
          if (active) setCourses(reco.items);
        } else {
          const gap = await apiFetch<{ items: CourseSummary[] }>(
            buildSkillGapPath(targetSkills, 8),
          );
          if (active) setCourses(gap.items);
        }

        if (user) {
          const [enrRes, progRes] = await Promise.all([
            apiFetch<{ items: EnrollmentItem[] }>('/enrollments/me'),
            apiFetch<{
              weeklyLearningMinutes: number;
              lastWatchedCourse: { id: string; title: string } | null;
            }>('/progress/me'),
          ]);
          if (!active) return;

          setEnrollments(enrRes.items);
          setWeeklyMinutes(progRes.weeklyLearningMinutes);

          const recentWatched = progRes.lastWatchedCourse;
          if (recentWatched) {
            try {
              const simRes = await apiFetch<{ items: CourseSummary[] }>(
                `/recommendations/similar/${recentWatched.id}?limit=3`,
              );
              if (active) {
                setBecauseWatchedTitle(recentWatched.title);
                setBecauseWatchedCourses(simRes.items);
              }
            } catch {
              if (active) {
                setBecauseWatchedTitle(null);
                setBecauseWatchedCourses([]);
              }
            }
          } else {
            setBecauseWatchedTitle(null);
            setBecauseWatchedCourses([]);
          }
        } else if (active) {
          setEnrollments([]);
          setWeeklyMinutes(0);
          setBecauseWatchedTitle(null);
          setBecauseWatchedCourses([]);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load learning feed');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [user, authLoading, tab, targetSkills]);

  const activeEnrollment = enrollments.find((e) => e.status === 'ACTIVE') ?? enrollments[0];

  return (
    <AppShell title="Home">
      <section className="rounded-3xl border border-[#e5e3da] bg-white p-7 md:p-9 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
            ✳ Morrow Learning
          </p>
          <h1 className="mt-2 text-3xl md:text-4xl font-bold tracking-tight leading-tight">
            A little progress <em className="not-italic text-[#335443]">goes a long way.</em>
          </h1>
          <p className="mt-2 text-sm text-[#5c645a]">
            {user
              ? `Welcome back, ${user.name}. You’ve logged ${weeklyMinutes} learning minutes in the last 7 days.`
              : 'Sign in to unlock personalized recommendations, progress tracking, quizzes, and certificates.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          {user ? (
            <Link
              href="/my-learning"
              className="rounded-xl bg-[#335443] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274234] transition"
            >
              My learning ({enrollments.length}) →
            </Link>
          ) : (
            <Link
              href="/login"
              className="rounded-xl bg-[#335443] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274234] transition"
            >
              Sign in to personalize →
            </Link>
          )}
        </div>
      </section>

      {activeEnrollment && (
        <section className="mt-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold">Pick up where you left off</h2>
            <Link href="/my-learning" className="text-xs font-semibold text-[#335443] hover:underline">
              View all learning ↗
            </Link>
          </div>
          <div className="rounded-2xl border border-[#e5e3da] bg-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#335443]">
                {activeEnrollment.course.category}
              </span>
              <h3 className="mt-1 text-xl font-bold">{activeEnrollment.course.title}</h3>
              <p className="mt-1 text-xs text-[#5c645a]">
                {activeEnrollment.completedLessons} of {activeEnrollment.totalLessons} lessons ·{' '}
                {activeEnrollment.progressPercent}% complete
              </p>
              <div className="mt-3 h-2 w-64 max-w-full rounded-full bg-[#ebeae2] overflow-hidden">
                <div
                  className="h-full bg-[#335443] rounded-full"
                  style={{ width: `${activeEnrollment.progressPercent}%` }}
                />
              </div>
            </div>
            <Link
              href={`/learn/${activeEnrollment.course.id}`}
              className="inline-flex items-center justify-center rounded-xl bg-[#335443] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274234] transition"
            >
              Continue learning →
            </Link>
          </div>
        </section>
      )}

      <section className="mt-10">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#6d746b]">
              A path that feels like yours
            </p>
            <h2 className="text-2xl font-bold mt-1">
              {user ? 'Picked for you ✳' : 'Featured courses ✳'}
            </h2>
          </div>

          {user && (
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'user' as const, label: 'Recommended for you' },
                { id: 'skillgap' as const, label: 'Build a skill' },
                { id: 'catalog' as const, label: 'All courses' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#335443] text-white'
                      : 'bg-white border border-[#e5e3da] text-[#4e554c] hover:bg-[#f2f1eb]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {user && tab === 'skillgap' && (
          <div className="mb-6 rounded-2xl border border-[#e5e3da] bg-white p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#244032]">Target career or skill focus</p>
                <p className="text-[11px] text-[#5c645a]">
                  Choose a career path or select specific skills to find courses that fill your gaps.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Target career path"
                  value={selectedCareer}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedCareer(nextId);
                    setTargetSkills(selectCareerPreset(nextId));
                  }}
                  className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs font-medium"
                >
                  {CAREER_TARGET_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                {targetSkills.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCareer('all');
                      setTargetSkills([]);
                    }}
                    className="text-xs font-semibold text-[#335443] hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {AVAILABLE_TARGET_SKILLS.map((skill) => {
                const selected = targetSkills.includes(skill);
                return (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => {
                      setSelectedCareer('custom');
                      setTargetSkills((prev) => toggleTargetSkill(prev, skill));
                    }}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
                      selected
                        ? 'bg-[#335443] text-white'
                        : 'bg-[#f2f1eb] text-[#4e554c] hover:bg-[#e5e3da]'
                    }`}
                  >
                    {skill}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 mb-4">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
            Finding your next good thing…
          </div>
        ) : courses.length === 0 ? (
          <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
            {tab === 'skillgap'
              ? 'No missing skills found for your current selection — try another target career or skill set.'
              : 'No courses found yet. Explore the catalog to discover new topics.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {courses.map((course) => (
              <CourseCard key={course.id} course={course} placement={mainPlacement} />
            ))}
          </div>
        )}
      </section>

      {user && becauseWatchedTitle && becauseWatchedCourses.length > 0 && (
        <section className="mt-12">
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#6d746b]">
            Keep exploring
          </p>
          <h2 className="text-2xl font-bold mt-1 mb-5">
            Because you watched <em className="not-italic text-[#335443]">{becauseWatchedTitle}</em>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {becauseWatchedCourses.map((course) => (
              <CourseCard key={course.id} course={course} placement="home-because-watched" />
            ))}
          </div>
        </section>
      )}
    </AppShell>
  );
}
