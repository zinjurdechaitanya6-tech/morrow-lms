'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/auth-provider';
import { apiFetch, ApiError } from '../../../lib/api';
import { CertificateItem, LessonDetail } from '../../../lib/types';
import { computeRequiredVideoSeconds } from '../../../lib/video-progress';

interface CourseProgressResponse {
  enrollmentId: string;
  courseId: string;
  status: 'ACTIVE' | 'COMPLETED';
  completedLessons: number;
  totalLessons: number;
  progressPercent: number;
  certificate?: CertificateItem | null;
  lessons: Array<{
    lessonId: string;
    title: string;
    type?: 'VIDEO' | 'TEXT';
    durationSeconds?: number;
    hasQuiz?: boolean;
    quizPassed?: boolean;
    watchedSeconds: number;
    completed: boolean;
  }>;
}

interface ProgressEventResponse {
  lessonProgress?: { completed?: boolean; watchedSeconds?: number } | null;
  courseCompleted: boolean;
  certificate: CertificateItem | null;
}

export default function LearnCoursePage() {
  const params = useParams<{ courseId: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const courseId = params.courseId;

  const [progress, setProgress] = useState<CourseProgressResponse | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [quizResult, setQuizResult] = useState<{
    score: number;
    passed: boolean;
    awardedSkills: Array<{ name: string }>;
    courseCompleted?: boolean;
    certificate?: CertificateItem | null;
  } | null>(null);
  const [certificate, setCertificate] = useState<CertificateItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeLessonIdRef = useRef<string | null>(null);
  const lastMediaTimeRef = useRef<number | null>(null);
  const accumulatedMediaSecondsRef = useRef(0);
  const isSeekingRef = useRef(false);
  const autoCompletedLessonsRef = useRef<Set<string>>(new Set());

  const loadProgress = useCallback(async () => {
    const data = await apiFetch<CourseProgressResponse>(`/progress/courses/${courseId}`);
    setProgress(data);
    if (data.certificate) {
      setCertificate(data.certificate);
    }
    for (const item of data.lessons) {
      if (item.completed) {
        autoCompletedLessonsRef.current.add(item.lessonId);
      }
    }
    setSelectedLessonId((prev) => prev ?? data.lessons[0]?.lessonId ?? null);
  }, [courseId]);

  const flushWatchDelta = useCallback(
    async (targetLessonId: string | null, options?: { roundOnEnd?: boolean }) => {
      const wholeSeconds = options?.roundOnEnd
        ? Math.round(accumulatedMediaSecondsRef.current)
        : Math.floor(accumulatedMediaSecondsRef.current);
      if (wholeSeconds < 1 || !targetLessonId) {
        return;
      }

      accumulatedMediaSecondsRef.current = Math.max(
        0,
        accumulatedMediaSecondsRef.current - wholeSeconds,
      );

      try {
        const res = await apiFetch<ProgressEventResponse>('/progress/events', {
          method: 'POST',
          body: JSON.stringify({
            courseId,
            lessonId: targetLessonId,
            eventType: 'WATCH',
            watchedSeconds: wholeSeconds,
          }),
        });
        if (res.lessonProgress?.completed) {
          autoCompletedLessonsRef.current.add(targetLessonId);
          await loadProgress();
          if (res.certificate) {
            setCertificate(res.certificate);
            setMessage('Course completed! Your certificate is ready.');
          } else {
            setMessage('Video lesson completed (90% threshold reached)!');
          }
        }
      } catch {
        if (activeLessonIdRef.current === targetLessonId) {
          accumulatedMediaSecondsRef.current += wholeSeconds;
        }
      }
    },
    [courseId, loadProgress],
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadProgress().catch((err) => {
      setError(err instanceof ApiError ? err.message : 'Unable to load course progress');
    });
  }, [authLoading, user, router, loadProgress]);

  useEffect(() => {
    if (!selectedLessonId || !user) return;
    let active = true;
    activeLessonIdRef.current = selectedLessonId;
    setQuizResult(null);
    setAnswers({});
    setMessage(null);
    lastMediaTimeRef.current = null;
    accumulatedMediaSecondsRef.current = 0;
    isSeekingRef.current = false;

    apiFetch<LessonDetail>(`/lessons/${selectedLessonId}`)
      .then((data) => {
        if (active) setLesson(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load lesson');
      });

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        lastMediaTimeRef.current = null;
        void flushWatchDelta(selectedLessonId);
      }
    };

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void flushWatchDelta(selectedLessonId);
      }
    }, 15000);

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      lastMediaTimeRef.current = null;
      void flushWatchDelta(selectedLessonId);
    };
  }, [selectedLessonId, user, flushWatchDelta]);

  const currentLessonProgress = progress?.lessons.find((l) => l.lessonId === lesson?.id);
  const isCurrentLessonCompleted = Boolean(currentLessonProgress?.completed);
  const isVideoWithThreshold =
    lesson?.type === 'VIDEO' && (lesson.durationSeconds ?? 0) > 0;
  const requiredVideoSeconds = isVideoWithThreshold
    ? computeRequiredVideoSeconds(lesson?.durationSeconds)
    : 0;

  async function handleCompleteTextLesson() {
    if (!lesson || isCurrentLessonCompleted) return;
    setMessage(null);

    try {
      const res = await apiFetch<ProgressEventResponse>('/progress/events', {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          lessonId: lesson.id,
          eventType: 'COMPLETE',
        }),
      });
      await loadProgress();
      if (res.certificate) {
        setCertificate(res.certificate);
        setMessage('Course completed! Your certificate is ready.');
      } else {
        setMessage('Lesson marked complete!');
      }
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not update progress');
    }
  }

  async function handleQuizSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!lesson?.quiz) return;
    setMessage(null);
    try {
      const payload = {
        answers: lesson.quiz.questions.map((q) => ({
          questionId: q.id,
          optionId: answers[q.id] || '',
        })),
      };
      const res = await apiFetch<{
        score: number;
        passed: boolean;
        awardedSkills: Array<{ name: string }>;
        courseCompleted?: boolean;
        certificate?: CertificateItem | null;
      }>(`/lessons/${lesson.id}/quiz/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setQuizResult(res);
      if (res.passed) {
        await loadProgress();
        if (res.certificate) {
          setCertificate(res.certificate);
          setMessage('Quiz passed and course completed! Your certificate is ready.');
        }
      }
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Quiz submission failed');
    }
  }

  return (
    <AppShell title="Learning Player">
      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}{' '}
          <Link href={`/courses/${courseId}`} className="underline font-semibold ml-2">
            Back to course
          </Link>
        </div>
      ) : !progress ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading lesson workspace…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <aside className="rounded-2xl border border-[#e5e3da] bg-white p-5 h-fit">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#335443]">
                Course Lessons
              </h2>
              <span className="text-xs font-semibold text-[#5c645a]">
                {progress.status === 'COMPLETED' ? 'Completed · ' : ''}
                {progress.progressPercent}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#ebeae2] mb-4 overflow-hidden">
              <div
                className="h-full bg-[#335443]"
                style={{ width: `${progress.progressPercent}%` }}
              />
            </div>

            <div className="space-y-1.5">
              {progress.lessons.map((item, idx) => {
                const active = item.lessonId === selectedLessonId;
                const satisfied = item.completed && (!item.hasQuiz || item.quizPassed);
                return (
                  <button
                    key={item.lessonId}
                    type="button"
                    onClick={() => setSelectedLessonId(item.lessonId)}
                    className={`w-full text-left rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center justify-between transition cursor-pointer ${
                      active
                        ? 'bg-[#e7ece5] text-[#244032] font-semibold'
                        : 'hover:bg-[#f4f3ed] text-[#3f463d]'
                    }`}
                  >
                    <span className="truncate">
                      {idx + 1}. {item.title}
                    </span>
                    <span>{satisfied ? '✓' : item.completed && item.hasQuiz ? 'Quiz' : ''}</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="lg:col-span-2 space-y-6">
            {certificate && (
              <div className="rounded-2xl border border-[#335443]/30 bg-[#eff4ee] p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase text-[#335443]">Certificate Earned</p>
                  <p className="text-sm font-medium mt-0.5">
                    Serial: <code>{certificate.serialNumber}</code>
                  </p>
                </div>
                <Link
                  href={`/certificates/${certificate.id}`}
                  className="rounded-xl bg-[#335443] px-4 py-2 text-xs font-semibold text-white"
                >
                  View certificate →
                </Link>
              </div>
            )}

            {lesson && (
              <div className="rounded-2xl border border-[#e5e3da] bg-white p-6 md:p-8 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#335443]">
                      {lesson.type} LESSON
                    </span>
                    <h1 className="text-2xl font-bold mt-1">{lesson.title}</h1>
                  </div>

                  {isCurrentLessonCompleted ? (
                    <span className="rounded-xl bg-[#e7ece5] px-4 py-2 text-xs font-semibold text-[#244032]">
                      Lesson completed ✓
                    </span>
                  ) : isVideoWithThreshold ? (
                    <span className="rounded-xl border border-[#e5e3da] bg-[#f8f8f5] px-4 py-2 text-xs font-medium text-[#5c645a]">
                      Watch 90% ({currentLessonProgress?.watchedSeconds ?? 0}s / {requiredVideoSeconds}s) to complete
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCompleteTextLesson}
                      className="rounded-xl bg-[#335443] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#274234] cursor-pointer"
                    >
                      Mark lesson complete ✓
                    </button>
                  )}
                </div>

                {lesson.type === 'VIDEO' && (
                  <div className="rounded-2xl overflow-hidden bg-[#181c17]">
                    {lesson.videoUrl ? (
                      <video
                        key={lesson.id}
                        controls
                        preload="metadata"
                        src={lesson.videoUrl}
                        className="w-full max-h-[420px] bg-black"
                        onPlay={(e) => {
                          if (!isSeekingRef.current && document.visibilityState === 'visible') {
                            lastMediaTimeRef.current = e.currentTarget.currentTime;
                          }
                        }}
                        onSeeking={() => {
                          isSeekingRef.current = true;
                          lastMediaTimeRef.current = null;
                        }}
                        onSeeked={(e) => {
                          isSeekingRef.current = false;
                          lastMediaTimeRef.current = e.currentTarget.paused
                            ? null
                            : e.currentTarget.currentTime;
                        }}
                        onWaiting={() => {
                          lastMediaTimeRef.current = null;
                        }}
                        onTimeUpdate={(e) => {
                          const video = e.currentTarget;
                          if (
                            video.paused ||
                            isSeekingRef.current ||
                            document.visibilityState !== 'visible'
                          ) {
                            lastMediaTimeRef.current = null;
                            return;
                          }
                          if (lastMediaTimeRef.current !== null) {
                            const delta = video.currentTime - lastMediaTimeRef.current;
                            if (delta > 0 && delta <= 2.5) {
                              accumulatedMediaSecondsRef.current += delta;
                            }
                          }
                          lastMediaTimeRef.current = video.currentTime;

                          if (
                            isVideoWithThreshold &&
                            !autoCompletedLessonsRef.current.has(lesson.id) &&
                            (currentLessonProgress?.watchedSeconds ?? 0) +
                              accumulatedMediaSecondsRef.current >=
                              requiredVideoSeconds
                          ) {
                            autoCompletedLessonsRef.current.add(lesson.id);
                            void flushWatchDelta(lesson.id);
                          }
                        }}
                        onPause={() => {
                          lastMediaTimeRef.current = null;
                          void flushWatchDelta(lesson.id);
                        }}
                        onEnded={() => {
                          lastMediaTimeRef.current = null;
                          void flushWatchDelta(lesson.id, { roundOnEnd: true });
                        }}
                      />
                    ) : (
                      <div className="p-8 text-center text-sm text-white/80">
                        Video URL not configured for this lesson.
                      </div>
                    )}
                  </div>
                )}

                {lesson.contentMarkdown && (
                  <div className="rounded-xl bg-[#f8f8f5] p-5 text-sm leading-relaxed whitespace-pre-wrap text-[#2d342b]">
                    {lesson.contentMarkdown}
                  </div>
                )}

                {message && <p className="text-xs font-semibold text-[#335443]">{message}</p>}

                {lesson.quiz && (
                  <div className="pt-5 border-t border-[#ebeae2]">
                    {!isCurrentLessonCompleted ? (
                      <div className="rounded-xl bg-[#f8f8f5] border border-[#e5e3da] p-4 text-xs text-[#5c645a]">
                        Complete this lesson to unlock the knowledge check ({lesson.quiz.title || 'Quiz'}).
                      </div>
                    ) : (
                      <form onSubmit={handleQuizSubmit} className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-lg font-bold">
                            {lesson.quiz.title || 'Quick Knowledge Check'}
                          </h2>
                          {currentLessonProgress?.quizPassed && (
                            <span className="rounded-full bg-[#e7ece5] px-3 py-1 text-[11px] font-semibold text-[#244032]">
                              Quiz passed ✓
                            </span>
                          )}
                        </div>
                        {lesson.quiz.questions.map((q) => (
                          <div key={q.id} className="space-y-2">
                            <p className="text-sm font-medium">{q.prompt}</p>
                            <div className="space-y-1.5">
                              {q.options.map((opt) => (
                                <label
                                  key={opt.id}
                                  className="flex items-center gap-2.5 rounded-xl border border-[#e5e3da] px-3.5 py-2.5 text-xs cursor-pointer hover:bg-[#f8f8f5]"
                                >
                                  <input
                                    type="radio"
                                    name={`question-${q.id}`}
                                    value={opt.id}
                                    checked={answers[q.id] === opt.id}
                                    onChange={() =>
                                      setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                                    }
                                    required
                                  />
                                  <span>{opt.text}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                        <button
                          type="submit"
                          className="rounded-xl border border-[#335443] text-[#335443] px-4 py-2 text-xs font-semibold hover:bg-[#eff4ee] cursor-pointer"
                        >
                          Submit quiz
                        </button>

                        {quizResult && (
                          <div
                            className={`rounded-xl p-4 text-xs ${
                              quizResult.passed
                                ? 'bg-[#eff4ee] text-[#244032]'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            <p className="font-bold">
                              Score: {quizResult.score}% — {quizResult.passed ? 'Passed!' : 'Try again'}
                            </p>
                            {quizResult.awardedSkills.length > 0 && (
                              <p className="mt-1">
                                Skills earned: {quizResult.awardedSkills.map((s) => s.name).join(', ')}
                              </p>
                            )}
                          </div>
                        )}
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
