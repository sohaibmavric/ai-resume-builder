'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Proposal } from '@/lib/api/assistant-hooks';

const ERRORS: Record<string, string> = {
  ALREADY_EXISTS: 'Already in your profile, so nothing changed.',
  STALE: 'Your profile changed since this was proposed (the role or skill no longer exists). Nothing changed.',
  INVALID: 'This change is no longer valid. Nothing changed.',
};

const STATUS: Record<Proposal['status'], { label: string; className: string }> = {
  pending: {
    label: 'Waiting for you',
    className: 'bg-amber-50 text-amber-800',
  },
  applied: { label: 'Applied', className: 'bg-emerald-50 text-emerald-800' },
  rejected: { label: 'Rejected', className: 'bg-slate-100 text-slate-600' },
  failed: { label: 'Not applied', className: 'bg-red-50 text-red-700' },
};

function describe(p: Proposal): { title: string; body: string } {
  const payload = p.payload as Record<string, string | null>;
  switch (p.type) {
    case 'add_skill':
      return {
        title: 'Add skill',
        body: `${payload.name} (${payload.category})`,
      };
    case 'remove_skill':
      return {
        title: 'Remove skill',
        body: `${payload.name} (your experience text stays as it is)`,
      };
    case 'add_bullet':
      return {
        title: `Add bullet to ${payload.roleLabel}`,
        body: payload.text ?? '',
      };
    case 'add_certification':
      return {
        title: 'Add certification',
        body: [payload.name, payload.issuer, payload.issueDate].filter(Boolean).join(' · '),
      };
  }
}

const IMPORTANCE_LABEL = { required: 'Required', preferred: 'Preferred', mentioned: 'Mentioned' } as const;

interface ProposalCardProps {
  proposal: Proposal;
  /** Importance of the job keyword behind a gap card. */
  importance?: keyof typeof IMPORTANCE_LABEL;
  busy: boolean;
  onDecide(decision: 'approve' | 'reject', text?: string): void;
}

/** One proposed profile change: exactly what changes and where; nothing happens until the user approves. */
export function ProposalCard({ proposal, importance, busy, onDecide }: ProposalCardProps) {
  const { title, body } = describe(proposal);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(body);
  const status = STATUS[proposal.status];
  const headingId = `proposal-${proposal.id}`;

  return (
    <article aria-labelledby={headingId} className="rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 id={headingId} className="font-medium text-slate-900">
          {title}
        </h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${status.className}`}>{status.label}</span>
      </div>
      {editing ? (
        <label className="mt-2 block">
          <span className="sr-only">Bullet text</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            rows={4}
            className="w-full rounded-md border border-slate-300 p-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </label>
      ) : (
        <p className="mt-1 whitespace-pre-wrap text-slate-700">{body}</p>
      )}
      {proposal.origin === 'gap' && proposal.status === 'pending' ? (
        <p className="mt-1 text-xs text-slate-600">
          {importance ? <span className="mr-1 font-medium">{IMPORTANCE_LABEL[importance]} by this job.</span> : null}
          Approve only if you&apos;ve genuinely used it.
        </p>
      ) : null}
      {proposal.status === 'failed' && proposal.errorCode ? (
        <p className="mt-2 text-xs text-red-700">{ERRORS[proposal.errorCode] ?? 'Could not apply this change.'}</p>
      ) : null}
      {proposal.status === 'pending' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            className="px-3 py-1.5"
            loading={busy}
            disabled={editing && !text.trim()}
            onClick={() => onDecide('approve', editing && text.trim() !== body ? text.trim() : undefined)}
          >
            {editing ? 'Save & approve' : 'Approve'}
          </Button>
          {proposal.type === 'add_bullet' && !editing ? (
            <Button variant="secondary" className="px-3 py-1.5" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </Button>
          ) : null}
          <Button variant="ghost" className="px-3 py-1.5" disabled={busy} onClick={() => onDecide('reject')}>
            Reject
          </Button>
        </div>
      ) : null}
    </article>
  );
}
