'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useCatalog, usePreview, useSaveDesign } from '@/lib/api/resume-hooks';
import type { DesignSettings, ResumeDetail } from '@/lib/api/resume-types';
import { DesignPicker } from './design-picker';

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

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
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-600"
      />
    </div>
  );
}

/** Full design panel with live preview (US4, FR-050–052). */
export function DesignPanel({ resume }: { resume: ResumeDetail }) {
  const revision = resume.revision!;
  const { data: catalog } = useCatalog();
  const [design, setDesign] = useState<DesignSettings>(revision.design);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useSaveDesign(resume.id, revision.revisionNumber);

  // Sections present in this resume, in the current design order.
  const sectionKeys = useMemo(() => {
    const present = [...(revision.content.summary ? ['summary'] : []), ...revision.content.sections.map((s) => s.key)];
    const ordered = design.sectionOrder.filter((k) => present.includes(k));
    return [...ordered, ...present.filter((k) => !ordered.includes(k))];
  }, [design.sectionOrder, revision.content]);
  const titleOf = (key: string) =>
    SECTION_LABELS[key] ?? revision.content.sections.find((s) => s.key === key)?.title ?? key.replace(/^custom:/, '');

  const debouncedDesign = useDebounced(design, 300);
  const preview = usePreview(resume.id, debouncedDesign);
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

  return (
    <div className="grid gap-6 p-5 xl:grid-cols-[360px_1fr]">
      <div className="space-y-6">
        <DesignPicker
          catalog={catalog}
          value={{ templateId: design.templateId, themeId: design.themeId, fontId: design.fontId }}
          onChange={(v) => update(v)}
        />
        <Slider id="font-size" label="Font size" value={design.fontSizePt} min={9} max={12} step={0.5} unit="pt" onChange={(v) => update({ fontSizePt: v })} />
        <Slider id="margins" label="Margins" value={design.marginsIn} min={0.5} max={1} step={0.05} unit="in" onChange={(v) => update({ marginsIn: Math.round(v * 100) / 100 })} />
        <Slider id="line-height" label="Line spacing" value={design.lineHeight} min={1.1} max={1.5} step={0.05} unit="×" onChange={(v) => update({ lineHeight: Math.round(v * 100) / 100 })} />

        <label className="block space-y-1 text-sm font-medium text-slate-700">
          Paper size
          <select
            value={design.pageSize}
            onChange={(e) => update({ pageSize: e.target.value as DesignSettings['pageSize'] })}
            className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="letter">US Letter</option>
            <option value="a4">A4</option>
          </select>
        </label>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">Section order</legend>
          <ol className="space-y-1">
            {sectionKeys.map((key, i) => (
              <li key={key} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-1.5 text-sm">
                <span>{titleOf(key)}</span>
                <span className="flex gap-1">
                  <Button variant="ghost" className="px-2 py-0.5" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${titleOf(key)} up`}>
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-2 py-0.5"
                    disabled={i === sectionKeys.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${titleOf(key)} down`}
                  >
                    ↓
                  </Button>
                </span>
              </li>
            ))}
          </ol>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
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
          {status ? (
            <span role={status.ok ? 'status' : 'alert'} className={`text-sm ${status.ok ? 'text-emerald-700' : 'text-red-600'}`}>
              {status.text}
            </span>
          ) : null}
        </div>
      </div>

      <section aria-label="Live preview" className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {preview.isFetching ? (
          <span role="status" className="absolute right-3 top-3 rounded bg-white/90 px-2 py-1 text-xs text-slate-600 shadow">
            Updating…
          </span>
        ) : null}
        {preview.data ? (
          // Fully sandboxed: no scripts, no same-origin access; the HTML is the exact print source of the PDF.
          <iframe title="Live design preview" sandbox="" srcDoc={preview.data} className="h-[1050px] w-full bg-white" />
        ) : preview.error ? (
          <p role="alert" className="p-6 text-red-600">
            {errorMessage(preview.error)}
          </p>
        ) : (
          <p role="status" className="p-6 text-slate-500">
            Rendering preview…
          </p>
        )}
      </section>
    </div>
  );
}
