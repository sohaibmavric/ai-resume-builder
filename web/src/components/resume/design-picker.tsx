'use client';

import type { Catalog, DesignSettings } from '@/lib/api/resume-types';

type Value = Pick<DesignSettings, 'templateId' | 'themeId' | 'fontId'>;

interface Props {
  catalog: Catalog;
  value: Value;
  onChange: (value: Value) => void;
  /** Template grid columns on wide screens; the narrow design workspace uses 2. */
  columns?: 2 | 3;
}

/** Fixed-height template cards: the badge is a corner chip and the description clamps, so cards never grow uneven. */
export function TemplateGrid({ catalog, value, onChange, columns = 3 }: Props) {
  const selected = catalog.templates.find((t) => t.id === value.templateId);
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-slate-700">Template</legend>
      <div className={`grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 ${columns === 3 ? 'lg:grid-cols-3' : ''}`}>
        {catalog.templates.map((t) => (
          <label
            key={t.id}
            className={`relative block h-[84px] cursor-pointer overflow-hidden rounded-lg border p-3 text-sm transition focus-within:ring-2 focus-within:ring-indigo-300 ${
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
            <span className="block truncate pr-[4.25rem] font-medium">{t.name}</span>
            {t.atsSafe ? (
              <span className="absolute right-2 top-2.5 whitespace-nowrap rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">ATS-safe</span>
            ) : (
              <span className="absolute right-2 top-2.5 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Designed</span>
            )}
            <span className="mt-1 line-clamp-2 text-xs text-slate-500" title={t.description}>
              {t.description}
            </span>
          </label>
        ))}
      </div>
      {selected?.atsSafe === false ? (
        <p role="note" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This designed template uses two columns, which some applicant tracking systems read out of order. Use it for
          portfolios, email or print; pick an ATS-safe template for online applications.
        </p>
      ) : null}
    </fieldset>
  );
}

export function ThemeSwatches({ catalog, value, onChange }: Omit<Props, 'columns'>) {
  const selected = catalog.themes.find((t) => t.id === value.themeId);
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-slate-700">
        Color theme{selected ? <span className="font-normal text-slate-500"> · {selected.name}</span> : null}
      </legend>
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
              aria-hidden
              className="block h-8 w-8 rounded-full border-2 border-white shadow ring-2 ring-slate-200 transition peer-checked:ring-indigo-600 peer-focus-visible:ring-indigo-400 hover:ring-slate-400"
              style={{ backgroundColor: t.accent }}
            />
            <span className="sr-only">{t.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FontSelect({ catalog, value, onChange }: Omit<Props, 'columns'>) {
  return (
    <label className="block space-y-1 text-sm font-medium text-slate-700">
      Font
      <select
        className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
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
  );
}

/** Template, color theme and font selection (used when generating a resume). */
export function DesignPicker(props: Props) {
  return (
    <div className="space-y-4">
      <TemplateGrid {...props} />
      <ThemeSwatches {...props} />
      <div className="max-w-xs">
        <FontSelect {...props} />
      </div>
    </div>
  );
}
