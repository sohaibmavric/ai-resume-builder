'use client';

import { useAssistant } from './assistant-provider';

export const ASSISTANT_PANEL_ID = 'profile-assistant-panel';
export const ASSISTANT_FAB_ID = 'profile-assistant-fab';

/** Floating action button on every signed-in page (FR-001). Stays mounted while hidden so focus can return to it. */
export function AssistantFab() {
  const { open, openAssistant } = useAssistant();
  return (
    <button
      id={ASSISTANT_FAB_ID}
      type="button"
      onClick={() => openAssistant()}
      aria-haspopup="dialog"
      aria-controls={ASSISTANT_PANEL_ID}
      aria-expanded={open}
      className={`fixed bottom-6 right-6 z-40 ${open ? 'hidden' : 'inline-flex'} items-center gap-2 rounded-full bg-indigo-600 px-5 py-3 text-sm font-medium text-white shadow-lg transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8 10h8M8 14h5m-9 6 2.5-3H19a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 1 1.73V20Z"
        />
      </svg>
      Profile assistant
    </button>
  );
}
