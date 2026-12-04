'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/auth-provider';
import { CourseCard } from '../../../components/course-card';
import { apiFetch, ApiError } from '../../../lib/api';
import { recordRecommendationImpressions } from '../../../lib/reco-telemetry';
import { CourseDetail, CourseSummary, RatingItem } from '../../../lib/types';

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const courseId = params.id;

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [ratings, setRatings] = useState<RatingItem[]>([]);
  const [similar, setSimilar] = useState<CourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [score, setScore] = useState(5);
  const [review, setReview] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);
  const recordedViewKeyRef = useRef<string | null>(null);
  const seenSimilarImpressionsRef = useRef<Set<string>>(new Set());

  const loadCourse = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await apiFetch<CourseDetail>(`/courses/${courseId}`);
      setCourse(detail);

      if (user) {
        const viewKey = `${user.id}:${courseId}`;
        if (recordedViewKeyRef.current !== viewKey) {
          recordedViewKeyRef.current = viewKey;
          void apiFetch('/interactions', {
            method: 'POST',
            body: JSON.stringify({
              courseId,
              eventType: 'VIEW',
              source: 'course-detail',
            }),
          }).catch(() => undefined);
        }
      }

      try {
        const ratingsRes = await apiFetch<{ items: RatingItem[] }>(
          `/courses/${courseId}/ratings`,
        );
        setRatings(ratingsRes.items);
      } catch {
        setRatings([]);
      }

      if (user && !detail.archivedAt) {
        try {
          const simRes = await apiFetch<{ items: CourseSummary[] }>(
            `/recommendations/similar/${courseId}?limit=3`,
          );
          setSimilar(simRes.items);
        } catch {
          setSimilar([]);
        }
      } else {
        setSimilar([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load course');
    } finally {
      setLoading(false);
    }
  }, [courseId, user]);

  useEffect(() => {
    void loadCourse();
  }, [loadCourse]);

  useEffect(() => {
    if (!user || similar.length === 0) return;
    void recordRecommendationImpressions(
      user.id,
      'course-similar',
      similar.map((item) => item.id),
      seenSimilarImpressionsRef.current,
    );
  }, [user, similar]);

  async function handleEnroll() {
    if (!user) {
      router.push('/login');
      return;
    }
    try {
      await apiFetch('/enrollments', {
        method: 'POST',
        body: JSON.stringify({ courseId }),
      });
      router.push(`/learn/${courseId}`);
    } catch (err) {
      setActionMessage(err instanceof ApiError ? err.message : 'Enrollment failed');
    }
  }

  async function handleToggleWishlist() {
    if (!user || !course) {
      router.push('/login');
      return;
    }
    try {
      if (course.isWishlisted) {
        await apiFetch(`/courses/${courseId}/wishlist`, { method: 'DELETE' });
        setCourse({ ...course, isWishlisted: false });
        setActionMessage('Removed from saved courses');
      } else {
        await apiFetch(`/courses/${courseId}/wishlist`, { method: 'POST' });
        setCourse({ ...course, isWishlisted: true });
        setActionMessage('Saved to your wishlist');
      }
    } catch (err) {
      setActionMessage(err instanceof ApiError ? err.message : 'Wishlist update failed');
    }
  }

  async function handleSubmitRating(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingRating(true);
    setActionMessage(null);
    try {
      await apiFetch(`/courses/${courseId}/ratings`, {
        method: 'POST',
        body: JSON.stringify({ score, review }),
      });
      setReview('');
      setActionMessage('Rating saved');
      await loadCourse();
    } catch (err) {
      setActionMessage(err instanceof ApiError ? err.message : 'Unable to submit rating');
    } finally {
      setSubmittingRating(false);
    }
  }

  async function handleDeleteRating(ratingId: string) {
    try {
      await apiFetch(`/ratings/${ratingId}`, { method: 'DELETE' });
      setActionMessage('Rating removed');
      await loadCourse();
    } catch (err) {
      setActionMessage(err instanceof ApiError ? err.message : 'Unable to delete rating');
    }
  }

  return (
    <AppShell title={course?.title || 'Course'}>
      {loading ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading course…
        </div>
      ) : error || !course ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error || 'Course not found'}
        </div>
      ) : (
        <div className="space-y-8">
          <section
            className="rounded-3xl border border-[#e5e3da] p-7 md:p-10"
            style={{ backgroundColor: course.coverColor || '#dce8d9' }}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2d342b]">
              <span>{course.category}</span>
              <span>·</span>
              <span>{course.level.replace('_', ' ')}</span>
              <span>·</span>
              <span>{course.durationMinutes}m</span>
              {course.archivedAt && (
                <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-[10px]">
                  Archived (Enrolled Access)
                </span>
              )}
            </div>

            <h1 className="mt-3 text-3xl md:text-4xl font-bold tracking-tight">{course.title}</h1>
            <p className="mt-3 max-w-2xl text-sm md:text-base text-[#2d342b]/85">
              {course.description}
            </p>

            <p className="mt-4 text-xs font-medium text-[#2d342b]">
              Instructor: <strong>{course.instructor.name}</strong>
              {course.instructor.headline ? ` · ${course.instructor.headline}` : ''} · ★{' '}
              {course.avgRating.toFixed(1)} ({course.ratingCount} ratings)
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {course.skills.map((skill) => (
                <span
                  key={skill}
                  className="rounded-full bg-white/85 px-3 py-1 text-xs font-medium text-[#244032]"
                >
                  {skill}
                </span>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {course.isEnrolled ? (
                <Link
                  href={`/learn/${course.id}`}
                  className="rounded-xl bg-[#335443] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274234] transition"
                >
                  Continue learning →
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={handleEnroll}
                  className="rounded-xl bg-[#335443] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#274234] transition cursor-pointer"
                >
                  Enroll & start learning →
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleWishlist}
                className="rounded-xl border border-[#2d342b]/20 bg-white/90 px-4 py-2.5 text-sm font-semibold text-[#181c17] hover:bg-white transition cursor-pointer"
              >
                {course.isWishlisted ? '♥ Saved' : '♡ Save for later'}
              </button>
            </div>

            {actionMessage && (
              <p className="mt-3 text-xs font-semibold text-[#244032]">{actionMessage}</p>
            )}
          </section>

          <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
            <h2 className="text-xl font-bold mb-4">Curriculum</h2>
            {course.modules.length === 0 ? (
              <p className="text-sm text-[#5c645a]">Lessons are being prepared for this course.</p>
            ) : (
              <div className="space-y-4">
                {course.modules.map((mod) => (
                  <div key={mod.id} className="rounded-xl border border-[#ebeae2] p-4">
                    <h3 className="text-sm font-bold text-[#244032]">
                      Module {mod.order}: {mod.title}
                    </h3>
                    <ul className="mt-2 divide-y divide-[#f0efe8]">
                      {mod.lessons.map((lesson) => (
                        <li
                          key={lesson.id}
                          className="py-2.5 flex items-center justify-between text-sm"
                        >
                          <span>
                            {lesson.order}. {lesson.title}{' '}
                            <span className="ml-2 text-[11px] uppercase text-[#6d746b]">
                              {lesson.type}
                            </span>
                          </span>
                          <span className="text-xs text-[#6d746b]">
                            {Math.max(1, Math.round(lesson.durationSeconds / 60))}m
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
            <h2 className="text-xl font-bold mb-4">Learner Reviews</h2>
            {course.isEnrolled && (
              <form onSubmit={handleSubmitRating} className="mb-6 rounded-xl bg-[#f8f8f5] p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-semibold">Your rating:</label>
                  <select
                    value={score}
                    onChange={(e) => setScore(Number(e.target.value))}
                    className="rounded-lg border border-[#d9d7cd] bg-white px-2.5 py-1 text-xs"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} ★
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                  placeholder="Share what you learned..."
                  className="w-full rounded-xl border border-[#d9d7cd] bg-white px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={submittingRating}
                  className="rounded-xl bg-[#335443] px-4 py-2 text-xs font-semibold text-white hover:bg-[#274234] cursor-pointer"
                >
                  {submittingRating ? 'Saving...' : 'Submit rating'}
                </button>
              </form>
            )}

            {ratings.length === 0 ? (
              <p className="text-sm text-[#5c645a]">No reviews yet.</p>
            ) : (
              <div className="space-y-3">
                {ratings.map((r) => (
                  <div key={r.id} className="rounded-xl border border-[#ebeae2] p-4 flex justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold">
                        {r.user.name} · <span className="text-[#335443]">★ {r.score}</span>
                      </p>
                      {r.review && <p className="mt-1 text-sm text-[#3f463d]">{r.review}</p>}
                    </div>
                    {(user?.id === r.userId || user?.role === 'ADMIN') && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRating(r.id)}
                        className="text-xs text-red-600 hover:underline self-start cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {similar.length > 0 && (
            <section>
              <h2 className="text-xl font-bold mb-4">Similar courses</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {similar.map((item) => (
                  <CourseCard key={item.id} course={item} placement="course-similar" />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
