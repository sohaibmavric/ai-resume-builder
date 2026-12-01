'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { registerFormSchema, type RegisterForm as RegisterValues } from './auth-schemas';

interface Props {
  onSubmit: (email: string, password: string) => Promise<void>;
}

export function RegisterForm({ onSubmit }: Props) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerFormSchema) });

  const submit = handleSubmit(async ({ email, password }) => {
    setFormError(null);
    try {
      await onSubmit(email, password);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 409) {
        setError('email', { message: 'An account with this email already exists' });
        return;
      }
      if (error instanceof ApiError && error.statusCode === 422) {
        const fields = error.fieldErrors();
        if (fields.email) setError('email', { message: fields.email });
        if (fields.password) setError('password', { message: fields.password });
        if (fields.email || fields.password) return;
      }
      setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      <Field
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters. A short passphrase works well."
        error={errors.password?.message}
        {...register('password')}
      />
      <Field
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...register('confirmPassword')}
      />
      {formError ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      ) : null}
      <Button type="submit" loading={isSubmitting} className="w-full">
        Create account
      </Button>
    </form>
  );
}
