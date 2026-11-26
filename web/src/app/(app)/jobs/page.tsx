'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useCreateJobDescription, useJobDescriptions } from '@/lib/api/resume-hooks';

interface Values {
  title: string;
  company: string;
  url: string;
  text: string;
}

function AddJobForm() {
  const router = useRouter();
  const create = useCreateJobDescription();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>();

  const submit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const res = await create.mutateAsync({
        text: v.text,
        title: v.title.trim() || undefined,
        company: v.company.trim() || undefined,
        url: v.url.trim() || undefined,
      });
      router.push(`/jobs/${'subjectId' in res ? res.subjectId : res.id}`);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422) {
        for (const d of error.details) {
          if (d.field === 'text' || d.field === 'url') setError(d.field, { message: d.message });
        }
        if (error.details.length) return;
      }
      setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold">Add a job description</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Job title" {...register('title')} />
        <Field label="Company" {...register('company')} />
        <Field label="Job post URL" type="url" placeholder="https://" error={errors.url?.message} {...register('url')} />
      </div>
      <div className="space-y-1">
        <label htmlFor="jd-text" className="block text-sm font-medium text-slate-700">
          Job description <span className="text-red-500">*</span>
        </label>
        <textarea
          id="jd-text"
          rows={10}
          aria-invalid={errors.text ? true : undefined}
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
          placeholder="Paste the full job post: responsibilities, requirements, nice-to-haves…"
          {...register('text', { required: 'Paste the job description', minLength: { value: 50, message: 'Paste the full job description' } })}
        />
        {errors.text ? (
          <p role="alert" className="text-xs text-red-600">
            {errors.text.message}
          </p>
        ) : null}
      </div>
      {formError ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      ) : null}
      <Button type="submit" loading={isSubmitting}>
        Analyze job
      </Button>
    </form>
  );
}

export default function JobsPage() {
  const { data: jobs, isLoading } = useJobDescriptions();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
        <p className="mt-1 text-sm text-slate-500">Paste a job post to see how well your profile matches, then generate a tailored resume.</p>
      </div>
      <AddJobForm />
      <section aria-labelledby="saved-jobs" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="saved-jobs" className="mb-3 text-lg font-semibold">
          Saved jobs
        </h2>
        {isLoading ? <p role="status">Loading…</p> : null}
        {jobs && !jobs.length ? <p className="text-sm text-slate-500">No jobs yet.</p> : null}
        <ul className="divide-y divide-slate-100">
          {jobs?.map((j) => (
            <li key={j.id}>
              <Link href={`/jobs/${j.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-slate-50">
                <span>
                  <span className="font-medium">{j.title ?? j.roleTitle ?? 'Untitled role'}</span>
                  {j.company ? <span className="text-slate-500"> · {j.company}</span> : null}
                </span>
                <span className="text-sm text-slate-500">
                  {j.analysisStatus === 'done' && j.matchScore !== null
                    ? `${j.matchScore}% match`
                    : j.analysisStatus === 'failed'
                      ? 'Analysis failed'
                      : 'Analyzing…'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
