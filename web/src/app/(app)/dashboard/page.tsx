'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth/auth-context';

const STEPS = [
  { href: '/profile', title: '1. Build your master profile', body: 'Upload your current resume or fill in your experience once.' },
  { href: '/jobs', title: '2. Add a job description', body: 'Paste a job post to see your keyword match and gaps.' },
  { href: '/resumes', title: '3. Generate a tailored resume', body: 'Get an ATS-friendly PDF aligned to the job, using only your real experience.' },
];

export default function DashboardPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">Signed in as {user?.email}</p>
      </div>
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map((step) => (
          <li key={step.href}>
            <Link
              href={step.href}
              className="block h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
            >
              <h2 className="font-medium">{step.title}</h2>
              <p className="mt-2 text-sm text-slate-500">{step.body}</p>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
