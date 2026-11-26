'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useResumes } from '@/lib/api/resume-hooks';
import { APPLICATION_STATUSES, type ApplicationStatus } from '@/lib/api/resume-types';

export default function ResumesPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ApplicationStatus | ''>('');
  const { data: resumes, isLoading } = useResumes({ q, status });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Resumes</h1>
        <p className="mt-1 text-sm text-slate-500">
          Every tailored version, linked to its job. <Link href="/jobs" className="text-indigo-600 hover:underline">Add a job</Link> to create a new one.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="flex-1 text-sm">
          <span className="sr-only">Search resumes</span>
          <input
            type="search"
            placeholder="Search by name, company or role"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="sr-only">Filter by status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as ApplicationStatus | '')} className="rounded-md border border-slate-300 px-3 py-2">
            <option value="">All statuses</option>
            {APPLICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0]!.toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {isLoading ? <p role="status">Loading…</p> : null}
      {resumes && !resumes.length ? <p className="text-sm text-slate-500">No resumes yet.</p> : null}
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
        {resumes?.map((r) => (
          <li key={r.id}>
            <Link href={`/resumes/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50">
              <span>
                <span className="font-medium">{r.name}</span>
                <span className="block text-xs text-slate-500">
                  {r.templateId ?? '—'} · updated {new Date(r.updatedAt).toLocaleDateString()}
                </span>
              </span>
              <span className="flex items-center gap-3 text-sm">
                {r.scoreAfter !== null ? <span className="font-medium text-emerald-700">{r.scoreAfter}% match</span> : null}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize">{r.applicationStatus}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
