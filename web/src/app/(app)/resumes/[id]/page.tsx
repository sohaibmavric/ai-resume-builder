'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { KeywordChips } from '@/components/jobs/keyword-chips';
import { DesignPanel } from '@/components/resume/design-panel';
import { HistoryPanel } from '@/components/resume/history-panel';
import { ReviewPanel } from '@/components/resume/review-panel';
import { ScoreGauge } from '@/components/resume/score';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useDeleteResume, useDuplicateResume, useResume, useUpdateResume } from '@/lib/api/resume-hooks';
import { APPLICATION_STATUSES, type ApplicationStatus } from '@/lib/api/resume-types';
import { useAuth } from '@/lib/auth/auth-context';

const SEVERITY: Record<string, string> = {
  high: 'border-red-200 bg-red-50 text-red-900',
  medium: 'border-amber-200 bg-amber-50 text-amber-900',
  low: 'border-slate-200 bg-slate-50 text-slate-700',
};

/** Loads the exported PDF (exactly what gets downloaded) for the inline preview. */
function usePdf(resumeId: string, revisionId: string | undefined) {
  const { api } = useAuth();
  const [state, setState] = useState<{ url: string; filename: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!revisionId) return;
    let url: string | null = null;
    let cancelled = false;
    api
      .blob(`/resumes/${resumeId}/pdf?revisionId=${revisionId}`)
      .then(({ blob, filename }) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ url, filename: filename ?? 'Resume.pdf' });
      })
      .catch((e: unknown) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, resumeId, revisionId]);
  return { pdf: state, error };
}

export default function ResumeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: resume, isLoading, error } = useResume(id);
  const update = useUpdateResume(id);
  const remove = useDeleteResume();
  const duplicate = useDuplicateResume();
  const [renaming, setRenaming] = useState<string | null>(null);
  const revision = resume?.revision ?? null;
  const { pdf, error: pdfError } = usePdf(id, revision?.id);
  const [tab, setTab] = useState<'review' | 'design' | 'history' | 'preview'>('review');

  if (isLoading) return <p role="status">Loading…</p>;
  if (error || !resume || !revision)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  const reverted = revision.guardrailReport.violations.filter((v) => v.action !== 'removed' || v.rule !== 'UNKNOWN_ENTRY_ID');
  const failedChecks = revision.atsReport.checks.filter((c) => !c.passed);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/resumes" className="text-sm text-indigo-600 hover:underline">
            ← Resumes
          </Link>
          {renaming === null ? (
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight">
              {resume.name}
              <Button variant="ghost" className="px-2 py-1 text-xs font-normal" onClick={() => setRenaming(resume.name)}>
                Rename
              </Button>
            </h1>
          ) : (
            <form
              className="mt-2 flex items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (renaming.trim()) await update.mutateAsync({ name: renaming.trim() });
                setRenaming(null);
              }}
            >
              <label htmlFor="rename" className="sr-only">
                Resume name
              </label>
              <input
                id="rename"
                autoFocus
                value={renaming}
                maxLength={160}
                onChange={(e) => setRenaming(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-lg"
              />
              <Button type="submit" loading={update.isPending}>
                Save
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
            </form>
          )}
          <p className="text-sm text-slate-500">
            For{' '}
            <Link href={`/jobs/${resume.jobDescription.id}`} className="text-indigo-600 hover:underline">
              {[resume.jobDescription.title, resume.jobDescription.company].filter(Boolean).join(' at ') || 'this job'}
            </Link>{' '}
            · revision {revision.revisionNumber} · {revision.pageCount ?? '?'} page{revision.pageCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm">
            <span className="sr-only">Application status</span>
            <select
              value={resume.applicationStatus}
              onChange={(e) => update.mutate({ applicationStatus: e.target.value as ApplicationStatus })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm capitalize"
            >
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          {pdf ? (
            <a
              href={pdf.url}
              download={pdf.filename}
              className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Download PDF
            </a>
          ) : null}
          <Button
            variant="secondary"
            loading={duplicate.isPending}
            onClick={async () => {
              const copy = await duplicate.mutateAsync(id);
              router.push(`/resumes/${copy.id}`);
            }}
          >
            Duplicate
          </Button>
          <Button
            variant="ghost"
            className="text-red-600"
            onClick={async () => {
              if (window.confirm(`Delete "${resume.name}" and all its revisions?`)) {
                await remove.mutateAsync(id);
                router.push('/resumes');
              }
            }}
          >
            Delete
          </Button>
        </div>
      </div>

      <section className="grid gap-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3">
        <ScoreGauge score={revision.scoreBefore} label="Profile before tailoring" />
        <ScoreGauge score={revision.scoreAfter} label="Tailored resume" />
        <ScoreGauge score={revision.atsReport.overall} label="ATS readiness" />
      </section>

      {reverted.length ? (
        <section role="note" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
          <p className="font-medium">Facts protected: {reverted.length} AI suggestion{reverted.length > 1 ? 's were' : ' was'} not used</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {reverted.slice(0, 6).map((v, i) => (
              <li key={i}>{v.detail}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs">Your original wording was kept wherever the AI could not back a claim with your profile.</p>
        </section>
      ) : null}

      {revision.content.omitted.length ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">Left out to fit {resume.targetPages} page{resume.targetPages > 1 ? 's' : ''}</p>
          <ul className="mt-2 list-disc pl-5">
            {revision.content.omitted.map((o) => (
              <li key={o.path + o.label}>{o.label}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div role="tablist" aria-label="Resume view" className="flex border-b border-slate-200">
            {(['review', 'design', 'history', 'preview'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                id={`tab-${t}`}
                aria-selected={tab === t}
                aria-controls={`panel-${t}`}
                onClick={() => setTab(t)}
                className={`px-4 py-2.5 text-sm font-medium ${tab === t ? 'border-b-2 border-indigo-600 text-indigo-700' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {{ review: 'Review changes', design: 'Design', history: 'History', preview: 'PDF preview' }[t]}
              </button>
            ))}
          </div>
          <div id="panel-review" role="tabpanel" aria-labelledby="tab-review" hidden={tab !== 'review'}>
            <ReviewPanel resume={resume} />
          </div>
          <div id="panel-design" role="tabpanel" aria-labelledby="tab-design" hidden={tab !== 'design'}>
            {tab === 'design' ? <DesignPanel resume={resume} /> : null}
          </div>
          <div id="panel-history" role="tabpanel" aria-labelledby="tab-history" hidden={tab !== 'history'}>
            {tab === 'history' ? <HistoryPanel resume={resume} /> : null}
          </div>
          <div id="panel-preview" role="tabpanel" aria-labelledby="tab-preview" hidden={tab !== 'preview'} className="bg-slate-100">
            {pdf ? (
              <iframe title="Resume PDF preview" src={pdf.url} className="h-[1000px] w-full" />
            ) : pdfError ? (
              <p role="alert" className="p-6 text-red-600">
                {pdfError}
              </p>
            ) : (
              <p role="status" className="p-6 text-slate-500">
                Rendering PDF…
              </p>
            )}
          </div>
        </section>

        <aside className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">ATS checks</h2>
            <ul className="space-y-1.5 text-sm">
              {revision.atsReport.checks.map((c) => (
                <li key={c.id} className={c.passed ? 'text-slate-700' : 'font-medium text-red-700'}>
                  <span aria-hidden>{c.passed ? '✓' : '✕'} </span>
                  <span className="sr-only">{c.passed ? 'Passed: ' : 'Failed: '}</span>
                  {c.message}
                </li>
              ))}
            </ul>
            {failedChecks.length === 0 ? <p className="mt-3 text-xs text-emerald-700">All format checks passed.</p> : null}
          </section>

          {revision.atsReport.recommendations.length ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold">Recommendations</h2>
              <ul className="space-y-2">
                {revision.atsReport.recommendations.map((r, i) => (
                  <li key={i} className={`rounded-md border p-2.5 text-sm ${SEVERITY[r.severity]}`}>
                    <span className="mr-1 text-xs font-semibold uppercase">{r.severity}</span>
                    {r.message}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Keywords in this resume</h2>
            <KeywordChips report={revision.keywordReport} />
          </section>
        </aside>
      </div>
    </div>
  );
}
