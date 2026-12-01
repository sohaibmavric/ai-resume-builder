'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useCreateShareLink, useRevokeShareLink, useShareLinks } from '@/lib/api/sharing-hooks';

export function SharePanel({ resumeId }: { resumeId: string }) {
  const { data: links, refetch } = useShareLinks(resumeId);
  const create = useCreateShareLink(resumeId);
  const revoke = useRevokeShareLink(resumeId);
  const [days, setDays] = useState('7');
  const [password, setPassword] = useState('');
  const [hideContact, setHideContact] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setInterval(() => {
      void refetch();
    }, 2000);
  }, [refetch]);

  const copy = async (token: string) => {
    // const url = `${window.location.origin}/share/${token}`;
    // await navigator.clipboard.writeText(url);
    // setCopied(token);
    await navigator.clipboard.writeText(`${window.location.host}/share/${token}`);
    setCopied(token);
  };

  const submit = () => {
    create.mutate({
      expiresInDays: Number(days) || 7,
      password: password || undefined,
      hideContact,
    });
    setPassword('');
  };

  return (
    <div className="space-y-4 p-4">
      <div className="space-y-3 rounded-lg border border-slate-200 p-3">
        <p className="text-sm font-medium text-slate-800">Create a share link</p>
        <label className="block text-sm">
          Expires in (days)
          <input
            type="number"
            min={1}
            max={30}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="mt-1 block w-24 rounded border border-slate-300 px-2 py-1"
          />
        </label>
        <label className="block text-sm">
          Password (optional)
          <input
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hideContact} onChange={(e) => setHideContact(e.target.checked)} />
          Hide contact details
        </label>
        <Button type="button" onClick={submit} disabled={create.isPending}>
          Create link
        </Button>
        {create.error ? (
          <p role="alert" className="text-sm text-red-600">
            {errorMessage(create.error)}
          </p>
        ) : null}
      </div>

      <ul className="space-y-2">
        {links?.map((l) => (
          <li key={l.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <p className="break-all font-mono text-xs text-slate-700">{`${window.location.origin}/share/${l.token}`}</p>
            <p className="mt-1 text-xs text-slate-500">
              {l.viewCount} views{l.hasPassword ? ' · password' : ''}
              {l.revokedAt ? ' · revoked' : l.expiresAt ? ` · expires ${new Date(l.expiresAt).toLocaleDateString()}` : ''}
            </p>
            <div className="mt-2 flex gap-2">
              <Button type="button" onClick={() => void copy(l.token)}>
                {copied === l.token ? 'Copied' : 'Copy link'}
              </Button>
              {!l.revokedAt ? (
                <Button type="button" onClick={() => revoke.mutate(l.id)} disabled={revoke.isPending}>
                  Revoke
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
