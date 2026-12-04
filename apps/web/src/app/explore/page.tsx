'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { CourseCard } from '../../components/course-card';
import { apiFetch } from '../../lib/api';
import { recordRecommendationImpressions } from '../../lib/reco-telemetry';
import { buildSearchQueryParams } from '../../lib/search-params';
import { CourseLevel, CourseSummary } from '../../lib/types';

interface SearchResponse {
  hits: Array<
    Omit<CourseSummary, 'instructor'> & {
      instructorName?: string;
      instructor?: { id: string; name: string; headline?: string | null };
    }
  >;
  totalHits: number;
  facets: {
    category?: Record<string, number>;
    level?: Record<string, number>;
    skills?: Record<string, number>;
    tags?: Record<string, number>;
  };
  page: number;
  limit: number;
}

export default function ExplorePage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState<CourseLevel | ''>('');
  const [skills, setSkills] = useState('');
  const [tags, setTags] = useState('');
  const [minRating, setMinRating] = useState('');
  const [sort, setSort] = useState<'relevance' | 'rating' | 'popular' | 'newest'>('relevance');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<CourseSummary[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seenExploreImpressionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user || loading || results.length === 0) return;
    void recordRecommendationImpressions(
      user.id,
      'explore',
      results.map((c) => c.id),
      seenExploreImpressionsRef.current,
    );
  }, [user, loading, results]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const initialTags = sp.get('tags');
    const initialSkills = sp.get('skills');
    if (initialTags) setTags(initialTags);
    if (initialSkills) setSkills(initialSkills);
  }, []);

  useEffect(() => {
    let active = true;
    async function runSearch() {
      setLoading(true);
      setError(null);
      try {
        const params = buildSearchQueryParams({
          q,
          category,
          level,
          skills,
          tags,
          minRating,
          sort,
          page,
          limit: 9,
        });

        const data = await apiFetch<SearchResponse>(`/search?${params.toString()}`, {
          skipAuth: true,
        });
        if (!active) return;

        const normalized: CourseSummary[] = data.hits.map((hit) => ({
          ...hit,
          instructor: hit.instructor ?? {
            id: '',
            name: hit.instructorName || 'Morrow Instructor',
          },
        }));
        setResults(normalized);
        setTotalHits(data.totalHits);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Search failed');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void runSearch();
    return () => {
      active = false;
    };
  }, [q, category, level, skills, tags, minRating, sort, page]);

  const hasFilters = Boolean(q || category || level || skills || tags || minRating);

  function clearAllFilters() {
    setQ('');
    setCategory('');
    setLevel('');
    setSkills('');
    setTags('');
    setMinRating('');
    setSort('relevance');
    setPage(1);
  }

  return (
    <AppShell title="Explore">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
            Catalog Search
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Explore all courses</h1>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-semibold text-[#335443] hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="rounded-2xl border border-[#e5e3da] bg-white p-5 mb-6 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search courses, skills, topics..."
            className="md:col-span-2 rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-sm focus:outline-none focus:border-[#335443]"
          />

          <select
            value={category}
            onChange={(e) => {
              setPage(1);
              setCategory(e.target.value);
            }}
            className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-sm"
          >
            <option value="">All categories</option>
            <option value="Design">Design</option>
            <option value="Product">Product</option>
            <option value="Data">Data</option>
            <option value="Writing">Writing</option>
            <option value="Technology">Technology</option>
          </select>

          <select
            value={level}
            onChange={(e) => {
              setPage(1);
              setLevel(e.target.value as CourseLevel | '');
            }}
            className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3 py-2 text-sm"
          >
            <option value="">All levels</option>
            <option value="BEGINNER">Beginner</option>
            <option value="INTERMEDIATE">Intermediate</option>
            <option value="ADVANCED">Advanced</option>
            <option value="ALL_LEVELS">All levels</option>
          </select>

          <div className="flex gap-2">
            <select
              value={minRating}
              onChange={(e) => {
                setPage(1);
                setMinRating(e.target.value);
              }}
              className="w-1/2 rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-2.5 py-2 text-xs"
            >
              <option value="">Any rating</option>
              <option value="4.5">4.5★+</option>
              <option value="4.8">4.8★+</option>
            </select>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              className="w-1/2 rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-2.5 py-2 text-xs"
            >
              <option value="relevance">Relevance</option>
              <option value="popular">Popular</option>
              <option value="rating">Top rated</option>
              <option value="newest">Newest</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            value={skills}
            onChange={(e) => {
              setPage(1);
              setSkills(e.target.value);
            }}
            placeholder="Filter by skills (comma-separated, e.g. visual hierarchy, dashboards)"
            className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs focus:outline-none focus:border-[#335443]"
          />

          <input
            type="text"
            value={tags}
            onChange={(e) => {
              setPage(1);
              setTags(e.target.value);
            }}
            placeholder="Filter by tags (comma-separated, e.g. design, ai)"
            className="rounded-xl border border-[#d9d7cd] bg-[#f8f8f5] px-3.5 py-2 text-xs focus:outline-none focus:border-[#335443]"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Searching catalog…
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          No courses match your filters. Try clearing a filter or searching another term.
        </div>
      ) : (
        <>
          <p className="text-xs text-[#5c645a] mb-4">{totalHits} courses found</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {results.map((course) => (
              <CourseCard key={course.id} course={course} placement={user ? 'explore' : undefined} />
            ))}
          </div>
          <div className="mt-8 flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl border border-[#d9d7cd] bg-white px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              ← Previous
            </button>
            <span className="text-xs text-[#5c645a]">Page {page}</span>
            <button
              type="button"
              disabled={results.length < 9}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-xl border border-[#d9d7cd] bg-white px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              Next →
            </button>
          </div>
        </>
      )}
    </AppShell>
  );
}
