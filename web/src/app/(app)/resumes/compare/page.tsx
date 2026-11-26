'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { errorMessage } from '@/lib/api/errors';
import { useCompare } from '@/lib/api/resume-hooks';

function Comparison() {
  const params = useSearchParams();
  const a = params.get('a');
  const b = params.get('b');
  const { data: cmp, isLoading, error } = useCompare(a, b);

  if (!a || !b) return <p role="alert">Choose two revisions to compare from a resume’s History tab.</p>;
  if (isLoading) return <p role="status">Comparing…</p>;
  if (error || !cmp)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  const label = (side: typeof cmp.a) => `${side.resumeName} · revision ${side.revisionNumber}`;
  const changedSections = cmp.sections.filter((s) => s.onlyInA.length || s.onlyInB.length);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/resumes/${cmp.b.resumeId}`} className="text-sm text-indigo-600 hover:underline">
          ← Back to resume
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Compare revisions</h1>
      </div>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">A</p>
          <p className="font-medium">{label(cmp.a)}</p>
          <p className="text-sm text-slate-500">
            {cmp.a.scoreAfter}% match · {cmp.a.templateId}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">B</p>
          <p className="font-medium">{label(cmp.b)}</p>
          <p className="text-sm text-slate-500">
            {cmp.b.scoreAfter}% match · {cmp.b.templateId}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Match change</p>
          <p className={`text-2xl font-semibold ${cmp.scoreDelta > 0 ? 'text-emerald-700' : cmp.scoreDelta < 0 ? 'text-red-700' : 'text-slate-700'}`}>
            {cmp.scoreDelta > 0 ? '+' : ''}
            {cmp.scoreDelta}
          </p>
        </div>
      </section>

      {cmp.keywords.onlyInA.length || cmp.keywords.onlyInB.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm text-sm">
          <h2 className="mb-2 font-semibold">Keywords</h2>
          {cmp.keywords.onlyInB.length ? <p className="text-emerald-800">Gained in B: {cmp.keywords.onlyInB.join(', ')}</p> : null}
          {cmp.keywords.onlyInA.length ? <p className="text-red-800">Only in A: {cmp.keywords.onlyInA.join(', ')}</p> : null}
        </section>
      ) : null}

      {cmp.design.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm text-sm">
          <h2 className="mb-2 font-semibold">Design changes</h2>
          <ul className="space-y-1">
            {cmp.design.map((d) => (
              <li key={d.field}>
                <span className="font-medium">{d.field}</span>: {JSON.stringify(d.a)} → {JSON.stringify(d.b)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {cmp.summary.changed ? (
        <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2">
          <h2 className="font-semibold md:col-span-2">Summary</h2>
          <p className="rounded-md bg-red-50 p-3 text-sm text-red-900">
            <span className="sr-only">A: </span>
            {cmp.summary.a ?? '—'}
          </p>
          <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
            <span className="sr-only">B: </span>
            {cmp.summary.b ?? '—'}
          </p>
        </section>
      ) : null}

      {changedSections.length === 0 && !cmp.summary.changed ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">The content is identical.</p>
      ) : null}

      {changedSections.map((s) => (
        <section key={s.key} aria-labelledby={`cmp-${s.key}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 id={`cmp-${s.key}`} className="mb-3 font-semibold">
            {s.title} <span className="text-sm font-normal text-slate-500">({s.unchanged} unchanged)</span>
          </h2>
          <ul className="space-y-1.5 text-sm">
            {s.onlyInA.map((line, i) => (
              <li key={`a${i}`} className="rounded bg-red-50 px-2 py-1 text-red-900">
                <span aria-hidden>− </span>
                <span className="sr-only">Removed: </span>
                {line}
              </li>
            ))}
            {s.onlyInB.map((line, i) => (
              <li key={`b${i}`} className="rounded bg-emerald-50 px-2 py-1 text-emerald-900">
                <span aria-hidden>+ </span>
                <span className="sr-only">Added: </span>
                {line}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Comparison />
    </Suspense>
  );
}
