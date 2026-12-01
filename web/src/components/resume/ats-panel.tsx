'use client';

import { useEffect, useState } from 'react';
import { useAssistant } from '@/components/assistant/assistant-provider';
import { KeywordChips } from '@/components/jobs/keyword-chips';
import { Button } from '@/components/ui/button';
import { Collapsible } from '@/components/ui/collapsible';
import { Pill } from '@/components/ui/pill';
import { errorMessage } from '@/lib/api/errors';
import {
  useApplyRecommendation,
  useApplyRecommendations,
  useJob,
  useRefreshResume,
  useRestoreRevision,
  useRevisions,
} from '@/lib/api/resume-hooks';
import {
  applyOutcome,
  assistantDraft,
  canUndo,
  recommendationViews,
  summarizeRecommendations,
  type ApplyOutcome,
  type RecommendationView,
} from '@/lib/api/resume-recommendations';
import type { ResumeDetail } from '@/lib/api/resume-types';
import { RecommendationRow } from './recommendation-row';

/** Runs one apply job at a time and reports each recommendation's outcome. */
function useApplyRunner(resumeId: string) {
  const applyOne = useApplyRecommendation(resumeId);
  const applyMany = useApplyRecommendations(resumeId);
  const refresh = useRefreshResume(resumeId);
  const [run, setRun] = useState<{ jobId: string; keys: string[] } | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, ApplyOutcome>>({});
  const [error, setError] = useState<string | null>(null);
  const job = useJob(run?.jobId ?? null);
  const status = job.data?.status;

  useEffect(() => {
    if (!run || (status !== 'succeeded' && status !== 'failed') || !job.data) return;
    const outcome = applyOutcome(job.data);
    const appliedIds = (job.data.result?.appliedRecommendationIds as string[] | undefined) ?? run.keys;
    refresh();
    queueMicrotask(() => {
      setOutcomes((o) => ({
        ...o,
        ...Object.fromEntries(run.keys.map((k) => [k, outcome.state === 'applied' && !appliedIds.includes(k) ? { state: 'unchanged' as const, message: 'Nothing to change for this one.' } : outcome])),
      }));
      setRun(null);
    });
  }, [run, status, job.data, refresh]);

  const start = async (keys: string[], request: () => Promise<{ jobId: string }>) => {
    setError(null);
    setOutcomes((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))));
    try {
      setRun({ jobId: (await request()).jobId, keys });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return {
    outcomes,
    error,
    running: !!run || applyOne.isPending || applyMany.isPending,
    runningKeys: run?.keys ?? [],
    applyOne: (rec: RecommendationView) =>
      start([rec.key], () => applyOne.mutateAsync({ sectionKey: rec.section!, recommendationId: rec.id! })),
    applyAll: (recs: RecommendationView[]) => start(recs.map((r) => r.key), () => applyMany.mutateAsync(recs.map((r) => r.id!))),
  };
}

/** ATS tab: score summary, collapsible format checks, actionable recommendations and keywords. */
export function AtsPanel({ resume }: { resume: ResumeDetail }) {
  const revision = resume.revision!;
  const { openAssistant } = useAssistant();
  const runner = useApplyRunner(resume.id);
  const restore = useRestoreRevision(resume.id, revision.revisionNumber);
  const { data: revisions } = useRevisions(resume.id, revision.id);
  const [undoError, setUndoError] = useState<string | null>(null);

  const views = recommendationViews(revision);
  const summary = summarizeRecommendations(views);
  const passed = revision.atsReport.checks.filter((c) => c.passed).length;
  const failed = revision.atsReport.checks.length - passed;
  const applicable = views.filter((v) => !v.applied && v.canApply);

  const tellAssistant = (v: RecommendationView) => openAssistant({ jobDescriptionId: resume.jobDescription.id, draft: assistantDraft(v) });
  const undo = async () => {
    setUndoError(null);
    const previous = revisions?.find((r) => r.revisionNumber === revision.revisionNumber - 1);
    if (!previous) return setUndoError('The previous revision is not available.');
    try {
      await restore.mutateAsync(previous.id);
    } catch (e) {
      setUndoError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2" aria-label="ATS summary" role="group">
        <Pill tone={failed ? 'amber' : 'emerald'}>
          {passed} of {revision.atsReport.checks.length} checks passed
        </Pill>
        {summary.applicable ? <Pill tone="indigo">{summary.applicable} can be applied</Pill> : null}
        {summary.needsInput ? <Pill>{summary.needsInput} need your input</Pill> : null}
        {summary.applied ? <Pill tone="emerald">{summary.applied} applied</Pill> : null}
      </div>

      <Collapsible
        title="Format checks"
        defaultOpen={failed > 0}
        summary={failed ? <Pill tone="amber">{failed} to fix</Pill> : <Pill tone="emerald">All passed</Pill>}
      >
        <ul className="space-y-1.5 text-sm">
          {[...revision.atsReport.checks].sort((a, b) => Number(a.passed) - Number(b.passed)).map((c) => (
            <li key={c.id} className={`flex gap-2 ${c.passed ? 'text-slate-700' : 'font-medium text-red-700'}`}>
              <span aria-hidden className="w-4 shrink-0">
                {c.passed ? '✓' : '✕'}
              </span>
              <span className="sr-only">{c.passed ? 'Passed: ' : 'Failed: '}</span>
              <span className="min-w-0 break-words">{c.message}</span>
            </li>
          ))}
        </ul>
      </Collapsible>

      <Collapsible
        title="Recommendations"
        defaultOpen
        summary={
          views.length ? (
            <>
              {summary.high ? <Pill tone="red">{summary.high} high</Pill> : null}
              <Pill>{summary.total} total</Pill>
            </>
          ) : null
        }
      >
        {views.length === 0 ? (
          <p className="text-sm text-slate-600">No recommendations for this resume.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              <strong className="font-medium text-slate-700">Apply</strong> only rephrases what your profile already says.{' '}
              <strong className="font-medium text-slate-700">Tell the assistant</strong> is for anything that needs a real fact from you.
            </p>
            {applicable.length >= 2 ? (
              <Button variant="secondary" className="px-3 py-1.5 text-xs" loading={runner.running} onClick={() => void runner.applyAll(applicable)}>
                Apply all rewrites ({applicable.length}) as one revision
              </Button>
            ) : null}
            {runner.error || undoError ? (
              <p role="alert" className="text-sm text-red-600">
                {runner.error ?? undoError}
              </p>
            ) : null}
            <ul className="space-y-2">
              {views.map((v) => (
                <RecommendationRow
                  key={v.key}
                  rec={v}
                  applying={runner.runningKeys.includes(v.key)}
                  disabled={runner.running || restore.isPending}
                  outcome={runner.outcomes[v.key]}
                  undoable={canUndo(revision, v)}
                  onApply={() => void runner.applyOne(v)}
                  onAssistant={() => tellAssistant(v)}
                  onUndo={() => void undo()}
                />
              ))}
            </ul>
          </div>
        )}
      </Collapsible>

      <Collapsible title="Keywords in this resume" summary={<Pill>{revision.keywordReport.matched.length} matched</Pill>}>
        <KeywordChips report={revision.keywordReport} />
      </Collapsible>
    </div>
  );
}
