'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RegisterForm } from '@/components/auth/register-form';
import { useAuth } from '@/lib/auth/auth-context';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Create your account</h1>
      <p className="mb-6 text-sm text-slate-500">Build one master profile, then tailor it to every job.</p>
      <RegisterForm
        onSubmit={async (email, password) => {
          await register(email, password);
          router.replace('/dashboard');
        }}
      />
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
