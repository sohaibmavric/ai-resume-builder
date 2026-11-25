'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { LoginForm } from '@/components/auth/login-form';
import { useAuth } from '@/lib/auth/auth-context';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  return (
    <>
      <Suspense fallback={null}>
        <DeletedNotice />
      </Suspense>
      <h1 className="mb-1 text-lg font-semibold">Sign in</h1>
      <p className="mb-6 text-sm text-slate-500">Welcome back. Pick up where you left off.</p>
      <LoginForm
        onSubmit={async (email, password) => {
          await login(email, password);
          router.replace('/dashboard');
        }}
      />
      <p className="mt-6 text-center text-sm text-slate-500">
        New here?{' '}
        <Link href="/register" className="font-medium text-indigo-600 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

function DeletedNotice() {
  const params = useSearchParams();
  if (params.get('deleted') !== '1') return null;
  return (
    <p role="status" className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
      Your account and all its data were permanently deleted.
    </p>
  );
}
