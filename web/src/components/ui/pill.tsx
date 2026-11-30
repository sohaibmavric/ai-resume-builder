import type { ReactNode } from 'react';

type Tone = 'neutral' | 'red' | 'amber' | 'emerald' | 'indigo' | 'sky';

const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  red: 'bg-red-100 text-red-800',
  amber: 'bg-amber-100 text-amber-900',
  emerald: 'bg-emerald-100 text-emerald-800',
  indigo: 'bg-indigo-100 text-indigo-800',
  sky: 'bg-sky-100 text-sky-800',
};

/** Small single-line label. Never wraps, so it is safe in tight rows and card corners. */
export function Pill({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ${TONES[tone]} ${className ?? ''}`}>
      {children}
    </span>
  );
}
