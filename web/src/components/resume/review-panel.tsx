'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import {
  useBulletAction,
  useJob,
  useRefreshResume,
  useRegenerateSection,
  useSectionLock,
  type BulletAction,
} from '@/lib/api/resume-hooks';
import type { ItemStatus, ResumeDetail } from '@/lib/api/resume-types';

const STATUS: Record<ItemStatus, { label: string; className: string }> = {
  ai: { label: 'AI rewrite', className: 'bg-indigo-50 text-indigo-700' },
  accepted: { label: 'Accepted', className: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Your original', className: 'bg-slate-100 text-slate-600' },
  edited: { label: 'Edited by you', className: 'bg-sky-50 text-sky-700' },
  original: { label: 'Your original', className: 'bg-slate-100 text-slate-600' },
};

interface ItemProps {
  id: string;
  label: string;
  text: string;
  original: string;
  status: ItemStatus;
  locked: boolean;
  unverified?: boolean;
  busy: boolean;
  multiline?: boolean;
  onAction: (action: BulletAction, text?: string) => Promise<void>;
}

/** One reviewable item (bullet or summary): status, original vs rewrite, accept / reject / edit / lock. */
function ReviewItem({ id, label, text, original, status, locked, unverified, busy, multiline, onAction }: ItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const changed = original && original !== text;
  const badge = STATUS[status];

  return (
    <li className={`rounded-lg border p-3 ${locked ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-white'}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded px-2 py-0.5 font-medium ${badge.className}`}>{badge.label}</span>
        {locked ? <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800">Locked</span> : null}
        {unverified ? (
          <span className="rounded bg-red-100 px-2 py-0.5 font-medium text-red-800" title="This edit includes claims your profile does not contain">
            Not in your profile
          </span>
        ) : null}
      </div>

      {editing ? (
        <div className="space-y-2">
          <label htmlFor={`edit-${id}`} className="sr-only">
            Edit {label}
          </label>
          <textarea
            id={`edit-${id}`}
            rows={multiline ? 4 : 2}
            value={draft}
            maxLength={multiline ? 1500 : 500}
            onChange={(e) => setDraft(e.target.value)}
            className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <Button
              loading={busy}
              disabled={!draft.trim()}
              onClick={async () => {
                await onAction('edit', draft);
                setEditing(false);
              }}
            >
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-900">{text}</p>
          {changed ? (
            <p className="mt-1.5 border-l-2 border-slate-200 pl-2 text-xs text-slate-500">
              <span className="font-medium">Original:</span> {original}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-1">
            {status === 'ai' ? (
              <Button variant="secondary" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => void onAction('accept')} aria-label={`Accept ${label}`}>
                Accept
              </Button>
            ) : null}
            {changed && status !== 'rejected' ? (
              <Button variant="secondary" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => void onAction('reject')} aria-label={`Use original for ${label}`}>
                Use original
              </Button>
            ) : null}
            <Button
              variant="ghost"
              className="px-2.5 py-1 text-xs"
              disabled={busy}
              onClick={() => {
                setDraft(text);
                setEditing(true);
              }}
              aria-label={`Edit ${label}`}
            >
              Edit
            </Button>
            <Button
              variant="ghost"
              className="px-2.5 py-1 text-xs"
              disabled={busy}
              onClick={() => void onAction(locked ? 'unlock' : 'lock')}
              aria-label={`${locked ? 'Unlock' : 'Lock'} ${label}`}
            >
              {locked ? 'Unlock' : 'Lock'}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function RegenerateButton({ resumeId, sectionKey, disabled }: { resumeId: string; sectionKey: string; disabled: boolean }) {
  const regenerate = useRegenerateSection(resumeId);
  const refresh = useRefreshResume(resumeId);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useJob(jobId);
  const status = job.data?.status;
  const running = !!jobId && status !== 'succeeded' && status !== 'failed';

  useEffect(() => {
    if (!jobId || (status !== 'succeeded' && status !== 'failed')) return;
    refresh();
    // Defer the state reset: avoid setState synchronously in an effect.
    const failed = status === 'failed' ? `Regeneration failed (${job.data?.errorCode ?? 'error'}).` : null;
    queueMicrotask(() => {
      setJobId(null);
      setError(failed);
    });
  }, [jobId, status, refresh, job.data?.errorCode]);

  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="secondary"
        className="px-2.5 py-1 text-xs"
        disabled={disabled || running}
        loading={regenerate.isPending || running}
        onClick={async () => {
          setError(null);
          try {
            setJobId((await regenerate.mutateAsync(sectionKey)).jobId);
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      >
        {running ? 'Regenerating…' : 'Regenerate'}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Side-by-side review of every AI change, with per-item and per-section controls (US3). */
export function ReviewPanel({ resume }: { resume: ResumeDetail }) {
  const revision = resume.revision!;
  const content = revision.content;
  const action = useBulletAction(resume.id, revision.revisionNumber);
  const sectionLock = useSectionLock(resume.id, revision.revisionNumber);
  const [error, setError] = useState<string | null>(null);
  const [pendingLocks, setPendingLocks] = useState<Record<string, boolean>>({});

  const run = async (bulletId: string, a: BulletAction, text?: string) => {
    setError(null);
    try {
      await action.mutateAsync({ bulletId, action: a, text });
    } catch (e) {
      setError(e instanceof ApiError && e.statusCode === 412 ? 'This resume changed elsewhere; showing the latest version.' : errorMessage(e));
      throw e;
    }
  };
  const busy = action.isPending || sectionLock.isPending;
  const aiCount = content.sections.flatMap((s) => (s.kind === 'experience' ? s.items.flatMap((i) => i.bullets) : [])).filter((b) => b.status === 'ai').length;

  return (
    <div className="space-y-6 p-5">
      <p className="text-sm text-slate-600">
        {aiCount ? `${aiCount} AI rewrite${aiCount > 1 ? 's' : ''} to review.` : 'Everything has been reviewed.'} Changes save instantly as a new
        revision; locked items are never changed by regeneration.
      </p>
      {error ? (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {error}
        </p>
      ) : null}

      {content.summary ? (
        <section aria-labelledby="review-summary" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 id="review-summary" className="font-semibold">
              Summary
            </h3>
            <RegenerateButton resumeId={resume.id} sectionKey="summary" disabled={content.summary.locked || busy} />
          </div>
          <ul>
            <ReviewItem
              id="summary"
              label="summary"
              multiline
              text={content.summary.text}
              original={content.summary.original}
              status={content.summary.status}
              locked={content.summary.locked}
              unverified={content.summary.unverified}
              busy={busy}
              onAction={(a, text) => run('summary', a, text).catch(() => undefined)}
            />
          </ul>
        </section>
      ) : null}

      {content.sections
        .filter((s) => s.kind === 'experience')
        .map((section) =>
          section.kind !== 'experience' ? null : (
            <section key={section.key} aria-labelledby={`review-${section.key}`} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id={`review-${section.key}`} className="font-semibold">
                  {section.title}
                </h3>
                <span className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={pendingLocks[section.key] ?? section.locked}
                      disabled={busy}
                      onChange={(e) => {
                        const locked = e.target.checked;
                        // Set synchronously so the controlled checkbox reflects the click at once.
                        setPendingLocks((p) => ({ ...p, [section.key]: locked }));
                        sectionLock.mutate(
                          { sectionKey: section.key, locked },
                          {
                            onError: (err) => setError(errorMessage(err)),
                            onSettled: () =>
                              setPendingLocks((p) => {
                                const next = { ...p };
                                delete next[section.key];
                                return next;
                              }),
                          },
                        );
                      }}
                    />
                    Lock section
                  </label>
                  <RegenerateButton resumeId={resume.id} sectionKey={section.key} disabled={section.locked || busy} />
                </span>
              </div>
              {section.items
                .filter((i) => !i.condensed && i.bullets.length)
                .map((item) => (
                  <div key={item.entryId} className="space-y-2">
                    <p className="text-sm font-medium text-slate-700">
                      {item.title} · {item.company}
                    </p>
                    <ul className="space-y-2">
                      {item.bullets.map((b, i) => (
                        <ReviewItem
                          key={b.id}
                          id={b.id}
                          label={`bullet ${i + 1} at ${item.company}`}
                          text={b.text}
                          original={b.original}
                          status={b.status}
                          locked={b.locked}
                          unverified={b.unverified}
                          busy={busy}
                          onAction={(a, text) => run(b.id, a, text).catch(() => undefined)}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
            </section>
          ),
        )}
    </div>
  );
}
