'use client';

import type { Catalog, DesignSettings } from '@/lib/api/resume-types';

interface Props {
  catalog: Catalog;
  value: Pick<DesignSettings, 'templateId' | 'themeId' | 'fontId'>;
  onChange: (value: Pick<DesignSettings, 'templateId' | 'themeId' | 'fontId'>) => void;
}

/** Template, color theme and font selection (full design panel arrives with US4). */
export function DesignPicker({ catalog, value, onChange }: Props) {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Template</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {catalog.templates.map((t) => (
            <label
              key={t.id}
              className={`cursor-pointer rounded-lg border p-3 text-sm transition ${
                value.templateId === t.id ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="template"
                value={t.id}
                checked={value.templateId === t.id}
                onChange={() => onChange({ ...value, templateId: t.id })}
                className="sr-only"
              />
              <span className="flex items-center justify-between font-medium">
                {t.name}
                {t.atsSafe ? (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">ATS-safe</span>
                ) : (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Designed</span>
                )}
              </span>
              <span className="mt-1 block text-xs text-slate-500">{t.description}</span>
            </label>
          ))}
        </div>
        {catalog.templates.find((t) => t.id === value.templateId)?.atsSafe === false ? (
          <p role="note" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This designed template uses two columns, which some applicant tracking systems read out of order. Use it for
            portfolios, email or print; pick an ATS-safe template for online applications.
          </p>
        ) : null}
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Color theme</legend>
        <div className="flex flex-wrap gap-2">
          {catalog.themes.map((t) => (
            <label key={t.id} className="cursor-pointer" title={t.name}>
              <input
                type="radio"
                name="theme"
                value={t.id}
                checked={value.themeId === t.id}
                onChange={() => onChange({ ...value, themeId: t.id })}
                className="peer sr-only"
              />
              <span
                className="block h-8 w-8 rounded-full border-2 border-white shadow ring-2 ring-transparent peer-checked:ring-indigo-500 peer-focus-visible:ring-indigo-300"
                style={{ backgroundColor: t.accent }}
              />
              <span className="sr-only">{t.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="block max-w-xs space-y-1 text-sm font-medium text-slate-700">
        Font
        <select
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          value={value.fontId}
          onChange={(e) => onChange({ ...value, fontId: e.target.value })}
        >
          {catalog.fonts.map((f) => (
            <option key={f.id} value={f.id}>
              {f.family}
              {f.note ? ` (${f.note})` : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
