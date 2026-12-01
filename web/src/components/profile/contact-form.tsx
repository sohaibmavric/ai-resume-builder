'use client';

import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useUpdateHeader } from '@/lib/api/profile-hooks';
import type { Profile } from '@/lib/api/types';

interface Values {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: Array<{ label: string; url: string }>;
}

export function ContactForm({ profile }: { profile: Profile }) {
  const update = useUpdateHeader();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm<Values>({
    values: {
      fullName: profile.fullName ?? '',
      headline: profile.headline ?? '',
      email: profile.email ?? '',
      phone: profile.phone ?? '',
      location: profile.location ?? '',
      links: profile.links,
    },
  });
  const links = useFieldArray({ control, name: 'links' });

  const submit = handleSubmit(async (v) => {
    setStatus(null);
    try {
      const saved = await update.mutateAsync({
        fullName: v.fullName.trim() || null,
        headline: v.headline.trim() || null,
        email: v.email.trim() || null,
        phone: v.phone.trim() || null,
        location: v.location.trim() || null,
        links: v.links.filter((l) => l.url.trim()).map((l) => ({ label: l.label.trim() || 'Link', url: l.url.trim() })),
      });
      reset({
        fullName: saved.fullName ?? '',
        headline: saved.headline ?? '',
        email: saved.email ?? '',
        phone: saved.phone ?? '',
        location: saved.location ?? '',
        links: saved.links,
      });
      setStatus({ ok: true, text: 'Saved' });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422) {
        for (const d of error.details) {
          const [name] = d.field.split('.');
          if (name && ['fullName', 'headline', 'email', 'phone', 'location'].includes(name)) setError(name as keyof Values, { message: d.message });
          if (name === 'links') setStatus({ ok: false, text: `Links: ${d.message}` });
        }
        return;
      }
      setStatus({ ok: false, text: errorMessage(error) });
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="contact-heading">
      <h2 id="contact-heading" className="text-lg font-semibold">
        Contact & headline
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <Field label="Headline" hint='e.g. "Senior Backend Engineer"' error={errors.headline?.message} {...register('headline')} />
        <Field label="Contact email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Field label="Phone" type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
        <Field label="Location" hint="City, Region, Country" error={errors.location?.message} {...register('location')} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Links</legend>
        {links.fields.map((link, i) => (
          <div key={link.id} className="flex flex-wrap items-end gap-2">
            <div className="w-32">
              <Field label={`Link ${i + 1} label`} {...register(`links.${i}.label`)} />
            </div>
            <div className="min-w-48 flex-1">
              <Field label={`Link ${i + 1} URL`} type="url" placeholder="https://" {...register(`links.${i}.url`)} />
            </div>
            <Button type="button" variant="ghost" onClick={() => links.remove(i)} aria-label={`Remove link ${i + 1}`}>
              Remove
            </Button>
          </div>
        ))}
        {links.fields.length < 10 ? (
          <Button type="button" variant="ghost" onClick={() => links.append({ label: '', url: '' })}>
            + Add link
          </Button>
        ) : null}
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          Save contact
        </Button>
        {status ? (
          <span role={status.ok ? 'status' : 'alert'} className={`text-sm ${status.ok ? 'text-emerald-700' : 'text-red-600'}`}>
            {status.text}
          </span>
        ) : null}
      </div>
    </form>
  );
}
