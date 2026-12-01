'use client';

import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import type { FieldDef } from './section-config';

interface Props {
  fields: FieldDef[];
  defaultValues: Record<string, unknown>;
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}

const inputClass =
  'block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 aria-[invalid=true]:border-red-400';

/** Generic form for one profile entry, driven by the section's field definitions. */
export function EntryForm({ fields, defaultValues, submitLabel, onSubmit, onCancel }: Props) {
  const formId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Record<string, unknown>>({ defaultValues });

  // Only the boolean fields that hide others are watched (e.g. isCurrent hides endDate).
  const toggleNames = [...new Set(fields.map((f) => f.hiddenWhen).filter((n): n is string => !!n))];
  const toggleValues = useWatch({ control, name: toggleNames });
  const hidden = (field: FieldDef) => !!field.hiddenWhen && !!toggleValues[toggleNames.indexOf(field.hiddenWhen)];

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422 && error.details.length) {
        let mapped = false;
        for (const d of error.details) {
          const name = d.field.split('.')[0] ?? '';
          if (fields.some((f) => f.name === name)) {
            setError(name, { message: d.message });
            mapped = true;
          }
        }
        if (mapped) return;
      }
      setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          if (hidden(field)) return null;
          const id = `${formId}-${field.name}`;
          const error = errors[field.name]?.message as string | undefined;
          const describedBy = [error ? `${id}-error` : null, field.hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
          const rules = { required: field.required ? `${field.label} is required` : false };
          const common = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy };

          if (field.kind === 'checkbox') {
            return (
              <label key={field.name} htmlFor={id} className="flex items-center gap-2 self-end text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300" {...common} {...register(field.name)} />
                {field.label}
              </label>
            );
          }

          return (
            <div key={field.name} className={`space-y-1 ${field.wide || field.kind === 'textarea' || field.kind === 'lines' ? 'sm:col-span-2' : ''}`}>
              <label htmlFor={id} className="block text-sm font-medium text-slate-700">
                {field.label}
                {field.required ? <span className="text-red-500"> *</span> : null}
              </label>
              {field.kind === 'select' ? (
                <select className={inputClass} {...common} {...register(field.name, rules)}>
                  {field.options?.map((o) => (
                    <option key={o} value={o}>
                      {o || '—'}
                    </option>
                  ))}
                </select>
              ) : field.kind === 'textarea' || field.kind === 'lines' ? (
                <textarea rows={field.kind === 'lines' ? 5 : 4} className={inputClass} {...common} {...register(field.name, rules)} />
              ) : (
                <input
                  type={field.kind === 'month' ? 'month' : field.kind === 'url' ? 'url' : 'text'}
                  className={inputClass}
                  {...common}
                  {...register(field.name, rules)}
                />
              )}
              {field.hint && !error ? (
                <p id={`${id}-hint`} className="text-xs text-slate-500">
                  {field.hint}
                </p>
              ) : null}
              {error ? (
                <p id={`${id}-error`} role="alert" className="text-xs text-red-600">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {formError ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
