'use client';

import { useId, useState, type ReactNode } from 'react';

interface Props {
  title: ReactNode;
  /** Right-aligned summary shown in the header (counts, pills). */
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** Disclosure with a real button header (aria-expanded / aria-controls) and visible focus. */
export function Collapsible({ title, summary, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        >
          <span aria-hidden className={`text-xs text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}>
            ▶
          </span>
          <span className="flex-1 text-sm font-semibold text-slate-900">{title}</span>
          {summary ? <span className="flex flex-wrap items-center justify-end gap-1.5">{summary}</span> : null}
        </button>
      </h3>
      <div id={id} hidden={!open} className="border-t border-slate-100 px-4 py-3">
        {children}
      </div>
    </section>
  );
}
