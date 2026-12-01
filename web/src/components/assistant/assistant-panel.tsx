'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  useClearConversation,
  useConversation,
  useDecideProposal,
  useSendMessage,
  type Conversation,
  type Proposal,
} from '@/lib/api/assistant-hooks';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useProfile } from '@/lib/api/profile-hooks';
import { useResumes } from '@/lib/api/resume-hooks';
import { ASSISTANT_PANEL_ID } from './assistant-fab';
import { useAssistant } from './assistant-provider';
import { ProfileChangedNotice, profileChangedSinceResume } from './profile-changed-notice';
import { ProposalCard } from './proposal-card';

function decisionError(error: unknown): string {
  if (error instanceof ApiError && error.code === 'PROPOSAL_DECIDED')
    return 'This change was already decided. The card now shows its current status.';
  return errorMessage(error);
}

function assistantError(error: unknown): string {
  if (error instanceof ApiError && error.code === 'AI_QUOTA_EXCEEDED') return error.message;
  return errorMessage(error);
}

function importanceOf(
  conversation: Conversation,
  p: Proposal,
): NonNullable<Conversation['job']>['missing'][number]['importance'] | undefined {
  if (p.origin !== 'gap' || !('name' in p.payload)) return undefined;
  const name = p.payload.name.trim().toLowerCase();
  return conversation.job?.missing.find((m) => m.term.trim().toLowerCase() === name)?.importance;
}

/** Proposals appear under the assistant reply that followed the user message they came from. */
function groupProposals(conversation: Conversation): Map<string, Proposal[]> {
  const byMessage = new Map<string, Proposal[]>();
  const { messages } = conversation;
  for (const proposal of conversation.proposals) {
    // Gap cards belong to the kickoff message itself, not to the reply after it.
    if (proposal.origin === 'gap') {
      const source = proposal.sourceMessageIds.find((id) => messages.some((m) => m.id === id));
      if (source) {
        byMessage.set(source, [...(byMessage.get(source) ?? []), proposal]);
        continue;
      }
    }
    const sourceIndex = messages.findIndex((m) => proposal.sourceMessageIds.includes(m.id));
    const reply = messages.slice(sourceIndex + 1).find((m) => m.role === 'assistant');
    const anchor = (sourceIndex >= 0 ? (reply ?? messages[sourceIndex]) : messages.at(-1))?.id;
    if (!anchor) continue;
    byMessage.set(anchor, [...(byMessage.get(anchor) ?? []), proposal]);
  }
  return byMessage;
}

/** Side sheet chat (non-modal dialog): messages, proposal cards, composer. Escape closes it. */
export function AssistantPanel() {
  const { jobDescriptionId, closeAssistant, draft } = useAssistant();
  const { data: conversation, isLoading, error: loadError } = useConversation(jobDescriptionId);
  const { data: resumes } = useResumes();
  const { data: profile } = useProfile();
  const send = useSendMessage(jobDescriptionId);
  const decide = useDecideProposal(jobDescriptionId);
  const clear = useClearConversation(jobDescriptionId);
  const [text, setText] = useState(draft);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Focus the composer when the panel opens. Focus return is done by closeAssistant (StrictMode-safe).
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [conversation?.messages.length, conversation?.proposals.length, pendingText]);

  const grouped = useMemo(
    () => (conversation ? groupProposals(conversation) : new Map<string, Proposal[]>()),
    [conversation],
  );

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const message = text.trim();
    if (!message || send.isPending) return;
    setActionError(null);
    setPendingText(message);
    setText('');
    try {
      await send.mutateAsync(message);
    } catch (e) {
      setText(message);
      setActionError(assistantError(e));
    } finally {
      setPendingText(null);
      inputRef.current?.focus();
    }
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) void submit();
  }

  async function onDecide(id: string, decision: 'approve' | 'reject', edited?: string) {
    setActionError(null);
    setDeciding(id);
    try {
      await decide.mutateAsync({ id, decision, text: edited });
    } catch (e) {
      setActionError(decisionError(e));
    } finally {
      setDeciding(null);
    }
  }

  const job = conversation?.job ?? null;
  const profileChanged = !!job && profileChangedSinceResume(profile?.version, resumes, job.id);
  const pendingCount = conversation?.proposals.filter((p) => p.status === 'pending').length ?? 0;

  return (
    <section
      id={ASSISTANT_PANEL_ID}
      role="dialog"
      aria-modal="false"
      aria-labelledby="assistant-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeAssistant();
      }}
      className="fixed inset-0 z-50 flex flex-col bg-slate-50 shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(720px,calc(100vh-3rem))] sm:w-[420px] sm:rounded-xl sm:border sm:border-slate-200"
    >
      <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:rounded-t-xl">
        <div className="min-w-0">
          <h2 id="assistant-title" className="font-semibold text-slate-900">
            Profile assistant
          </h2>
          {job ? (
            <p className="truncate text-xs text-slate-500">
              {[job.title, job.company].filter(Boolean).join(' · ') || 'This job'}
            </p>
          ) : (
            <p className="text-xs text-slate-500">Add or remove skills, bullets and certifications</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs"
            disabled={!conversation || clear.isPending}
            onClick={() => {
              if (window.confirm('Clear this conversation? Applied changes stay in your profile.')) {
                setActionError(null);
                clear.mutate(undefined, {
                  onError: (e) => setActionError(errorMessage(e)),
                });
              }
            }}
          >
            Clear
          </Button>
          <button
            type="button"
            onClick={closeAssistant}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          >
            <span aria-hidden>✕</span>
            <span className="sr-only">Close assistant</span>
          </button>
        </div>
      </header>

      {job ? (
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-indigo-50 px-4 py-2 text-sm">
          <p role="status" aria-live="polite" className="text-indigo-900">
            Match <strong data-testid="assistant-match">{job.matchScore}%</strong>
            <span className="text-indigo-700">
              {' · '}
              {job.missing.length} missing
            </span>
          </p>
          <Link
            href={`/jobs/${job.id}#generate`}
            onClick={closeAssistant}
            className="shrink-0 text-xs font-medium text-indigo-700 underline hover:text-indigo-900"
          >
            Generate tailored resume
          </Link>
        </div>
      ) : null}
      <ProfileChangedNotice show={profileChanged} />

      <div
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {isLoading ? <p role="status">Loading…</p> : null}
        {loadError ? (
          <p role="alert" className="text-sm text-red-600">
            {errorMessage(loadError)}
          </p>
        ) : null}
        {conversation?.messages.map((m) => (
          <div key={m.id} className="space-y-2">
            <div className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <p
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
                  m.role === 'user' ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-800'
                }`}
              >
                <span className="sr-only">{m.role === 'user' ? 'You: ' : 'Assistant: '}</span>
                {m.text}
              </p>
            </div>
            {grouped.get(m.id)?.map((p) => (
              <ProposalCard
                key={p.id}
                proposal={p}
                importance={importanceOf(conversation, p)}
                busy={deciding === p.id}
                onDecide={(decision, edited) => void onDecide(p.id, decision, edited)}
              />
            ))}
          </div>
        ))}
        {pendingText ? (
          <>
            <div className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-indigo-600/80 px-3 py-2 text-sm text-white">
                {pendingText}
              </p>
            </div>
            <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
              <span
                className="h-3 w-3 animate-spin rounded-full border-2 border-slate-400 border-t-transparent"
                aria-hidden
              />
              Assistant is thinking…
            </p>
          </>
        ) : null}
        <div ref={endRef} />
      </div>

      {pendingCount ? (
        <p className="border-t border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          {pendingCount} change{pendingCount === 1 ? '' : 's'} waiting for your approval. Nothing changes until you
          approve.
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {actionError}
        </p>
      ) : null}

      <form
        onSubmit={(e) => void submit(e)}
        className="flex items-end gap-2 border-t border-slate-200 bg-white p-3 sm:rounded-b-xl"
      >
        <label className="flex-1">
          <span className="sr-only">Message the assistant</span>
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onComposerKey}
            rows={2}
            maxLength={4000}
            placeholder={
              job
                ? 'Answer, or say e.g. "add Kafka to my skills"'
                : 'e.g. "remove jQuery" or "I have the CKA certification"'
            }
            className="w-full resize-none rounded-md border border-slate-300 p-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </label>
        <Button type="submit" loading={send.isPending} disabled={!text.trim()}>
          Send
        </Button>
      </form>
    </section>
  );
}
