'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';

function downloadJson(data: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SignOutEverywhere() {
  const { api, logout } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api.post('/auth/logout-all');
            await logout();
            router.replace('/login');
          } catch (e) {
            setError(errorMessage(e));
            setBusy(false);
          }
        }}
      >
        Sign out on all devices
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ExportData() {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const data = await api.get<unknown>('/me/export');
            downloadJson(data, `resumeforge-export-${new Date().toISOString().slice(0, 10)}.json`);
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Download my data (JSON)
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function DeleteAccount() {
  const { api, endSession } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirming) {
    return (
      <Button variant="danger" onClick={() => setConfirming(true)}>
        Delete account…
      </Button>
    );
  }

  return (
    <form
      className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api.delete('/me', { body: { password } });
          // The server already revoked every token; the protected layout performs the single redirect.
          endSession('/login?deleted=1');
        } catch (err) {
          setError(err instanceof ApiError && err.statusCode === 401 ? 'Password is incorrect' : errorMessage(err));
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-red-800">
        This permanently deletes your profile, uploaded resumes, job descriptions and every generated resume. It cannot be
        undone.
      </p>
      <Field
        label="Confirm with your password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={error ?? undefined}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="danger" loading={busy} disabled={!password}>
          Permanently delete
        </Button>
        <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
