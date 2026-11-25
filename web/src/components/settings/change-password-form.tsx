'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import type { AuthSession } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z.string().min(10, 'Use at least 10 characters').max(128),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
type Values = z.infer<typeof schema>;

export function ChangePasswordForm() {
  const { api, applySession } = useAuth();
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setStatus(null);
    try {
      const session = await api.patch<AuthSession>('/auth/password', { currentPassword, newPassword });
      applySession(session);
      reset();
      setStatus({ kind: 'ok', text: 'Password changed. Other devices have been signed out.' });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) {
        setError('currentPassword', { message: 'Current password is incorrect' });
        return;
      }
      if (error instanceof ApiError && error.statusCode === 422 && error.fieldErrors().newPassword) {
        setError('newPassword', { message: error.fieldErrors().newPassword });
        return;
      }
      setStatus({ kind: 'error', text: errorMessage(error) });
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field
        label="Current password"
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...register('currentPassword')}
      />
      <Field
        label="New password"
        type="password"
        autoComplete="new-password"
        error={errors.newPassword?.message}
        {...register('newPassword')}
      />
      <Field
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...register('confirmPassword')}
      />
      {status ? (
        <p
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-sm ${status.kind === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}
        >
          {status.text}
        </p>
      ) : null}
      <Button type="submit" loading={isSubmitting}>
        Change password
      </Button>
    </form>
  );
}
