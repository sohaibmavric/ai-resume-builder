/**
 * Per-template CSS. Every template shares one semantic, single-column markup (template-renderer.ts), so
 * ATS reading order is identical across templates (Constitution II). No tables, columns, text-in-images,
 * header/footer regions or CSS-generated text.
 * No letter-spacing either: extractors then split words ("S U M M A R Y") and ATS headings stop matching
 * (caught by test/ats/round-trip.ats-spec.ts).
 */

const BASE = `
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:var(--font),Arial,sans-serif;font-size:var(--fs);line-height:var(--lh);color:#111827;background:#fff}
.resume{max-width:100%}
a{color:inherit;text-decoration:none}
.r-name{font-size:calc(var(--fs) * 2);line-height:1.15;font-weight:700}
.r-headline{font-size:calc(var(--fs) * 1.1);margin-top:2pt}
.r-contact{margin-top:4pt;font-size:calc(var(--fs) * 0.95)}
.r-section{margin-top:calc(var(--fs) * 1.1);break-inside:auto}
.r-section h2{font-size:calc(var(--fs) * 1.15);font-weight:700;margin-bottom:4pt;break-after:avoid}
.r-entry{margin-top:5pt;break-inside:avoid-page}
.r-entry:first-of-type{margin-top:0}
.r-entry-head{display:flex;justify-content:space-between;gap:8pt}
.r-entry-head .r-dates{white-space:nowrap}
.r-entry-sub{font-style:italic}
.r-bullets{margin:2pt 0 0 14pt}
.r-bullets li{margin-top:1.5pt;padding-left:2pt}
.r-summary{text-align:left}
.r-skill-group{margin-top:1.5pt}
.r-skill-label{font-weight:700}
.r-lines{margin-top:1pt}
`;

const TEMPLATES: Record<string, string> = {
  classic: `
.r-header{text-align:center}
.r-name{color:var(--accent)}
.r-section h2{text-transform:uppercase;border-bottom:1pt solid var(--accent);padding-bottom:1.5pt;color:var(--accent)}
`,
  modern: `
.r-name{color:var(--accent);font-size:calc(var(--fs) * 2.2)}
.r-headline{color:#374151}
.r-section h2{color:var(--accent);border-bottom:2pt solid var(--accent-muted);padding-bottom:2pt}
.r-role strong{color:#111827}
`,
  compact: `
:root{--gap:3pt}
.r-name{font-size:calc(var(--fs) * 1.8)}
.r-contact{margin-top:2pt}
.r-section{margin-top:calc(var(--fs) * 0.8)}
.r-section h2{text-transform:uppercase;font-size:calc(var(--fs) * 1.05);color:var(--accent);border-bottom:.75pt solid #9ca3af;margin-bottom:3pt}
.r-entry{margin-top:3pt}
.r-bullets{margin-top:1pt}
.r-bullets li{margin-top:0}
`,
  executive: `
.r-name{font-size:calc(var(--fs) * 2.4);color:#111827}
.r-headline{color:var(--accent);font-weight:700}
.r-header{border-bottom:2.5pt solid var(--accent);padding-bottom:6pt}
.r-section h2{font-variant:small-caps;font-size:calc(var(--fs) * 1.3);color:var(--accent)}
`,
  minimal: `
.r-name{font-weight:700;color:#111827}
.r-headline,.r-contact{color:#374151}
.r-section h2{text-transform:uppercase;font-size:calc(var(--fs) * 0.95);color:#4b5563}
.r-section{margin-top:calc(var(--fs) * 1.5)}
`,
};

export function templateCss(templateId: string): string {
  return BASE + (TEMPLATES[templateId] ?? TEMPLATES.classic);
}
