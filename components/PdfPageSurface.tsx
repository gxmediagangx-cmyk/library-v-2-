'use client';

import React, { useEffect, useRef, useState } from 'react';
import { getLocalPageAnnotation } from '@/lib/localDb';
import {
  getTintFilter,
  normalizeRotation,
  rotatePointNorm,
  type PageRotation,
  type ReaderTint,
} from '@/lib/readerView';
import type { StrokeAnnotation, TextAnnotation } from '@/lib/types';
import { StrokeLayer } from './StrokeLayer';

export interface PdfPageLike {
  rotate?: number;
  getViewport: (opts: { scale: number; rotation?: number }) => {
    width: number;
    height: number;
    transform: number[];
  };
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void>; cancel: () => void };
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (n: number) => Promise<PdfPageLike>;
}

interface PdfPageSurfaceProps {
  pdfDoc: PdfDocumentLike;
  bookId: string;
  pageNumber: number;
  zoom: number;
  rotation: PageRotation;
  tint: ReaderTint;
  fallbackWidth: number;
  fallbackHeight: number;
  onSelect: (pageNumber: number) => void;
  /** Optional revision token bumped when annotations change on another view */
  annotationTick?: number;
  /** Render immediately when mounted inside a virtualized overscan window */
  eager?: boolean;
  /** Reports true unrotated 1x PDF page dimensions for virtual layout caching */
  onMeasurePageSize?: (pageNumber: number, size: { width: number; height: number }) => void;
  /** Optional subtle page label shown in continuous scroll mode */
  showPageBadge?: boolean;
}

export const PdfPageSurface = React.memo(function PdfPageSurface({
  pdfDoc,
  bookId,
  pageNumber,
  zoom,
  rotation,
  tint,
  fallbackWidth,
  fallbackHeight,
  onSelect,
  annotationTick = 0,
  eager = false,
  onMeasurePageSize,
  showPageBadge = false,
}: PdfPageSurfaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onMeasureRef = useRef(onMeasurePageSize);
  useEffect(() => {
    onMeasureRef.current = onMeasurePageSize;
  }, [onMeasurePageSize]);
  const [visible, setVisible] = useState(eager);
  const [measuredDims, setMeasuredDims] = useState<{
    pageNumber: number;
    zoom: number;
    rotation: PageRotation;
    width: number;
    height: number;
  } | null>(null);
  const [strokes, setStrokes] = useState<StrokeAnnotation[]>([]);
  const [textNotes, setTextNotes] = useState<TextAnnotation[]>([]);

  const dims =
    measuredDims &&
    measuredDims.pageNumber === pageNumber &&
    measuredDims.zoom === zoom &&
    measuredDims.rotation === rotation
      ? { width: measuredDims.width, height: measuredDims.height }
      : { width: fallbackWidth, height: fallbackHeight };

  useEffect(() => {
    if (eager) {
      queueMicrotask(() => setVisible(true));
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      queueMicrotask(() => setVisible(true));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
        }
      },
      { rootMargin: '400px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [eager]);

  // Free backing GPU canvas buffer on unmount so 2,000+ page books keep flat memory usage
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, []);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    let cancelled = false;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled || !canvasRef.current) return;
        const baseRot = normalizeRotation(page.rotate || 0);
        const unrotatedVp = page.getViewport({ scale: 1, rotation: baseRot });
        if (unrotatedVp.width > 0 && unrotatedVp.height > 0) {
          onMeasureRef.current?.(pageNumber, {
            width: Math.round(unrotatedVp.width),
            height: Math.round(unrotatedVp.height),
          });
        }
        const pdfRot = normalizeRotation((page.rotate || 0) + rotation);
        const viewport = page.getViewport({ scale: zoom, rotation: pdfRot });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const w = Math.floor(viewport.width);
        const h = Math.floor(viewport.height);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        setMeasuredDims({ pageNumber, zoom, rotation, width: w, height: h });

        task = page.render({ canvasContext: ctx, viewport });
        await task.promise;
      })
      .catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
          return;
        }
      });

    return () => {
      cancelled = true;
      if (task) {
        try {
          task.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
    };
  }, [visible, pdfDoc, pageNumber, zoom, rotation]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    getLocalPageAnnotation(bookId, pageNumber)
      .then((doc) => {
        if (!active) return;
        setStrokes(doc?.strokes || []);
        setTextNotes(doc?.textNotes || []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [visible, bookId, pageNumber, annotationTick]);

  const filter = getTintFilter(tint);

  return (
    <div
      ref={containerRef}
      role="button"
      tabIndex={0}
      aria-label={`Activate folio ${pageNumber} for annotation`}
      data-page-surface={pageNumber}
      onClick={() => onSelect(pageNumber)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(pageNumber);
        }
      }}
      style={{
        width: dims.width,
        height: dims.height,
        filter: filter === 'none' ? undefined : filter,
      }}
      className="group relative shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#D4CCC0] bg-white shadow-[0_10px_30px_rgba(38,35,32,0.08)] transition-shadow hover:ring-2 hover:ring-[#1F3F36]/35 focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/50 dark:border-[#2E2A24] dark:hover:ring-[#C9A96E]/45"
    >
      <canvas ref={canvasRef} className="pointer-events-none block h-full w-full select-none" />

      {/* Read-only preview of saved marks on secondary pages */}
      {strokes.length > 0 && (
        <StrokeLayer
          strokes={strokes}
          width={dims.width}
          height={dims.height}
          rotation={rotation}
        />
      )}

      {textNotes.map((note) => {
        const pt = rotation === 0 ? { x: note.x, y: note.y } : rotatePointNorm({ x: note.x, y: note.y }, rotation);
        const fontPx = Math.max(10, (note.fontSize / 1000) * dims.width);
        return (
          <div
            key={note.id}
            style={{
              left: `${Math.min(0.88, Math.max(0, pt.x)) * 100}%`,
              top: `${Math.min(0.92, Math.max(0, pt.y)) * 100}%`,
              width: `${note.width * 100}%`,
              color: note.color,
              fontSize: fontPx,
            }}
            className={`pointer-events-none absolute overflow-hidden rounded-lg px-2 py-1.5 leading-snug whitespace-pre-wrap ${
              note.background === 'paper'
                ? 'border border-[#DDD6C9] bg-[#FCFBF8]/94'
                : note.background === 'tint'
                ? 'border border-[#DBC185] bg-[#FAF3DE]/94'
                : ''
            }`}
          >
            {note.text}
          </div>
        );
      })}

      {/* Subtle corner page indicator on secondary pages */}
      <span
        className={`pointer-events-none absolute right-2 bottom-2 rounded-md bg-[#262320]/70 px-1.5 py-0.5 font-mono text-[10px] text-[#FAF8F4] transition-opacity ${
          showPageBadge ? 'opacity-75 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        p. {pageNumber} · click to edit
      </span>
    </div>
  );
});
