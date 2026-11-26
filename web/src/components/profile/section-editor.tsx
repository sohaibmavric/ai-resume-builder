'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useDeleteEntry, useReorder, useSaveEntry } from '@/lib/api/profile-hooks';
import { EntryForm } from './entry-form';
import type { SectionDef } from './section-config';

interface Props<T extends { id: string }> {
  def: SectionDef<T>;
  entries: T[];
}

/** List + inline add/edit form for one profile section. */
export function SectionEditor<T extends { id: string }>({ def, entries }: Props<T>) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveEntry(def.name);
  const remove = useDeleteEntry(def.name);
  const reorder = useReorder(def.name);

  const move = (index: number, delta: number) => {
    const ids = entries.map((e) => e.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved!);
    reorder.mutate(ids, { onError: (e) => setError(errorMessage(e)) });
  };

  const emptyValues = Object.fromEntries(
    def.fields.map((f) => [f.name, f.kind === 'checkbox' ? false : f.kind === 'select' ? (f.options?.[0] ?? '') : '']),
  );

  return (
    <section aria-labelledby={`section-${def.name}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id={`section-${def.name}`} className="text-lg font-semibold">
          {def.title}
          <span className="ml-2 text-sm font-normal text-slate-400">{entries.length || ''}</span>
        </h2>
        {editing !== 'new' ? (
          <Button variant="secondary" onClick={() => setEditing('new')}>
            {def.addLabel}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {editing === 'new' ? (
        <div className="mb-4">
          <EntryForm
            fields={def.fields}
            defaultValues={emptyValues}
            submitLabel={def.addLabel}
            onCancel={() => setEditing(null)}
            onSubmit={async (values) => {
              await save.mutateAsync({ body: def.toBody(values) });
              setEditing(null);
            }}
          />
        </div>
      ) : null}

      {entries.length === 0 && editing !== 'new' ? <p className="text-sm text-slate-500">{def.empty}</p> : null}

      <ul className="divide-y divide-slate-100">
        {entries.map((entry, index) => (
          <li key={entry.id} className="py-3">
            {editing === entry.id ? (
              <EntryForm
                fields={def.fields}
                defaultValues={def.toForm(entry)}
                submitLabel="Save"
                onCancel={() => setEditing(null)}
                onSubmit={async (values) => {
                  await save.mutateAsync({ id: entry.id, body: def.toBody(values, entry) });
                  setEditing(null);
                }}
              />
            ) : (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-medium">{def.heading(entry)}</p>
                  {def.subheading?.(entry) ? <p className="text-sm text-slate-500">{def.subheading(entry)}</p> : null}
                  {def.details?.(entry).length ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                      {def.details(entry).map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" aria-label={`Move ${def.heading(entry)} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`Move ${def.heading(entry)} down`}
                    disabled={index === entries.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing(entry.id)}>
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-red-600"
                    onClick={() => {
                      if (window.confirm(`Delete "${def.heading(entry)}"?`)) {
                        remove.mutate(entry.id, { onError: (e) => setError(errorMessage(e)) });
                      }
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
