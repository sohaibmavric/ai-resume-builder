'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useCatalog, useSaveDesign } from '@/lib/api/resume-hooks';
import type { DesignSettings, ResumeDetail } from '@/lib/api/resume-types';
import { FontSelect, TemplateGrid, ThemeSwatches } from './design-picker';

const SECTION_LABELS: Record<string, string> = {
  summary: 'Summary',
  experience: 'Experience',
  skills: 'Skills',
  projects: 'Projects',
  education: 'Education',
  certifications: 'Certifications',
  awards: 'Awards',
  publications: 'Publications',
  volunteer: 'Volunteer Experience',
};

function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex justify-between text-sm font-medium text-slate-700">
        <span>{label}</span>
        <span className="font-normal text-slate-500">
          {value}
          {unit}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${value}${unit}`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
      />
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Design controls (US4, FR-050–052). The live preview is shown by the page's sticky preview pane: this panel reports
 * its unsaved design through onDraftChange.
 */
export function DesignPanel({ resume, onDraftChange }: { resume: ResumeDetail; onDraftChange: (design: DesignSettings) => void }) {
  const revision = resume.revision!;
  const { data: catalog } = useCatalog();
  const [design, setDesign] = useState<DesignSettings>(revision.design);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useSaveDesign(resume.id, revision.revisionNumber);

  useEffect(() => {
    onDraftChange(design);
  }, [design, onDraftChange]);

  // Sections present in this resume, in the current design order.
  const sectionKeys = useMemo(() => {
    const present = [...(revision.content.summary ? ['summary'] : []), ...revision.content.sections.map((s) => s.key)];
    const ordered = design.sectionOrder.filter((k) => present.includes(k));
    return [...ordered, ...present.filter((k) => !ordered.includes(k))];
  }, [design.sectionOrder, revision.content]);
  const titleOf = (key: string) =>
    SECTION_LABELS[key] ?? revision.content.sections.find((s) => s.key === key)?.title ?? key.replace(/^custom:/, '');

  const dirty = JSON.stringify(design) !== JSON.stringify(revision.design);
  const update = (patch: Partial<DesignSettings>) => {
    setStatus(null);
    setDesign((d) => ({ ...d, ...patch }));
  };

  const move = (index: number, delta: number) => {
    const keys = [...sectionKeys];
    const [moved] = keys.splice(index, 1);
    keys.splice(index + delta, 0, moved!);
    update({ sectionOrder: keys });
  };

  if (!catalog) return <p role="status" className="p-5">Loading designs…</p>;
  const picked = { templateId: design.templateId, themeId: design.themeId, fontId: design.fontId };

  return (
    <div className="space-y-3 p-4">
      <Group title="Look">
        <TemplateGrid catalog={catalog} value={picked} onChange={(v) => update(v)} columns={2} />
        <ThemeSwatches catalog={catalog} value={picked} onChange={(v) => update(v)} />
      </Group>

      <Group title="Type & layout">
        <div className="grid gap-x-4 gap-y-4 min-[480px]:grid-cols-2">
          <FontSelect catalog={catalog} value={picked} onChange={(v) => update(v)} />
          <label className="block space-y-1 text-sm font-medium text-slate-700">
            Paper size
            <select
              value={design.pageSize}
              onChange={(e) => update({ pageSize: e.target.value as DesignSettings['pageSize'] })}
              className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <option value="letter">US Letter</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <Slider id="font-size" label="Font size" value={design.fontSizePt} min={9} max={12} step={0.5} unit="pt" onChange={(v) => update({ fontSizePt: v })} />
          <Slider id="margins" label="Margins" value={design.marginsIn} min={0.5} max={1} step={0.05} unit="in" onChange={(v) => update({ marginsIn: Math.round(v * 100) / 100 })} />
          <Slider id="line-height" label="Line spacing" value={design.lineHeight} min={1.1} max={1.5} step={0.05} unit="×" onChange={(v) => update({ lineHeight: Math.round(v * 100) / 100 })} />
        </div>
      </Group>

      <Group title="Section order">
        <fieldset>
          <legend className="sr-only">Section order</legend>
          <ol className="grid gap-1.5 min-[480px]:grid-cols-2">
            {sectionKeys.map((key, i) => (
              <li key={key} className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/60 py-1 pl-2.5 pr-1 text-sm">
                <span aria-hidden className="w-4 text-xs tabular-nums text-slate-400">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{titleOf(key)}</span>
                <Button variant="ghost" className="h-7 w-7 px-0 py-0" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${titleOf(key)} up`}>
                  <span aria-hidden>↑</span>
                </Button>
                <Button
                  variant="ghost"
                  className="h-7 w-7 px-0 py-0"
                  disabled={i === sectionKeys.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Move ${titleOf(key)} down`}
                >
                  <span aria-hidden>↓</span>
                </Button>
              </li>
            ))}
          </ol>
        </fieldset>
      </Group>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <Button
          disabled={!dirty}
          loading={save.isPending}
          onClick={async () => {
            setStatus(null);
            try {
              const saved = await save.mutateAsync({ ...design, sectionOrder: sectionKeys });
              if (saved.revision) setDesign(saved.revision.design);
              setStatus({ ok: true, text: 'Design saved. The PDF now uses it.' });
            } catch (e) {
              setStatus({
                ok: false,
                text: e instanceof ApiError && e.statusCode === 412 ? 'This resume changed elsewhere. Reload and try again.' : errorMessage(e),
              });
            }
          }}
        >
          Save design
        </Button>
        <Button variant="ghost" disabled={!dirty} onClick={() => setDesign(revision.design)}>
          Reset
        </Button>
        {dirty && !status ? <span className="text-xs text-slate-500">Unsaved changes: the preview shows them.</span> : null}
        {status ? (
          <span role={status.ok ? 'status' : 'alert'} className={`text-sm ${status.ok ? 'text-emerald-700' : 'text-red-600'}`}>
            {status.text}
          </span>
        ) : null}
      </div>
    </div>
  );
}
