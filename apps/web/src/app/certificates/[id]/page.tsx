'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/auth-provider';
import { apiFetch, ApiError } from '../../../lib/api';
import { CertificateItem } from '../../../lib/types';

export default function CertificateDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [cert, setCert] = useState<CertificateItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    apiFetch<CertificateItem>(`/progress/certificates/${params.id}`)
      .then(setCert)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Unable to load certificate'));
  }, [authLoading, user, router, params.id]);

  return (
    <AppShell title="Certificate">
      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : !cert ? (
        <div className="rounded-2xl border border-[#e5e3da] bg-white p-10 text-center text-sm text-[#5c645a]">
          Loading certificate…
        </div>
      ) : (
        <div className="max-w-2xl mx-auto rounded-3xl border-2 border-[#335443]/30 bg-white p-10 text-center space-y-5">
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#335443]">
            ✳ Certificate of Completion
          </p>
          <h1 className="text-3xl font-bold">{cert.course.title}</h1>
          <p className="text-sm text-[#5c645a]">
            Awarded to <strong className="text-[#181c17]">{cert.user?.name || user?.name}</strong>
          </p>
          <p className="text-xs text-[#5c645a]">
            Instructor: {cert.course.instructor.name} · Issued{' '}
            {new Date(cert.issuedAt).toLocaleDateString()}
          </p>
          <div className="pt-4 border-t border-[#ebeae2] text-xs text-[#5c645a]">
            Verification Serial: <code className="font-semibold">{cert.serialNumber}</code>
          </div>
          <div className="pt-2">
            <Link href="/certificates" className="text-xs font-semibold text-[#335443] hover:underline">
              ← Back to certificates
            </Link>
          </div>
        </div>
      )}
    </AppShell>
  );
}
