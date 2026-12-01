import type { KeywordHit, KeywordReport } from '@/lib/api/resume-types';

const CATEGORY_LABELS: Record<string, string> = {
  hard_skill: 'Hard skills',
  tool: 'Tools & platforms',
  certification: 'Certifications',
  domain: 'Domain',
  soft_skill: 'Soft skills',
  responsibility: 'Responsibilities',
};

const IMPORTANCE_LABEL: Record<string, string> = {
  required: 'required',
  preferred: 'preferred',
  mentioned: 'mentioned',
};

/** Matched vs missing keywords, grouped by category; importance shown as text, not only color. */
export function KeywordChips({
  report,
  onMissingClick,
}: {
  report: KeywordReport;
  /** When set, missing keywords are buttons that open the profile assistant about them. */
  onMissingClick?: (term: string) => void;
}) {
  const all: Array<KeywordHit & { matched: boolean }> = [
    ...report.matched.map((k) => ({ ...k, matched: true })),
    ...report.missing.map((k) => ({ ...k, matched: false })),
  ];
  const groups = Object.keys(CATEGORY_LABELS)
    .map((category) => ({
      category,
      items: all.filter((k) => k.category === category),
    }))
    .filter((g) => g.items.length);

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.category}>
          <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">{CATEGORY_LABELS[g.category]}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {g.items.map((k) => (
              <li key={k.term}>
                {onMissingClick && !k.matched ? (
                  <button
                    type="button"
                    onClick={() => onMissingClick(k.term)}
                    className={`${chipClass(k)} hover:border-indigo-300 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300`}
                    title={`Not in your profile · ${IMPORTANCE_LABEL[k.importance]} · ask the assistant`}
                  >
                    <ChipText k={k} />
                    <span className="sr-only">, ask the assistant</span>
                  </button>
                ) : (
                  <span
                    className={chipClass(k)}
                    title={`${k.matched ? 'In your profile' : 'Not in your profile'} · ${IMPORTANCE_LABEL[k.importance]}`}
                  >
                    <ChipText k={k} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

type Chip = KeywordHit & { matched: boolean };

function chipClass(k: Chip): string {
  return `inline-block rounded-full border px-2.5 py-0.5 text-xs ${
    k.matched ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500'
  } ${k.importance === 'required' ? 'font-semibold' : ''}`;
}

function ChipText({ k }: { k: Chip }) {
  return (
    <>
      <span aria-hidden>{k.matched ? '✓ ' : '○ '}</span>
      {k.term}
      <span className="sr-only">
        {' '}
        ({k.matched ? 'matched' : 'missing'}, {IMPORTANCE_LABEL[k.importance]})
      </span>
    </>
  );
}
