'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useStartUpload } from '@/lib/api/profile-hooks';

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Upload an existing resume; parsing continues on the review page. */
export function ImportDropzone() {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = useStartUpload();

  const handle = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) {
      setError('That file is larger than 10 MB.');
      return;
    }
    try {
      const { subjectId } = await start.mutateAsync(file);
      router.push(`/profile/import/${subjectId}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handle(e.dataTransfer.files[0]);
      }}
      className={`rounded-xl border-2 border-dashed p-5 text-center transition ${
        dragging ? 'border-indigo-400 bg-indigo-50' : 'border-slate-300 bg-white'
      }`}
    >
      <p className="font-medium">Import from your current resume</p>
      <p className="mt-1 text-sm text-slate-500">PDF or DOCX, up to 10 MB. You review everything before it is saved.</p>
      <label htmlFor={id} className="sr-only">
        Resume file
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(e) => {
          void handle(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button className="mt-3" variant="secondary" loading={start.isPending} onClick={() => input.current?.click()}>
        Choose file
      </Button>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
