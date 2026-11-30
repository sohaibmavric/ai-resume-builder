'use client';

import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api/errors';
import { usePreview } from '@/lib/api/resume-hooks';
import type { DesignSettings } from '@/lib/api/resume-types';

/** Page size in CSS px (96 dpi). */
const PAGE_PX = { letter: { w: 816, h: 1056 }, a4: { w: 794, h: 1123 } } as const;
const GUTTER_PX = 16;
const MAX_BREAKS = 8;

/**
 * Wraps the print HTML (the exact markup the PDF is printed from) in a paper sheet: page-size width, the design's
 * margins as inner padding, a white page with a shadow on a slate desk, and a dashed line at each page height.
 */
export function paperDocument(html: string, design: Pick<DesignSettings, 'pageSize' | 'marginsIn'>): string {
  const { w, h } = PAGE_PX[design.pageSize] ?? PAGE_PX.letter;
  const pad = Math.round(design.marginsIn * 96);
  const dash = 'repeating-linear-gradient(90deg,#94a3b8 0 6px,transparent 6px 12px)';
  const breaks = Array.from({ length: MAX_BREAKS }, (_, i) => `${dash} 0 ${(i + 1) * h - 1}px/100% 1px no-repeat`).join(',');
  const css = `<style>
html{background:#e2e8f0;padding:${GUTTER_PX}px}
body{box-sizing:border-box;width:${w}px;min-height:${h}px;margin:0 auto;padding:${pad}px;
box-shadow:0 1px 3px rgba(15,23,42,.18),0 8px 24px rgba(15,23,42,.12);background:${breaks},#fff}
</style>`;
  return html.includes('</head>') ? html.replace('</head>', `${css}</head>`) : css + html;
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

function Message({ role, children, tone = 'text-slate-500' }: { role: 'status' | 'alert'; children: string; tone?: string }) {
  return (
    <p role={role} className={`p-6 text-sm ${tone}`}>
      {children}
    </p>
  );
}

/**
 * HTML preview of a revision as paper, scaled to the pane width. Works on every browser (a PDF in an iframe does not
 * render on mobile or headless Chromium). Pass the unsaved design to preview it live.
 */
export function PaperPreview({
  resumeId,
  design,
  revisionId,
  title,
}: {
  resumeId: string;
  design: DesignSettings;
  revisionId: string;
  title: string;
}) {
  const debounced = useDebounced(design, 300);
  const preview = usePreview(resumeId, debounced, revisionId);
  const [box, size] = useElementSize<HTMLDivElement>();
  const { w } = PAGE_PX[design.pageSize] ?? PAGE_PX.letter;
  const frameWidth = w + GUTTER_PX * 2;
  const scale = size.width ? Math.min(1, size.width / frameWidth) : 1;
  const srcDoc = preview.data ? paperDocument(preview.data, debounced) : null;

  return (
    <div ref={box} className="relative h-full w-full overflow-hidden bg-slate-200">
      {preview.isFetching ? (
        <span role="status" className="absolute right-3 top-3 z-10 rounded bg-white/90 px-2 py-1 text-xs text-slate-600 shadow">
          Updating…
        </span>
      ) : null}
      {srcDoc ? (
        // Fully sandboxed: no scripts, no same-origin access.
        <iframe
          title={title}
          sandbox=""
          srcDoc={srcDoc}
          className="block border-0"
          style={{
            width: frameWidth,
            height: size.height && scale ? size.height / scale : '100%',
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        />
      ) : preview.error ? (
        <Message role="alert" tone="text-red-600">{errorMessage(preview.error)}</Message>
      ) : (
        <Message role="status">Rendering preview…</Message>
      )}
    </div>
  );
}
