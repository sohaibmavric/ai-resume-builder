import type { KeywordHit, KeywordReport } from '@/lib/api/resume-types';

const CATEGORY_LABELS: Record<string, string> = {
  hard_skill: 'Hard skills',
  tool: 'Tools & platforms',
  certification: 'Certifications',
  domain: 'Domain',
  soft_skill: 'Soft skills',
  responsibility: 'Responsibilities',
};

const IMPORTANCE_LABEL: Record<string, string> = { required: 'required', preferred: 'preferred', mentioned: 'mentioned' };

/** Matched vs missing keywords, grouped by category; importance shown as text, not only color. */
export function KeywordChips({ report }: { report: KeywordReport }) {
  const all: Array<KeywordHit & { matched: boolean }> = [
    ...report.matched.map((k) => ({ ...k, matched: true })),
    ...report.missing.map((k) => ({ ...k, matched: false })),
  ];
  const groups = Object.keys(CATEGORY_LABELS)
    .map((category) => ({ category, items: all.filter((k) => k.category === category) }))
    .filter((g) => g.items.length);

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.category}>
          <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">{CATEGORY_LABELS[g.category]}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {g.items.map((k) => (
              <li
                key={k.term}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  k.matched ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500'
                } ${k.importance === 'required' ? 'font-semibold' : ''}`}
                title={`${k.matched ? 'In your profile' : 'Not in your profile'} · ${IMPORTANCE_LABEL[k.importance]}`}
              >
                <span aria-hidden>{k.matched ? '✓ ' : '○ '}</span>
                {k.term}
                <span className="sr-only">
                  {' '}
                  ({k.matched ? 'matched' : 'missing'}, {IMPORTANCE_LABEL[k.importance]})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
