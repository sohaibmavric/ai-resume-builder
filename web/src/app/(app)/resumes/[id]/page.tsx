'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useAssistantPageJob } from '@/components/assistant/assistant-provider';
import { AtsPanel } from '@/components/resume/ats-panel';
import { DesignPanel } from '@/components/resume/design-panel';
import { HistoryPanel } from '@/components/resume/history-panel';
import { PaperPreview } from '@/components/resume/preview-pane';
import { ReviewPanel } from '@/components/resume/review-panel';
import { SharePanel } from '@/components/resume/share-panel';
import { ScoreGauge } from '@/components/resume/score';
import { TabList, type TabDef } from '@/components/resume/tabs';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { errorMessage } from '@/lib/api/errors';
import { useDeleteResume, useDuplicateResume, useResume, useUpdateResume } from '@/lib/api/resume-hooks';
import { recommendationViews, summarizeRecommendations } from '@/lib/api/resume-recommendations';
import { APPLICATION_STATUSES, type ApplicationStatus, type DesignSettings } from '@/lib/api/resume-types';
import { useAuth } from '@/lib/auth/auth-context';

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

type TabKey = 'review' | 'design' | 'history' | 'ats' | 'share';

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
  const [tab, setTab] = useState<TabKey>('review');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [draftDesign, setDraftDesign] = useState<DesignSettings | null>(null);
  const onDraftChange = useCallback((d: DesignSettings) => setDraftDesign(d), []);
  // The floating assistant opens this resume's job conversation while the page is shown.
  useAssistantPageJob(resume?.jobDescription.id ?? null);

  if (isLoading) return <p role="status">Loading…</p>;
  if (error || !resume || !revision)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  const reverted = revision.guardrailReport.violations.filter((v) => v.action !== 'removed' || v.rule !== 'UNKNOWN_ENTRY_ID');
  const failedChecks = revision.atsReport.checks.filter((c) => !c.passed).length;
  const recs = summarizeRecommendations(recommendationViews(revision));
  const todo = failedChecks + recs.applicable + recs.needsInput;
  const aiCount = revision.content.sections.flatMap((s) => (s.kind === 'experience' ? s.items.flatMap((i) => i.bullets) : [])).filter((b) => b.status === 'ai').length;

  const tabs: TabDef<TabKey>[] = [
    { key: 'review', label: 'Review changes', badge: aiCount ? <Pill tone="indigo">{aiCount}</Pill> : undefined },
    { key: 'design', label: 'Design' },
    { key: 'history', label: 'History' },
    { key: 'ats', label: 'ATS', badge: todo ? <Pill tone={failedChecks ? 'amber' : 'neutral'}>{todo}</Pill> : undefined },
    { key: 'share', label: 'Share' },
  ];
  const jobLabel = [resume.jobDescription.title, resume.jobDescription.company].filter(Boolean).join(' at ') || 'this job';
  const showLive = tab === 'design';

  return (
    <div className="space-y-4 lg:relative lg:left-1/2 lg:w-[min(calc(100vw-4rem),1560px)] lg:-translate-x-1/2">
      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <Link href="/resumes" className="text-sm text-indigo-600 hover:underline">
          ← Resumes
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-72">
            {renaming === null ? (
              <div className="flex flex-wrap items-center gap-x-2">
                <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight">{resume.name}</h1>
                <Button variant="ghost" className="px-2 py-1 text-xs font-normal" onClick={() => setRenaming(resume.name)}>
                  Rename
                </Button>
              </div>
            ) : (
              <form
                className="flex flex-wrap items-center gap-2"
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
                  className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-lg"
                />
                <Button type="submit" loading={update.isPending}>
                  Save
                </Button>
                <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
                  Cancel
                </Button>
              </form>
            )}
            <p className="mt-1 text-sm text-slate-500">
              For{' '}
              <Link href={`/jobs/${resume.jobDescription.id}`} className="text-indigo-600 hover:underline">
                {jobLabel}
              </Link>{' '}
              · revision {revision.revisionNumber} · {revision.pageCount ?? '?'} page{revision.pageCount === 1 ? '' : 's'}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-sm">
                <span className="sr-only">Application status</span>
                <select
                  value={resume.applicationStatus}
                  onChange={(e) => update.mutate({ applicationStatus: e.target.value as ApplicationStatus })}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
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
                  className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                >
                  Download PDF
                </a>
              ) : null}
              <Button
                variant="secondary"
                className="py-1.5"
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
                className="py-1.5 text-red-600"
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
          <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:items-start sm:gap-4 [&_figcaption]:text-center [&_figcaption]:text-[11px] [&_figcaption]:leading-tight [&_svg]:h-14 [&_svg]:w-14 sm:[&_svg]:h-[72px] sm:[&_svg]:w-[72px]">
            <ScoreGauge score={revision.scoreBefore} label="Profile before tailoring" size={72} />
            <ScoreGauge score={revision.scoreAfter} label="Tailored resume" size={72} />
            <ScoreGauge score={revision.atsReport.overall} label="ATS readiness" size={72} />
          </div>
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section aria-label="Resume workspace" className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <TabList tabs={tabs} active={tab} onChange={setTab} label="Resume view" idPrefix="tab" />
          <div id="tabpanel-review" role="tabpanel" aria-labelledby="tab-review" hidden={tab !== 'review'}>
            {reverted.length ? (
              <section role="note" className="m-4 mb-0 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">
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
              <section className="m-4 mb-0 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-medium">Left out to fit {resume.targetPages} page{resume.targetPages > 1 ? 's' : ''}</p>
                <ul className="mt-2 list-disc pl-5">
                  {revision.content.omitted.map((o) => (
                    <li key={o.path + o.label}>{o.label}</li>
                  ))}
                </ul>
              </section>
            ) : null}
            <ReviewPanel resume={resume} />
          </div>
          <div id="tabpanel-design" role="tabpanel" aria-labelledby="tab-design" hidden={tab !== 'design'}>
            {tab === 'design' ? <DesignPanel resume={resume} onDraftChange={onDraftChange} /> : null}
          </div>
          <div id="tabpanel-history" role="tabpanel" aria-labelledby="tab-history" hidden={tab !== 'history'}>
            {tab === 'history' ? <HistoryPanel resume={resume} /> : null}
          </div>
          <div id="tabpanel-ats" role="tabpanel" aria-labelledby="tab-ats" hidden={tab !== 'ats'}>
            {tab === 'ats' ? <AtsPanel resume={resume} /> : null}
          </div>
          <div id="tabpanel-share" role="tabpanel" aria-labelledby="tab-share" hidden={tab !== 'share'}>
            {tab === 'share' ? <SharePanel resumeId={id} /> : null}
          </div>
        </section>

        <aside aria-label="Preview" className="min-w-0 lg:sticky lg:top-4">
          <button
            type="button"
            aria-expanded={previewOpen}
            aria-controls="resume-preview"
            onClick={() => setPreviewOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 lg:hidden"
          >
            {previewOpen ? 'Hide preview' : 'Show preview'}
            <span aria-hidden className={`text-xs text-slate-500 transition-transform ${previewOpen ? 'rotate-90' : ''}`}>
              ▶
            </span>
          </button>
          <div id="resume-preview" className={`${previewOpen ? 'mt-3 block' : 'hidden'} overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm lg:mt-0 lg:block`}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">
              <span>
                <span className="font-medium text-slate-800">Preview · revision {revision.revisionNumber}</span>
                {showLive ? <span className="ml-2">Unsaved design changes shown</span> : null}
              </span>
              {pdf ? (
                <a href={pdf.url} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300">
                  Open PDF
                </a>
              ) : pdfError ? (
                <span role="alert" className="text-red-600">
                  {pdfError}
                </span>
              ) : null}
            </div>
            <div className="h-[70vh] lg:h-[calc(100vh-7rem)]">
              <PaperPreview
                resumeId={id}
                design={showLive ? (draftDesign ?? revision.design) : revision.design}
                revisionId={revision.id}
                title={showLive ? 'Live design preview' : 'Resume preview'}
              />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
