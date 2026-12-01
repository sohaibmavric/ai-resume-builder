'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { oneLine, type ApplyOutcome, type RecommendationView } from '@/lib/api/resume-recommendations';

const SEVERITY_TONE = { high: 'red', medium: 'amber', low: 'neutral' } as const;
const SEVERITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const;

interface Props {
  rec: RecommendationView;
  /** An apply job for this row is running. */
  applying: boolean;
  /** Another job is running: actions are paused so two revisions never race. */
  disabled: boolean;
  /** Result of the last attempt (blocked / unchanged / failed), shown under the row. */
  outcome?: ApplyOutcome | null;
  undoable: boolean;
  onApply: () => void;
  onAssistant: () => void;
  onUndo: () => void;
}

/** One recommendation: severity, one-line summary (expands to the full text) and its single next action. */
export function RecommendationRow({ rec, applying, disabled, outcome, undoable, onApply, onAssistant, onUndo }: Props) {
  const [open, setOpen] = useState(false);
  const summary = oneLine(rec.message);
  const expandable = summary !== rec.message.replace(/\s+/g, ' ').trim() || !!rec.section;

  return (
    <li className={`rounded-lg border px-3 py-2.5 ${rec.applied ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-2">
          <Pill tone={SEVERITY_TONE[rec.severity]} className="mt-0.5">
            <span className="sr-only">Severity: </span>
            {SEVERITY_LABEL[rec.severity]}
          </Pill>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            disabled={!expandable}
            className="min-w-0 flex-1 rounded text-left text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 disabled:cursor-default"
          >
            {open ? rec.message : summary}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {rec.applied ? (
            <>
              <span className="text-sm font-medium text-emerald-700">Applied ✓</span>
              {undoable ? (
                <Button variant="ghost" className="px-2 py-1 text-xs" disabled={disabled} onClick={onUndo} aria-label={`Undo: ${summary}`}>
                  Undo
                </Button>
              ) : null}
            </>
          ) : rec.action === 'apply' && rec.canApply ? (
            <Button variant="secondary" className="px-3 py-1 text-xs" loading={applying} disabled={disabled} onClick={onApply} aria-label={`Apply: ${summary}`}>
              {applying ? 'Applying…' : 'Apply'}
            </Button>
          ) : (
            <Button variant="secondary" className="px-3 py-1 text-xs" disabled={disabled} onClick={onAssistant} aria-label={`Tell the assistant: ${summary}`}>
              Tell the assistant
            </Button>
          )}
        </div>
      </div>

      {open ? (
        <p className="mt-2 pl-1 text-xs text-slate-500">
          {rec.section ? <Pill className="mr-2">{rec.section}</Pill> : null}
          {rec.applied
            ? 'Applied as a new revision. You can review it under Review changes or restore an earlier version in History.'
            : rec.action === 'apply'
              ? 'Applying only rephrases or reorders what is already in your profile. Anything it can’t back with your facts is left unchanged.'
              : 'This needs real details from you. Nothing is written until you confirm it in the assistant.'}
        </p>
      ) : null}

      {outcome && outcome.state !== 'applied' ? (
        <p role={outcome.state === 'failed' ? 'alert' : 'status'} className={`mt-2 text-xs ${outcome.state === 'failed' ? 'text-red-700' : 'text-amber-800'}`}>
          {outcome.message}
        </p>
      ) : null}
    </li>
  );
}
