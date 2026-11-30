'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAssistant, useAssistantPageJob } from '@/components/assistant/assistant-provider';
import { GenerateForm } from '@/components/jobs/generate-form';
import { KeywordChips } from '@/components/jobs/keyword-chips';
import { ScoreGauge } from '@/components/resume/score';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useDeleteJobDescription, useJobDescription, useReanalyze } from '@/lib/api/resume-hooks';

export default function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: jd, isLoading, error } = useJobDescription(id);
  const reanalyze = useReanalyze(id);
  const remove = useDeleteJobDescription();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { openAssistant } = useAssistant();
  useAssistantPageJob(jd?.analysisStatus === 'done' ? id : null);

  if (isLoading) return <p role="status">Loading…</p>;
  if (error || !jd)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  const requiredMissing = jd.match?.missing.filter((m) => m.importance === 'required') ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/jobs" className="text-sm text-indigo-600 hover:underline">
            ← Jobs
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{jd.title ?? jd.roleTitle ?? 'Untitled role'}</h1>
          <p className="text-sm text-slate-500">
            {[jd.company, jd.analysis?.seniority].filter(Boolean).join(' · ')}
            {jd.url ? (
              <>
                {' · '}
                <a href={jd.url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                  Job post
                </a>
              </>
            ) : null}
          </p>
        </div>
        <Button
          variant="ghost"
          className="text-red-600"
          onClick={async () => {
            setDeleteError(null);
            try {
              await remove.mutateAsync({ id });
              router.push('/jobs');
            } catch (e) {
              if (e instanceof ApiError && e.code === 'JD_IN_USE') {
                if (window.confirm(`${e.message}\n\nDelete the job and its resumes?`)) {
                  await remove.mutateAsync({ id, cascade: true });
                  router.push('/jobs');
                }
                return;
              }
              setDeleteError(errorMessage(e));
            }
          }}
        >
          Delete job
        </Button>
      </div>
      {deleteError ? (
        <p role="alert" className="text-sm text-red-600">
          {deleteError}
        </p>
      ) : null}

      {jd.analysisStatus === 'running' || jd.analysisStatus === 'pending' ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6"
        >
          <span
            className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"
            aria-hidden
          />
          Extracting keywords and requirements…
        </div>
      ) : null}

      {jd.analysisStatus === 'failed' ? (
        <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-6">
          <p className="text-red-800">We could not analyze this job description.</p>
          <Button variant="secondary" loading={reanalyze.isPending} onClick={() => reanalyze.mutate()}>
            Try again
          </Button>
        </div>
      ) : null}

      {jd.warnings.map((w) => (
        <p key={w} className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {w}
        </p>
      ))}

      {jd.match && jd.analysis ? (
        <>
          <section className="grid gap-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-[auto_1fr]">
            <ScoreGauge score={jd.match.score} label="Profile match" />
            <div className="space-y-3">
              <p className="text-sm text-slate-600">{jd.analysis.summary}</p>
              {requiredMissing.length ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-medium">Required keywords not in your profile</p>
                  <p className="mt-1">{requiredMissing.map((m) => m.term).join(', ')}</p>
                  <p className="mt-2 text-xs">
                    These will <strong>not</strong> be added to your resume. If you genuinely have them, add them to
                    your profile and the match updates instantly.
                  </p>
                  <Button
                    variant="secondary"
                    className="mt-3 px-3 py-1.5"
                    onClick={() => openAssistant({ jobDescriptionId: jd.id })}
                  >
                    Close the gaps with the assistant
                  </Button>
                </div>
              ) : null}
            </div>
          </section>

          <section aria-labelledby="keywords" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 id="keywords" className="mb-3 text-lg font-semibold">
              Keywords{' '}
              <span className="text-sm font-normal text-slate-500">
                (✓ in your profile, ○ missing; bold = required)
              </span>
            </h2>
            <KeywordChips
              report={jd.match}
              onMissingClick={(term) =>
                openAssistant({
                  jobDescriptionId: jd.id,
                  draft: `About ${term}: `,
                })
              }
            />
          </section>

          <section aria-labelledby="generate" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 id="generate" tabIndex={-1} className="mb-1 text-lg font-semibold">
              Generate a tailored resume
            </h2>
            <p className="mb-4 text-sm text-slate-500">
              Only facts from your profile are used. Anything the AI cannot back up is reverted to your own words.
            </p>
            <GenerateForm jobDescriptionId={jd.id} disabled={jd.analysisStatus !== 'done'} />
          </section>
        </>
      ) : null}
    </div>
  );
}
