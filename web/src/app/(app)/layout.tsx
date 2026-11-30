'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { AssistantProvider } from '@/components/assistant/assistant-provider';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth/auth-context';

const NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/profile', label: 'Profile' },
  { href: '/jobs', label: 'Jobs' },
  { href: '/resumes', label: 'Resumes' },
  { href: '/settings', label: 'Settings' },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { status, user, logout, signedOutRedirect } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') router.replace(signedOutRedirect);
  }, [status, router, signedOutRedirect]);

  if (status !== 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
        <span
          className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"
          aria-hidden
        />
        <span className="sr-only">Loading</span>
      </div>
    );
  }

  return (
    <AssistantProvider>
      <div className="min-h-screen">
        <header className="relative border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-x-6 px-4 py-3">
            <Link href="/dashboard" className="text-lg font-semibold tracking-tight text-indigo-700">
              ResumeForge
            </Link>
            <Suspense fallback={<div className="flex-1" />}>
              <MainNav />
            </Suspense>
            <div className="ml-auto flex items-center gap-3 md:ml-0">
              <span className="hidden text-sm text-slate-500 sm:inline">{user?.email}</span>
              <div className="hidden md:block">
                <Button variant="secondary" onClick={() => void logout()}>
                  Sign out
                </Button>
              </div>
              <Suspense fallback={null}>
                <MobileMenu onSignOut={() => void logout()} />
              </Suspense>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">
          <Suspense fallback={<p role="status">Loading…</p>}>{children}</Suspense>
        </main>
      </div>
    </AssistantProvider>
  );
}

/** Reads the pathname for active links: isolated under Suspense so dynamic routes can prerender (Next 16). */
function MainNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="hidden flex-1 flex-wrap gap-1 md:flex">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`rounded-md px-3 py-1.5 text-sm ${active ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Below md the links live behind a menu button (disclosure): Esc closes it and returns focus to the button. */
function MobileMenu({ onSignOut }: { onSignOut: () => void }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Navigating closes the menu.
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('a,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
      >
        <span aria-hidden>{open ? '✕' : '☰'}</span>
        Menu
      </button>
      {open ? (
        <div ref={panel} id="mobile-menu" className="absolute inset-x-0 top-full z-30 border-b border-slate-200 bg-white px-4 py-3 shadow-lg">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-col gap-1">
            {NAV.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-md px-3 py-2 text-sm ${active ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-700 hover:bg-slate-100'}`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Button variant="secondary" className="mt-2" onClick={onSignOut}>
              Sign out
            </Button>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
