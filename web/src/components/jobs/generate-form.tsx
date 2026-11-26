'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DesignPicker } from '@/components/resume/design-picker';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useProfile } from '@/lib/api/profile-hooks';
import { useCatalog, useGenerateResume, useJob } from '@/lib/api/resume-hooks';
import type { DesignSettings } from '@/lib/api/resume-types';

const STAGES: Record<string, string> = {
  analyzing_profile: 'Reading your profile',
  selecting_content: 'Choosing the most relevant experience',
  writing_bullets: 'Rewriting achievements for this job',
  checking_facts: 'Checking every claim against your profile',
  fitting_page: 'Laying out the PDF',
  ats_review: 'Running ATS checks',
  saving: 'Saving',
};

const FAILURES: Record<string, string> = {
  PROFILE_INCOMPLETE: 'Your profile needs a name and at least one role, education entry or project.',
  JD_NOT_READY: 'The job description is not analyzed yet.',
  AI_NOT_CONFIGURED: 'AI is not configured on the server.',
  AI_QUOTA_EXCEEDED: 'You reached today’s AI limit.',
  TIMEOUT: 'Generation took too long. Please try again.',
};

export function GenerateForm({ jobDescriptionId, disabled }: { jobDescriptionId: string; disabled: boolean }) {
  const router = useRouter();
  const { data: catalog } = useCatalog();
  const { data: profile } = useProfile();
  const generate = useGenerateResume();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const [targetPages, setTargetPages] = useState<1 | 2>(1);
  const [summaryVariantId, setSummaryVariantId] = useState('');
  const [design, setDesign] = useState<Pick<DesignSettings, 'templateId' | 'themeId' | 'fontId'> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chosen = design ?? (catalog ? { templateId: catalog.defaults.templateId, themeId: catalog.defaults.themeId, fontId: catalog.defaults.fontId } : null);

  useEffect(() => {
    if (job.data?.status === 'succeeded') {
      const resumeId = job.data.result?.resumeId;
      if (typeof resumeId === 'string') router.push(`/resumes/${resumeId}`);
    }
  }, [job.data, router]);

  const running = !!jobId && job.data?.status !== 'failed';
  const failed = job.data?.status === 'failed' ? (FAILURES[job.data.errorCode ?? ''] ?? 'Generation failed. Please try again.') : null;

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setJobId(null);
        try {
          const res = await generate.mutateAsync({
            jobDescriptionId,
            targetPages,
            summaryVariantId: summaryVariantId || null,
            design: chosen ?? undefined,
          });
          setJobId(res.jobId);
        } catch (err) {
          setError(err instanceof ApiError && FAILURES[err.code] ? FAILURES[err.code]! : errorMessage(err));
        }
      }}
    >
      <div className="flex flex-wrap gap-6">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">Length</legend>
          <div className="flex gap-3 text-sm">
            {([1, 2] as const).map((n) => (
              <label key={n} className="flex items-center gap-1.5">
                <input type="radio" name="pages" checked={targetPages === n} onChange={() => setTargetPages(n)} />
                {n} page{n > 1 ? 's' : ''}
              </label>
            ))}
          </div>
        </fieldset>
        {profile && profile.summaries.length > 1 ? (
          <label className="space-y-1 text-sm font-medium text-slate-700">
            Start from summary
            <select
              className="block rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={summaryVariantId}
              onChange={(e) => setSummaryVariantId(e.target.value)}
            >
              <option value="">Default</option>
              {profile.summaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {catalog && chosen ? <DesignPicker catalog={catalog} value={chosen} onChange={setDesign} /> : null}

      {error || failed ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error ?? failed}
        </p>
      ) : null}

      {running ? (
        <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-lg border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-900">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" aria-hidden />
          {STAGES[job.data?.progress ?? ''] ?? 'Starting…'}
        </div>
      ) : null}

      <Button type="submit" disabled={disabled || running} loading={generate.isPending}>
        Generate tailored resume
      </Button>
    </form>
  );
}
