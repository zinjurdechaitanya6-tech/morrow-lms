'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { apiFetch } from '../../lib/api';
import { CertificateItem } from '../../lib/types';

export default function CertificatesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<CertificateItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    apiFetch<{ items: CertificateItem[] }>('/progress/certificates')
      .then((res) => setItems(res.items))
      .finally(() => setLoading(false));
  }, [authLoading, user, router]);

  return (
    <AppShell title="Certificates">
      <div className="mb-6">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#335443]">
          Achievements
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Earned certificates</h1>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading certificates…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Complete all lessons in an enrolled course to earn your first certificate.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {items.map((cert) => (
            <Link
              key={cert.id}
              href={`/certificates/${cert.id}`}
              className="rounded-2xl border border-[#e5e3da] bg-white p-6 hover:shadow-md transition flex flex-col justify-between gap-4"
            >
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#335443]">
                  {cert.course.category}
                </p>
                <h2 className="mt-1 text-xl font-bold">{cert.course.title}</h2>
                <p className="mt-1 text-xs text-[#5c645a]">
                  Instructor: {cert.course.instructor.name}
                </p>
              </div>
              <div className="pt-3 border-t border-[#f0efe8] flex items-center justify-between text-xs text-[#5c645a]">
                <code>{cert.serialNumber}</code>
                <span className="font-semibold text-[#335443]">View →</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}
