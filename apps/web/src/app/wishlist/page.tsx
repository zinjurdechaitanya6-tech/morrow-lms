'use client';

import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { CourseCard } from '../../components/course-card';
import { apiFetch } from '../../lib/api';
import { CourseSummary } from '../../lib/types';

export default function WishlistPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<Array<{ addedAt: string; course: CourseSummary }>>([]);
  const [loading, setLoading] = useState(true);

  const loadWishlist = useCallback(async () => {
    const res = await apiFetch<{ items: Array<{ addedAt: string; course: CourseSummary }> }>(
      '/courses/wishlist',
    );
    setItems(res.items);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadWishlist().finally(() => setLoading(false));
  }, [authLoading, user, router, loadWishlist]);

  async function handleRemove(courseId: string) {
    await apiFetch(`/courses/${courseId}/wishlist`, { method: 'DELETE' });
    setItems((prev) => prev.filter((item) => item.course.id !== courseId));
  }

  return (
    <AppShell title="Saved">
      <div className="mb-6">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
          Wishlist
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Saved courses</h1>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading saved courses…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Your wishlist is empty. Save any course from its detail page.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <div key={item.course.id} className="flex flex-col gap-2">
              <CourseCard course={item.course} />
              <button
                type="button"
                onClick={() => handleRemove(item.course.id)}
                className="rounded-xl border border-[#d9d7cd] bg-white py-2 text-xs font-medium text-[#5c645a] hover:bg-[#f2f1eb] cursor-pointer"
              >
                Remove from saved
              </button>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
