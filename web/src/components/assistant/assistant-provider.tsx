'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ASSISTANT_FAB_ID, AssistantFab } from './assistant-fab';
import { AssistantPanel } from './assistant-panel';

interface AssistantState {
  open: boolean;
  /** Conversation shown in the panel: a job id, or null for the general conversation. */
  jobDescriptionId: string | null;
  /** Prefilled, editable message (e.g. from a missing keyword chip). */
  draft: string;
}

interface AssistantContextValue extends AssistantState {
  openAssistant(options?: { jobDescriptionId?: string | null; draft?: string }): void;
  closeAssistant(): void;
  /** The job page the user is on; the FAB opens that job's conversation. */
  setPageJob(jobDescriptionId: string | null): void;
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AssistantState>({
    open: false,
    jobDescriptionId: null,
    draft: '',
  });
  const [pageJob, setPageJob] = useState<string | null>(null);

  /** The element that opened the panel, so closing returns focus to it (WCAG 2.4.3). */
  const openerRef = useRef<HTMLElement | null>(null);

  const openAssistant = useCallback<AssistantContextValue['openAssistant']>(
    (options = {}) => {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setState({
        open: true,
        jobDescriptionId: options.jobDescriptionId === undefined ? pageJob : options.jobDescriptionId,
        draft: options.draft ?? '',
      });
    },
    [pageJob],
  );
  const closeAssistant = useCallback(() => {
    setState((s) => ({ ...s, open: false }));
    const opener = openerRef.current;
    requestAnimationFrame(() => {
      const target =
        opener && opener.isConnected && opener.id !== ASSISTANT_FAB_ID ? opener : document.getElementById(ASSISTANT_FAB_ID);
      target?.focus();
    });
  }, []);

  const value = useMemo(
    () => ({
      ...state,
      openAssistant,
      closeAssistant,
      setPageJob,
    }),
    [state, openAssistant, closeAssistant],
  );

  return (
    <AssistantContext.Provider value={value}>
      {children}
      <AssistantFab />
      {state.open ? <AssistantPanel key={state.jobDescriptionId ?? 'general'} /> : null}
    </AssistantContext.Provider>
  );
}

export function useAssistant(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error('useAssistant must be used inside AssistantProvider');
  return ctx;
}

/** Called by a job page so the floating button opens that job's conversation while the page is shown. */
export function useAssistantPageJob(jobDescriptionId: string | null) {
  const { setPageJob } = useAssistant();
  useEffect(() => {
    setPageJob(jobDescriptionId);
    return () => setPageJob(null);
  }, [jobDescriptionId, setPageJob]);
}
