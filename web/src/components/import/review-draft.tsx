'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useConfirmUpload, useUploadAction } from '@/lib/api/profile-hooks';
import { LOW_CONFIDENCE, type MergeAction, type MergePlanItem, type ProfileDraft, type Upload } from '@/lib/api/types';

const ACTION_LABELS: Record<MergeAction, string> = {
  add: 'Import',
  skip: 'Skip',
  replace: 'Replace existing',
  merge_bullets: 'Add new bullets',
};

const KIND_BADGE: Record<MergePlanItem['kind'], { text: string; className: string }> = {
  added: { text: 'New', className: 'bg-emerald-50 text-emerald-700' },
  duplicate: { text: 'Already in profile', className: 'bg-slate-100 text-slate-600' },
  conflict: { text: 'Differs from profile', className: 'bg-amber-50 text-amber-800' },
};

const inputClass =
  'block w-full rounded-md border px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-200 data-[low=true]:border-amber-400 data-[low=true]:bg-amber-50 border-slate-300';

/** Immutable update of a nested path like ['experiences', 0, 'title', 'value']. */
function setIn<T>(obj: T, path: Array<string | number>, value: unknown): T {
  if (!path.length) return value as T;
  const [head, ...rest] = path;
  const copy: Record<string | number, unknown> = Array.isArray(obj) ? ([...obj] as never) : { ...(obj as object) };
  copy[head!] = setIn((obj as Record<string | number, unknown>)[head!], rest, value);
  return copy as T;
}

interface ItemProps {
  item: MergePlanItem | undefined;
  action: MergeAction | undefined;
  onAction: (a: MergeAction) => void;
  error?: string;
  children: ReactNode;
}

function PlanRow({ item, action, onAction, error, children }: ItemProps) {
  const badge = item ? KIND_BADGE[item.kind] : null;
  const skipped = action === 'skip';
  return (
    <div className={`rounded-lg border p-3 ${error ? 'border-red-300 bg-red-50/40' : 'border-slate-200'} ${skipped ? 'opacity-60' : ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {badge ? <span className={`rounded px-2 py-0.5 text-xs font-medium ${badge.className}`}>{badge.text}</span> : <span />}
        {item && item.allowedActions.length > 1 ? (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <span className="sr-only">Action for {item.summary}</span>
            <select
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
              value={action}
              onChange={(e) => onAction(e.target.value as MergeAction)}
            >
              {item.allowedActions.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABELS[a]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {children}
      {item?.issues.length && !skipped ? (
        <ul className="mt-2 list-disc pl-5 text-xs text-red-700">
          {item.issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TextInput({
  label,
  value,
  confidence,
  onChange,
  type = 'text',
}: {
  label: string;
  value: string;
  confidence?: number;
  onChange: (v: string) => void;
  type?: string;
}) {
  const low = confidence !== undefined && confidence < LOW_CONFIDENCE;
  return (
    <label className="block space-y-1 text-xs font-medium text-slate-600">
      <span>
        {label}
        {low ? <span className="ml-1 font-normal text-amber-700">(please check)</span> : null}
      </span>
      <input type={type} className={inputClass} data-low={low} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (!count) return null;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold">
        {title} <span className="text-sm font-normal text-slate-400">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function ReviewDraft({ upload }: { upload: Upload }) {
  const router = useRouter();
  const plan = useMemo(() => new Map((upload.mergePlan ?? []).map((i) => [i.key, i])), [upload.mergePlan]);
  const [draft, setDraft] = useState<ProfileDraft>(() => structuredClone(upload.draft!));
  const [actions, setActions] = useState<Record<string, MergeAction>>(() =>
    Object.fromEntries((upload.mergePlan ?? []).map((i) => [i.key, i.defaultAction])),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const confirm = useConfirmUpload(upload.id);
  const discard = useUploadAction(upload.id, 'discard');

  const update = (path: Array<string | number>, value: unknown) => setDraft((d) => setIn(d, path, value));
  const row = (key: string) => ({
    item: plan.get(key),
    action: actions[key],
    onAction: (a: MergeAction) => setActions((s) => ({ ...s, [key]: a })),
    error: fieldErrors[key],
  });

  const importing = Object.entries(actions).filter(([, a]) => a !== 'skip').length;

  const submit = async () => {
    setFieldErrors({});
    setFormError(null);
    try {
      await confirm.mutateAsync({ draft, decisions: Object.entries(actions).map(([key, action]) => ({ key, action })) });
      router.push('/profile');
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422 && error.details.length) {
        const errs: Record<string, string> = {};
        for (const d of error.details) {
          const [section, index] = d.field.split('.');
          errs[index !== undefined && /^\d+$/.test(index) ? `${section}.${index}` : d.field] = d.message;
        }
        setFieldErrors(errs);
        setFormError('Some items need fixing before import (highlighted below).');
        return;
      }
      setFormError(errorMessage(error));
    }
  };

  const c = draft.contact;
  const contactFields = (['fullName', 'email', 'phone', 'location'] as const).filter((f) => c[f]);
  const contactLabels = { fullName: 'Full name', email: 'Email', phone: 'Phone', location: 'Location' };

  return (
    <div className="space-y-6">
      <Group title="Contact" count={contactFields.length + (draft.headline ? 1 : 0) + c.links.length}>
        <div className="grid gap-3 sm:grid-cols-2">
          {contactFields.map((f) => (
            <PlanRow key={f} {...row(`contact.${f}`)}>
              <TextInput
                label={contactLabels[f]}
                value={c[f]!.value}
                confidence={c[f]!.confidence}
                onChange={(v) => update(['contact', f, 'value'], v)}
              />
            </PlanRow>
          ))}
          {draft.headline ? (
            <PlanRow {...row('headline')}>
              <TextInput
                label="Headline"
                value={draft.headline.value}
                confidence={draft.headline.confidence}
                onChange={(v) => update(['headline', 'value'], v)}
              />
            </PlanRow>
          ) : null}
          {c.links.map((link, i) => (
            <PlanRow key={`link-${i}`} {...row(`contact.links.${i}`)}>
              <TextInput label={link.label} value={link.url} onChange={(v) => update(['contact', 'links', i, 'url'], v)} />
            </PlanRow>
          ))}
        </div>
      </Group>

      <Group title="Summaries" count={draft.summaries.length}>
        {draft.summaries.map((text, i) => (
          <PlanRow key={i} {...row(`summaries.${i}`)}>
            <label className="block text-xs font-medium text-slate-600">
              Summary
              <textarea rows={3} className={inputClass} value={text} onChange={(e) => update(['summaries', i], e.target.value)} />
            </label>
          </PlanRow>
        ))}
      </Group>

      <Group title="Experience" count={draft.experiences.length}>
        {draft.experiences.map((e, i) => (
          <PlanRow key={i} {...row(`experiences.${i}`)}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput label="Job title" value={e.title.value} confidence={e.title.confidence} onChange={(v) => update(['experiences', i, 'title', 'value'], v)} />
              <TextInput label="Company" value={e.company.value} confidence={e.company.confidence} onChange={(v) => update(['experiences', i, 'company', 'value'], v)} />
              <TextInput
                label="Start (YYYY-MM)"
                value={e.startDate.value}
                confidence={e.startDate.confidence}
                onChange={(v) => update(['experiences', i, 'startDate', 'value'], v)}
              />
              {e.isCurrent ? null : (
                <TextInput
                  label="End (YYYY-MM)"
                  value={e.endDate?.value ?? ''}
                  confidence={e.endDate?.confidence}
                  onChange={(v) => update(['experiences', i, 'endDate'], v ? { value: v, confidence: 1 } : null)}
                />
              )}
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={e.isCurrent}
                  onChange={(ev) => {
                    update(['experiences', i, 'isCurrent'], ev.target.checked);
                    if (ev.target.checked) update(['experiences', i, 'endDate'], null);
                  }}
                />
                Current role
              </label>
            </div>
            <label className="mt-3 block text-xs font-medium text-slate-600">
              Achievements (one per line)
              <textarea
                rows={Math.min(8, Math.max(3, e.bullets.length + 1))}
                className={inputClass}
                value={e.bullets.join('\n')}
                onChange={(ev) => update(['experiences', i, 'bullets'], ev.target.value.split('\n'))}
              />
            </label>
          </PlanRow>
        ))}
      </Group>

      <Group title="Education" count={draft.educations.length}>
        {draft.educations.map((e, i) => (
          <PlanRow key={i} {...row(`educations.${i}`)}>
            <div className="grid gap-3 sm:grid-cols-3">
              <TextInput label="Institution" value={e.institution.value} confidence={e.institution.confidence} onChange={(v) => update(['educations', i, 'institution', 'value'], v)} />
              <TextInput label="Degree" value={e.degree ?? ''} onChange={(v) => update(['educations', i, 'degree'], v || null)} />
              <TextInput label="Field of study" value={e.fieldOfStudy ?? ''} onChange={(v) => update(['educations', i, 'fieldOfStudy'], v || null)} />
            </div>
          </PlanRow>
        ))}
      </Group>

      <Group title="Skills" count={draft.skills.length}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {draft.skills.map((s, i) => (
            <PlanRow key={i} {...row(`skills.${i}`)}>
              <TextInput label={s.category} value={s.name} confidence={s.confidence} onChange={(v) => update(['skills', i, 'name'], v)} />
            </PlanRow>
          ))}
        </div>
      </Group>

      <Group title="Certifications" count={draft.certifications.length}>
        {draft.certifications.map((x, i) => (
          <PlanRow key={i} {...row(`certifications.${i}`)}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput label="Name" value={x.name} onChange={(v) => update(['certifications', i, 'name'], v)} />
              <TextInput label="Issuer" value={x.issuer ?? ''} onChange={(v) => update(['certifications', i, 'issuer'], v || null)} />
            </div>
          </PlanRow>
        ))}
      </Group>

      <Group title="Projects" count={draft.projects.length}>
        {draft.projects.map((x, i) => (
          <PlanRow key={i} {...row(`projects.${i}`)}>
            <TextInput label="Name" value={x.name} onChange={(v) => update(['projects', i, 'name'], v)} />
            {x.bullets.length ? (
              <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
                {x.bullets.map((b, j) => (
                  <li key={j}>{b}</li>
                ))}
              </ul>
            ) : null}
          </PlanRow>
        ))}
      </Group>

      <Group title="Other" count={draft.otherItems.length}>
        {draft.otherItems.map((x, i) => (
          <PlanRow key={i} {...row(`items.${i}`)}>
            <TextInput label={x.sectionTitle} value={x.title} onChange={(v) => update(['otherItems', i, 'title'], v)} />
          </PlanRow>
        ))}
      </Group>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <Button onClick={() => void submit()} loading={confirm.isPending}>
          Import {importing} item{importing === 1 ? '' : 's'} into my profile
        </Button>
        <Button
          variant="ghost"
          onClick={() => discard.mutate(undefined, { onSuccess: () => router.push('/profile') })}
          loading={discard.isPending}
        >
          Discard
        </Button>
        {formError ? (
          <p role="alert" className="text-sm text-red-600">
            {formError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
