function tone(score: number) {
  if (score >= 75) return { ring: 'stroke-emerald-500', text: 'text-emerald-700', label: 'Strong match' };
  if (score >= 50) return { ring: 'stroke-amber-500', text: 'text-amber-700', label: 'Partial match' };
  return { ring: 'stroke-red-500', text: 'text-red-700', label: 'Weak match' };
}

/** Circular 0–100 score with an accessible text equivalent. */
export function ScoreGauge({ score, label, size = 96 }: { score: number; label: string; size?: number }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const t = tone(score);
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${label}: ${score} out of 100 (${t.label})`}>
        <circle cx="50" cy="50" r={r} className="fill-none stroke-slate-200" strokeWidth="10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className={`fill-none ${t.ring} transition-all`}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="56" textAnchor="middle" className={`fill-current ${t.text} text-2xl font-semibold`} style={{ fontSize: 24 }}>
          {score}
        </text>
      </svg>
      <figcaption className="text-xs font-medium text-slate-600">{label}</figcaption>
    </figure>
  );
}
