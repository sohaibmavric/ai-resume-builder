'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ReviewDraft } from '@/components/import/review-draft';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useUpload, useUploadAction } from '@/lib/api/profile-hooks';

const FAILURE_TEXT: Record<string, string> = {
  AI_FAILED: 'The AI could not read this resume.',
  AI_TIMEOUT: 'Reading the resume took too long.',
  AI_NOT_CONFIGURED: 'AI is not configured on the server.',
  TIMEOUT: 'Reading the resume took too long.',
  INTERRUPTED: 'The server restarted while reading your resume.',
};

export default function ImportReviewPage() {
  const { uploadId } = useParams<{ uploadId: string }>();
  const { data: upload, isLoading, error } = useUpload(uploadId);
  const reparse = useUploadAction(uploadId, 'reparse');

  if (isLoading) return <p role="status">Loading…</p>;
  if (error || !upload)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/profile" className="text-sm text-indigo-600 hover:underline">
          ← Back to profile
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Review import</h1>
        <p className="mt-1 text-sm text-slate-500">
          From <span className="font-medium">{upload.originalFilename}</span>. Fields marked{' '}
          <span className="rounded bg-amber-50 px-1 text-amber-800">please check</span> were hard to read. Nothing is saved until you import.
        </p>
      </div>

      {upload.status === 'parsing' ? (
        <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" aria-hidden />
          Reading your resume… this usually takes under a minute.
        </div>
      ) : null}

      {upload.status === 'failed' ? (
        <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-6">
          <p className="text-red-800">{FAILURE_TEXT[upload.errorCode ?? ''] ?? 'Something went wrong reading this resume.'}</p>
          <Button variant="secondary" loading={reparse.isPending} onClick={() => reparse.mutate()}>
            Try again
          </Button>
        </div>
      ) : null}

      {upload.status === 'merged' ? (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-800">
          Imported into your profile. <Link href="/profile" className="font-medium underline">View profile</Link>
        </p>
      ) : null}

      {upload.status === 'discarded' ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">This import was discarded.</p>
      ) : null}

      {upload.status === 'parsed' && upload.draft ? <ReviewDraft upload={upload} /> : null}
    </div>
  );
}
