'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { apiFetch, ApiError } from '../../lib/api';
import { CourseLevel, CourseSummary, LessonType } from '../../lib/types';

interface QuizQuestionDraft {
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  skillSlug: string;
}

export default function StudioPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create course form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Design');
  const [level, setLevel] = useState<CourseLevel>('BEGINNER');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [tags, setTags] = useState('design, storytelling');
  const [skills, setSkills] = useState('visual hierarchy');
  const [isPublished, setIsPublished] = useState(true);

  // Add lesson + nested quiz form
  const [lessonCourseId, setLessonCourseId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonOrder, setLessonOrder] = useState(1);
  const [lessonType, setLessonType] = useState<LessonType>('TEXT');
  const [lessonBody, setLessonBody] = useState('');
  const [includeQuiz, setIncludeQuiz] = useState(false);
  const [quizTitle, setQuizTitle] = useState('Quick Knowledge Check');
  const [quizPassScore, setQuizPassScore] = useState(70);
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionDraft[]>([
    {
      prompt: '',
      options: ['', ''],
      correctOptionIndex: 0,
      skillSlug: '',
    },
  ]);

  const isAllowed = user?.role === 'INSTRUCTOR' || user?.role === 'ADMIN';

  const loadCourses = useCallback(async () => {
    const res = await apiFetch<{ items: CourseSummary[] }>('/courses/manage');
    setCourses(res.items);
    if (!lessonCourseId && res.items[0]) {
      setLessonCourseId(res.items[0].id);
    }
  }, [lessonCourseId]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    if (isAllowed) {
      loadCourses().catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Unable to load managed courses');
      });
    }
  }, [authLoading, user, isAllowed, router, loadCourses]);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const created = await apiFetch<CourseSummary>('/courses', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          category,
          level,
          durationMinutes: Number(durationMinutes),
          isPublished,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          skills: skills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setTitle('');
      setDescription('');
      setMessage(`Created course "${created.title}" (${created.id})`);
      await loadCourses();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create course');
    }
  }

  async function handlePublishState(courseId: string, nextPublished: boolean) {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/courses/${courseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: nextPublished }),
      });
      setMessage(
        nextPublished ? `Published / restored course ${courseId}` : `Unpublished course ${courseId}`,
      );
      await loadCourses();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update course status');
    }
  }

  async function handleArchiveCourse(courseId: string) {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/courses/${courseId}`, { method: 'DELETE' });
      setMessage(`Archived course ${courseId}`);
      await loadCourses();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to archive course');
    }
  }

  function updateQuestion(idx: number, patch: Partial<QuizQuestionDraft>) {
    setQuizQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  }

  function updateOption(qIdx: number, optIdx: number, value: string) {
    setQuizQuestions((prev) =>
      prev.map((q, i) =>
        i === qIdx
          ? { ...q, options: q.options.map((opt, j) => (j === optIdx ? value : opt)) }
          : q,
      ),
    );
  }

  async function handleAddLesson(e: React.FormEvent) {
    e.preventDefault();
    if (!lessonCourseId) return;
    setError(null);
    setMessage(null);

    try {
      const payload: Record<string, unknown> = {
        title: lessonTitle,
        order: Number(lessonOrder),
        type: lessonType,
        ...(lessonType === 'VIDEO'
          ? {
              videoUrl:
                lessonBody || 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
            }
          : { contentMarkdown: lessonBody }),
        durationSeconds: 300,
      };

      if (includeQuiz) {
        payload.quiz = {
          title: quizTitle || undefined,
          passScore: Number(quizPassScore),
          questions: quizQuestions.map((q) => ({
            prompt: q.prompt,
            options: q.options.map((o) => o.trim()).filter(Boolean),
            correctOptionIndex: Number(q.correctOptionIndex),
            ...(q.skillSlug.trim() ? { skillSlug: q.skillSlug.trim() } : {}),
          })),
        };
      }

      await apiFetch(`/courses/${lessonCourseId}/lessons`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setLessonTitle('');
      setLessonBody('');
      setIncludeQuiz(false);
      setQuizQuestions([{ prompt: '', options: ['', ''], correctOptionIndex: 0, skillSlug: '' }]);
      setMessage(`Added lesson${includeQuiz ? ' with quiz' : ''} to course ${lessonCourseId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to add lesson');
    }
  }

  return (
    <AppShell title="Course Studio">
      {!authLoading && user && !isAllowed ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
          Course Studio is restricted to <strong>INSTRUCTOR</strong> and <strong>ADMIN</strong>{' '}
          accounts.
        </div>
      ) : (
        <div className="space-y-8">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
              {user?.role} Workspace
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">Course Studio</h1>
          </div>

          {message && (
            <div className="rounded-xl border border-[#335443]/30 bg-[#eff4ee] px-4 py-3 text-xs font-semibold text-[#244032]">
              {message}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleCreateCourse}
              className="rounded-2xl border border-[#e5e3da] bg-white p-6 space-y-3 h-fit"
            >
              <h2 className="text-lg font-bold">Create course</h2>
              <input
                type="text"
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Course title"
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-sm"
              />
              <textarea
                required
                minLength={10}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Course description"
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Category"
                  className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs"
                />
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as CourseLevel)}
                  className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-2.5 py-2 text-xs"
                >
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                  <option value="ALL_LEVELS">All levels</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs"
                />
              </div>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Tags (comma-separated)"
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs"
              />
              <input
                type="text"
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                placeholder="Skills (comma-separated)"
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs"
              />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <span>Publish immediately</span>
              </label>
              <button
                type="submit"
                className="rounded-xl bg-[#335443] px-4 py-2 text-xs font-semibold text-white hover:bg-[#274234] cursor-pointer"
              >
                Create course →
              </button>
            </form>

            <form
              onSubmit={handleAddLesson}
              className="rounded-2xl border border-[#e5e3da] bg-white p-6 space-y-3"
            >
              <h2 className="text-lg font-bold">Add lesson & optional quiz</h2>
              <select
                required
                value={lessonCourseId}
                onChange={(e) => setLessonCourseId(e.target.value)}
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs"
              >
                <option value="">Select course...</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.id})
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="Lesson title"
                  className="col-span-2 rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={lessonOrder}
                  onChange={(e) => setLessonOrder(Number(e.target.value))}
                  className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs"
                />
              </div>

              <select
                value={lessonType}
                onChange={(e) => setLessonType(e.target.value as LessonType)}
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-xs"
              >
                <option value="TEXT">Text / Markdown</option>
                <option value="VIDEO">Video URL</option>
              </select>

              <textarea
                rows={2}
                value={lessonBody}
                onChange={(e) => setLessonBody(e.target.value)}
                placeholder={lessonType === 'VIDEO' ? 'Video URL (mp4/webm)' : 'Markdown content'}
                className="w-full rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs"
              />

              <label className="flex items-center gap-2 text-xs font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={includeQuiz}
                  onChange={(e) => setIncludeQuiz(e.target.checked)}
                />
                <span>Attach quiz to this lesson</span>
              </label>

              {includeQuiz && (
                <div className="rounded-xl border border-[#e5e3da] bg-[#f8f8f5] p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={quizTitle}
                      onChange={(e) => setQuizTitle(e.target.value)}
                      placeholder="Quiz title"
                      className="col-span-2 rounded-lg border border-[#d9d7cd] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={quizPassScore}
                      onChange={(e) => setQuizPassScore(Number(e.target.value))}
                      placeholder="Pass %"
                      className="rounded-lg border border-[#d9d7cd] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {quizQuestions.map((q, qIdx) => (
                    <div key={qIdx} className="rounded-lg bg-white border border-[#e5e3da] p-3 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[11px] font-semibold uppercase text-[#335443]">
                          Question {qIdx + 1}
                        </span>
                        {quizQuestions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setQuizQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                            }
                            className="text-[11px] text-red-600 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        required
                        value={q.prompt}
                        onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                        placeholder="Question prompt"
                        className="w-full rounded-lg border border-[#d9d7cd] px-2.5 py-1.5 text-xs"
                      />
                      <div className="space-y-1.5">
                        {q.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${qIdx}`}
                              checked={q.correctOptionIndex === optIdx}
                              onChange={() =>
                                updateQuestion(qIdx, { correctOptionIndex: optIdx })
                              }
                            />
                            <input
                              type="text"
                              required
                              value={opt}
                              onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                              placeholder={`Option ${optIdx + 1}`}
                              className="flex-1 rounded-lg border border-[#d9d7cd] px-2.5 py-1 text-xs"
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, { options: [...q.options, ''] })
                          }
                          className="text-[11px] font-semibold text-[#335443] hover:underline cursor-pointer"
                        >
                          + Add option
                        </button>
                      </div>
                      <input
                        type="text"
                        value={q.skillSlug}
                        onChange={(e) => updateQuestion(qIdx, { skillSlug: e.target.value })}
                        placeholder="Optional skill slug (e.g. visual-hierarchy)"
                        className="w-full rounded-lg border border-[#d9d7cd] px-2.5 py-1 text-xs"
                      />
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      setQuizQuestions((prev) => [
                        ...prev,
                        { prompt: '', options: ['', ''], correctOptionIndex: 0, skillSlug: '' },
                      ])
                    }
                    className="text-xs font-semibold text-[#335443] hover:underline cursor-pointer"
                  >
                    + Add another question
                  </button>
                </div>
              )}

              <button
                type="submit"
                className="rounded-xl border border-[#335443] text-[#335443] px-4 py-2 text-xs font-semibold hover:bg-[#eff4ee] cursor-pointer"
              >
                Add lesson
              </button>
            </form>
          </div>

          <section className="rounded-2xl border border-[#e5e3da] bg-white p-6">
            <h2 className="text-lg font-bold mb-4">Your courses (Published, Drafts & Archived)</h2>
            {courses.length === 0 ? (
              <p className="text-sm text-[#5c645a]">No courses found for your account.</p>
            ) : (
              <div className="divide-y divide-[#f0efe8]">
                {courses.map((c) => {
                  const statusLabel = c.archivedAt
                    ? 'ARCHIVED'
                    : c.isPublished
                      ? 'PUBLISHED'
                      : 'DRAFT';
                  const canArchive = user?.role === 'ADMIN' || !c.isPublished;

                  return (
                    <div
                      key={c.id}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/courses/${c.id}`}
                            className="font-semibold text-sm hover:underline"
                          >
                            {c.title}
                          </Link>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              statusLabel === 'PUBLISHED'
                                ? 'bg-[#e7ece5] text-[#244032]'
                                : statusLabel === 'DRAFT'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#5c645a]">
                          ID: <code>{c.id}</code> · {c.category} · {c.enrollmentCount} learners
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {statusLabel !== 'PUBLISHED' ? (
                          <button
                            type="button"
                            onClick={() => handlePublishState(c.id, true)}
                            className="rounded-lg bg-[#335443] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            {c.archivedAt ? 'Restore & Publish' : 'Publish'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handlePublishState(c.id, false)}
                            className="rounded-lg border border-[#d9d7cd] px-3 py-1.5 text-xs font-medium text-[#4e554c] cursor-pointer"
                          >
                            Unpublish
                          </button>
                        )}
                        {canArchive && !c.archivedAt && (
                          <button
                            type="button"
                            onClick={() => handleArchiveCourse(c.id)}
                            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
