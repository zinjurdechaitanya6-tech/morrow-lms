'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React from 'react';
import { useAuth } from './auth-provider';

export function AppShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

  const navItems = [
    { href: '/', label: 'Home', icon: '⌂', authRequired: false },
    { href: '/explore', label: 'Explore', icon: '⌕', authRequired: false },
    { href: '/my-learning', label: 'My learning', icon: '▤', authRequired: true },
    { href: '/wishlist', label: 'Saved', icon: '♡', authRequired: true },
    { href: '/certificates', label: 'Certificates', icon: '✦', authRequired: true },
    { href: '/profile', label: 'Profile', icon: '◎', authRequired: true },
  ];

  const isStudioUser = user?.role === 'INSTRUCTOR' || user?.role === 'ADMIN';

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f8f8f5] text-[#181c17]">
      <aside className="w-full md:w-64 md:min-h-screen border-b md:border-b-0 md:border-r border-[#e5e3da] bg-[#f4f3ed] px-5 py-6 flex flex-col justify-between">
        <div>
          <Link href="/" className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#335443] text-white text-sm font-semibold">
              m
            </span>
            <span>morrow</span>
          </Link>

          <p className="mt-7 mb-2 text-[11px] font-semibold tracking-[0.14em] text-[#6d746b] uppercase">
            Your space
          </p>
          <nav className="space-y-1">
            {navItems
              .filter((item) => !item.authRequired || Boolean(user))
              .map((item) => {
                const active =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-[#e7ece5] text-[#244032] font-semibold'
                        : 'text-[#4e554c] hover:bg-[#ebeae2]'
                    }`}
                  >
                    <span className="text-base leading-none">{item.icon}</span>
                    <span>{item.label}</span>
                  </Link>
                );
              })}

            {isStudioUser && (
              <Link
                href="/studio"
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  pathname.startsWith('/studio')
                    ? 'bg-[#e7ece5] text-[#244032] font-semibold'
                    : 'text-[#4e554c] hover:bg-[#ebeae2]'
                }`}
              >
                <span className="text-base leading-none">✎</span>
                <span>Course Studio</span>
              </Link>
            )}
          </nav>
        </div>

        <div className="mt-8 pt-5 border-t border-[#e5e3da]">
          {user ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-[#335443] text-white flex items-center justify-center text-sm font-semibold">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{user.name}</p>
                  <p className="text-xs text-[#6d746b] uppercase tracking-wider">{user.role}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/login');
                }}
                className="w-full rounded-xl border border-[#d9d7cd] bg-white px-3 py-2 text-xs font-medium text-[#4e554c] hover:bg-[#f0efe8] transition cursor-pointer"
              >
                Sign out
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Link
                href="/login"
                className="w-full text-center rounded-xl bg-[#335443] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#274234] transition"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="w-full text-center rounded-xl border border-[#d9d7cd] bg-white px-4 py-2 text-xs font-semibold text-[#2d342b] hover:bg-[#f0efe8] transition"
              >
                Create account
              </Link>
            </div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-[#e5e3da] bg-[#f8f8f5]/90 backdrop-blur px-6 md:px-10 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-[#6d746b]">
            <span>Morrow</span>
            <span>/</span>
            <strong className="text-[#181c17] font-semibold">{title}</strong>
          </div>
          <Link
            href="/explore"
            className="text-xs font-semibold text-[#335443] hover:underline"
          >
            Browse catalog →
          </Link>
        </header>

        <main className="flex-1 px-6 md:px-10 py-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
