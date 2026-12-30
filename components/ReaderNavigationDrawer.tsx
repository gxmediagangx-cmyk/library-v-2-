'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  ChevronDown,
  ChevronRight,
  Grid2x2,
  Highlighter,
  Layers,
  ListTree,
  RotateCcw,
  RotateCw,
  StickyNote,
  X,
} from 'lucide-react';
import { HIGHLIGHT_TAG_META, type HighlightTag, type StrokeAnnotation } from '@/lib/types';
import type { PageRotation, PdfOutlineNode, ReaderTint } from '@/lib/readerView';
import { getTintFilter, normalizeRotation } from '@/lib/readerView';
import type { PdfDocumentLike } from './PdfPageSurface';

export type DrawerTab = 'notes' | 'highlights' | 'outline' | 'thumbs' | 'index';

export interface DrawerHighlightItem {
  pageNumber: number;
  stroke: StrokeAnnotation;
}

interface ReaderNavigationDrawerProps {
  open?: boolean;
  drawerTab: DrawerTab;
  onSelectTab: (tab: DrawerTab) => void;
  onClose: () => void;
  pageNumber: number;
  pageCount: number;
  pageNote: string;
  saveLabel: string;
  onChangePageNote: (next: string) => void;
  bookmarks: number[];
  annotatedPages: number[];
  highlights: DrawerHighlightItem[];
  outline: PdfOutlineNode[];
  outlineLoading: boolean;
  pdfDoc: PdfDocumentLike | null;
  rotation: PageRotation;
  pageRotations?: Record<number, PageRotation>;
  onRotatePage?: (pageNum: number, delta: -90 | 90 | 180) => void;
  tint: ReaderTint;
  onJumpToPage: (page: number) => void;
}

function PdfThumbnailCard({
  pdfDoc,
  pageNum,
  active,
  bookmarked,
  annotated,
  rotation,
  hasOverride,
  onRotate,
  tint,
  onClick,
}: {
  pdfDoc: PdfDocumentLike;
  pageNum: number;
  active: boolean;
  bookmarked: boolean;
  annotated: boolean;
  rotation: PageRotation;
  hasOverride?: boolean;
  onRotate?: (delta: -90 | 90) => void;
  tint: ReaderTint;
  onClick: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      queueMicrotask(() => setVisible(true));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
        }
      },
      { rootMargin: '220px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    let cancelled = false;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;
    pdfDoc
      .getPage(pageNum)
      .then(async (page) => {
        if (cancelled || !canvasRef.current) return;
        const pdfRot = normalizeRotation((page.rotate || 0) + rotation);
        const baseVp = page.getViewport({ scale: 1, rotation: pdfRot });
        const targetW = 128;
        const scale = baseVp.width > 0 ? targetW / baseVp.width : 0.25;
        const vp = page.getViewport({ scale, rotation: pdfRot });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        task = page.render({ canvasContext: ctx, viewport: vp });
        await task.promise;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (task) {
        try {
          task.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [visible, pdfDoc, pageNum, rotation]);

  const filter = getTintFilter(tint);

  return (
    <div
      ref={ref}
      className={`group relative flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-all ${
        active
          ? 'border-[#1F3F36] bg-[#1F3F36]/8 ring-1 ring-[#1F3F36]/30 dark:border-[#C9A96E] dark:bg-[#C9A96E]/10 dark:ring-[#C9A96E]/35'
          : 'border-[#E5DFD4] bg-[#FFFFFF] hover:border-[#B4955F] dark:border-[#2C2822] dark:bg-[#131210] dark:hover:border-[#C9A96E]/60'
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-md border border-[#E2DCD0] bg-white dark:border-[#2A2620]"
      >
        <canvas
          ref={canvasRef}
          style={{ filter: filter === 'none' ? undefined : filter }}
          className="h-full w-full object-contain"
        />
        {(bookmarked || annotated || hasOverride) && (
          <div className="absolute top-1 right-1 flex items-center gap-1">
            {hasOverride && (
              <span
                className="rounded bg-[#1F3F36]/85 px-1 py-0.5 font-mono text-[8.5px] leading-none text-[#FAF8F4] dark:bg-[#C9A96E]/90 dark:text-[#131210]"
                title={`Rotated ${rotation}°`}
              >
                {rotation}°
              </span>
            )}
            {bookmarked && <span className="h-2 w-2 rounded-full bg-[#B4955F]" title="Bookmarked" />}
            {annotated && <span className="h-2 w-2 rounded-full bg-[#1F3F36]" title="Annotated" />}
          </div>
        )}
      </button>
      <div className="flex w-full items-center justify-between gap-1 px-0.5">
        <button
          type="button"
          onClick={onClick}
          className="font-mono text-[10px] text-[#615A52] tabular-nums hover:text-[#1F3F36] dark:text-[#AEA69A] dark:hover:text-[#C9A96E]"
        >
          {pageNum.toLocaleString('en-US')}
        </button>
        {onRotate && (
          <div className="flex items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              aria-label={`Rotate page ${pageNum} left`}
              title={`Rotate page ${pageNum} left 90°`}
              onClick={(e) => {
                e.stopPropagation();
                onRotate(-90);
              }}
              className="rounded p-0.5 text-[#615A52] hover:bg-[#ECE7DD] hover:text-[#1F3F36] dark:text-[#AEA69A] dark:hover:bg-[#2A2620] dark:hover:text-[#C9A96E]"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label={`Rotate page ${pageNum} right`}
              title={`Rotate page ${pageNum} right 90°`}
              onClick={(e) => {
                e.stopPropagation();
                onRotate(90);
              }}
              className="rounded p-0.5 text-[#615A52] hover:bg-[#ECE7DD] hover:text-[#1F3F36] dark:text-[#AEA69A] dark:hover:bg-[#2A2620] dark:hover:text-[#C9A96E]"
            >
              <RotateCw className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function OutlineBranch({
  node,
  depth,
  activePage,
  onJumpToPage,
}: {
  node: PdfOutlineNode;
  depth: number;
  activePage: number;
  onJumpToPage: (page: number) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = node.children.length > 0;
  const isCurrent = node.pageNumber !== null && node.pageNumber === activePage;

  return (
    <li>
      <div
        className={`flex items-start gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
          isCurrent
            ? 'bg-[#1F3F36]/10 font-medium text-[#1F3F36] dark:bg-[#C9A96E]/15 dark:text-[#C9A96E]'
            : 'text-[#3B3631] hover:bg-[#F2EFE8] dark:text-[#D9D2C7] dark:hover:bg-[#24211C]'
        }`}
        style={{ paddingLeft: `${8 + Math.min(depth, 4) * 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={expanded ? 'Collapse section' : 'Expand section'}
            onClick={() => setExpanded((v) => !v)}
            className="mt-0.5 shrink-0 rounded p-0.5 text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F]"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="mt-0.5 inline-block h-4 w-4 shrink-0" />
        )}
        <button
          type="button"
          disabled={node.pageNumber === null}
          onClick={() => {
            if (node.pageNumber !== null) onJumpToPage(node.pageNumber);
          }}
          className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left disabled:opacity-60"
        >
          <span className="leading-snug break-words">{node.title || 'Untitled section'}</span>
          {node.pageNumber !== null && (
            <span className="shrink-0 font-mono text-[10px] text-[#8E7043] tabular-nums dark:text-[#C9A96E]">
              {node.pageNumber.toLocaleString('en-US')}
            </span>
          )}
        </button>
      </div>
      {hasChildren && expanded && (
        <ul className="space-y-0.5">
          {node.children.map((child, idx) => (
            <OutlineBranch
              key={`${depth}-${idx}-${child.title}`}
              node={child}
              depth={depth + 1}
              activePage={activePage}
              onJumpToPage={onJumpToPage}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ReaderNavigationDrawer(props: ReaderNavigationDrawerProps) {
  const { open = true, onClose } = props;
  const prefersReducedMotion = usePrefersReducedMotion();
  const [isOverlay, setIsOverlay] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsOverlay(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const panelDuration = prefersReducedMotion ? 0 : 0.18;
  const backdropDuration = prefersReducedMotion ? 0 : 0.15;
  const ease = [0.22, 1, 0.36, 1] as const;

  return (
    <AnimatePresence initial={false}>
      {open && (
        <React.Fragment key="reader-drawer-layer">
          <motion.div
            key="reader-drawer-backdrop"
            aria-hidden="true"
            onClick={onClose}
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: backdropDuration, ease }}
            className="absolute inset-0 z-30 bg-[#1B1917]/35 lg:hidden"
          />
          <motion.aside
            key="reader-drawer-panel"
            id="reader-navigation-drawer"
            aria-label="Reader navigation drawer"
            initial={prefersReducedMotion ? false : isOverlay ? { x: '100%' } : { opacity: 0, x: 12 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={
              prefersReducedMotion
                ? undefined
                : isOverlay
                ? { x: '100%', pointerEvents: 'none' }
                : { opacity: 0, x: 12, pointerEvents: 'none' }
            }
            transition={{ duration: panelDuration, ease }}
            className="absolute inset-y-0 right-0 z-40 flex w-[min(352px,92vw)] shrink-0 flex-col border-l border-[#E2DCD0] bg-[#FCFBF8] shadow-[-10px_0_32px_rgba(38,35,32,0.08)] lg:static lg:z-auto lg:w-[360px] dark:border-[#28241F] dark:bg-[#191714]"
          >
            <ReaderNavigationDrawerBody {...props} />
          </motion.aside>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
}

function ReaderNavigationDrawerBody({
  drawerTab,
  onSelectTab,
  onClose,
  pageNumber,
  pageCount,
  pageNote,
  saveLabel,
  onChangePageNote,
  bookmarks,
  annotatedPages,
  highlights,
  outline,
  outlineLoading,
  pdfDoc,
  rotation,
  pageRotations,
  onRotatePage,
  tint,
  onJumpToPage,
}: ReaderNavigationDrawerProps) {
  const [hlColorFilter, setHlColorFilter] = useState<string | null>(null);
  const [hlTagFilter, setHlTagFilter] = useState<HighlightTag | null>(null);

  const usedHighlightColors = Array.from(
    new Set(highlights.map((h) => h.stroke.color.toLowerCase()))
  );
  const filteredHighlights = highlights.filter((h) => {
    if (hlColorFilter && h.stroke.color.toLowerCase() !== hlColorFilter) return false;
    if (hlTagFilter && h.stroke.highlightTag !== hlTagFilter) return false;
    return true;
  });

  // Show a bounded thumbnail range centered around current page so 2,000-page PDFs stay instant
  const thumbWindowSize = 24;
  const currentBucketStart =
    Math.max(1, Math.floor((pageNumber - 1) / thumbWindowSize) * thumbWindowSize + 1);
  const [thumbNav, setThumbNav] = useState<{ forBucket: number; start: number }>({
    forBucket: currentBucketStart,
    start: currentBucketStart,
  });
  const thumbWindowStart =
    thumbNav.forBucket === currentBucketStart ? thumbNav.start : currentBucketStart;

  const thumbPages: number[] = [];
  const end = Math.min(pageCount, thumbWindowStart + thumbWindowSize - 1);
  for (let p = thumbWindowStart; p <= end; p++) {
    thumbPages.push(p);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-1.5 border-b border-[#ECE7DD] px-2.5 py-2.5 dark:border-[#28241F]">
        <div
          role="tablist"
          aria-label="Reader drawer sections"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-0.5 dark:border-[#2E2A24] dark:bg-[#131210]"
        >
          {(
            [
              { id: 'notes', label: 'Notes', icon: StickyNote },
              { id: 'highlights', label: 'Marks', icon: Highlighter },
              { id: 'outline', label: 'TOC', icon: ListTree },
              { id: 'thumbs', label: 'Pages', icon: Grid2x2 },
              { id: 'index', label: 'Index', icon: Layers },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={drawerTab === id}
              data-testid={`drawer-tab-${id}`}
              onClick={() => onSelectTab(id)}
              className={`inline-flex flex-1 shrink-0 items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[10.5px] font-medium transition-all whitespace-nowrap ${
                drawerTab === id
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F]'
              }`}
            >
              <Icon className="h-3 w-3 shrink-0" />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Close side drawer"
          onClick={onClose}
          className="shrink-0 rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {drawerTab === 'notes' && (
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-center justify-between text-xs text-[#736C62] dark:text-[#A39B8F]">
            <span className="font-serif text-base italic text-[#262320] dark:text-[#F2EFE7]">
              Notes · Folio {pageNumber.toLocaleString('en-US')}
            </span>
            <span className="font-mono text-[11px]">{saveLabel}</span>
          </div>
          <textarea
            value={pageNote}
            onChange={(e) => onChangePageNote(e.target.value)}
            placeholder="Write commentary, definitions, or questions for this page. Saved automatically as you type..."
            className="mt-3 flex-1 resize-none rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-3.5 text-sm leading-relaxed text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
          />
        </div>
      )}

      {drawerTab === 'highlights' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b border-[#ECE7DD] px-3.5 py-2.5 dark:border-[#28241F]">
            <div className="flex items-center justify-between text-[11px] text-[#736C62] dark:text-[#A39B8F]">
              <span className="font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Highlights ({filteredHighlights.length})
              </span>
              {(hlColorFilter || hlTagFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setHlColorFilter(null);
                    setHlTagFilter(null);
                  }}
                  className="text-[10px] underline hover:text-[#262320] dark:hover:text-[#F2EFE7]"
                >
                  Clear
                </button>
              )}
            </div>

            {usedHighlightColors.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {usedHighlightColors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Filter highlights by ${c}`}
                    onClick={() => setHlColorFilter((prev) => (prev === c ? null : c))}
                    className={`h-4.5 w-4.5 rounded-full transition-transform ${
                      hlColorFilter === c
                        ? 'scale-110 ring-2 ring-[#262320] ring-offset-1 ring-offset-[#FCFBF8] dark:ring-[#C9A96E] dark:ring-offset-[#191714]'
                        : 'border border-black/15'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-1">
              {HIGHLIGHT_TAG_META.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setHlTagFilter((prev) => (prev === t.id ? null : t.id))}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    hlTagFilter === t.id
                      ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'border-[#DDD6C9] bg-[#FFFFFF] text-[#615A52] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#AEA69A]'
                  }`}
                >
                  {t.short}
                </button>
              ))}
            </div>
          </div>

          <div className="study-scroll flex-1 space-y-2 overflow-y-auto p-3.5">
            {filteredHighlights.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <Highlighter className="mx-auto h-6 w-6 text-[#A39B8F]" />
                <p className="mt-2 font-serif text-sm text-[#262320] dark:text-[#F2EFE7]">
                  {highlights.length === 0 ? 'No highlights yet' : 'No matching highlights'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#736C62] dark:text-[#A39B8F]">
                  {highlights.length === 0
                    ? 'Use Snap to text to capture quotes automatically across single or multiple lines.'
                    : 'Clear filters to view every highlight in this volume.'}
                </p>
              </div>
            ) : (
              filteredHighlights.map((item) => {
                const tagMeta = item.stroke.highlightTag
                  ? HIGHLIGHT_TAG_META.find((t) => t.id === item.stroke.highlightTag)
                  : null;
                const styleLabel = item.stroke.markupStyle || 'highlight';
                return (
                  <button
                    key={`${item.pageNumber}-${item.stroke.id}`}
                    type="button"
                    onClick={() => onJumpToPage(item.pageNumber)}
                    className="block w-full rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-2.5 text-left transition-colors hover:border-[#B4955F] dark:border-[#2E2A24] dark:bg-[#131210] dark:hover:border-[#C9A96E]/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-black/15"
                          style={{ backgroundColor: item.stroke.color }}
                        />
                        <span className="text-[10px] font-medium capitalize text-[#615A52] dark:text-[#AEA69A]">
                          {styleLabel === 'doubleUnderline' ? 'Double line' : styleLabel}
                        </span>
                        {tagMeta && (
                          <span className="rounded bg-[#F2EFE8] px-1.5 py-0.5 text-[9px] font-medium text-[#1F3F36] dark:bg-[#24211C] dark:text-[#C9A96E]">
                            {tagMeta.label}
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[10px] text-[#8E7043] tabular-nums dark:text-[#C9A96E]">
                        p. {item.pageNumber.toLocaleString('en-US')}
                      </span>
                    </div>
                    {item.stroke.quote ? (
                      <p
                        className="mt-1.5 line-clamp-3 border-l-2 pl-2 text-xs leading-snug italic text-[#3B3631] dark:text-[#D9D2C7]"
                        style={{ borderColor: item.stroke.color }}
                      >
                        &ldquo;{item.stroke.quote}&rdquo;
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-[#736C62] dark:text-[#A39B8F]">
                        {styleLabel === 'area' ? 'Area box highlight' : 'Freehand mark'}
                      </p>
                    )}
                    {item.stroke.comment && (
                      <p className="mt-1.5 line-clamp-2 text-[11px] text-[#1F3F36] dark:text-[#C9A96E]">
                        Note: {item.stroke.comment}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {drawerTab === 'outline' && (
        <div className="study-scroll flex-1 overflow-y-auto p-3.5">
          {outlineLoading ? (
            <p className="px-2 py-6 text-center text-xs text-[#736C62] dark:text-[#A39B8F]">
              Reading table of contents...
            </p>
          ) : outline.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <ListTree className="mx-auto h-6 w-6 text-[#A39B8F]" />
              <p className="mt-2 font-serif text-sm text-[#262320] dark:text-[#F2EFE7]">
                No embedded chapters
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#736C62] dark:text-[#A39B8F]">
                This PDF doesn&apos;t include a built-in Table of Contents. Use the Pages tab or
                Bookmarks to jump quickly.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {outline.map((node, idx) => (
                <OutlineBranch
                  key={`${idx}-${node.title}`}
                  node={node}
                  depth={0}
                  activePage={pageNumber}
                  onJumpToPage={onJumpToPage}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {drawerTab === 'thumbs' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          {pageCount > thumbWindowSize && (
            <div className="flex items-center justify-between border-b border-[#ECE7DD] px-3 py-2 text-[11px] text-[#615A52] dark:border-[#28241F] dark:text-[#AEA69A]">
              <button
                type="button"
                disabled={thumbWindowStart <= 1}
                onClick={() =>
                  setThumbNav({
                    forBucket: currentBucketStart,
                    start: Math.max(1, thumbWindowStart - thumbWindowSize),
                  })
                }
                className="rounded-md border border-[#DDD6C9] px-2 py-0.5 hover:border-[#1F3F36] disabled:opacity-35 dark:border-[#2E2A24]"
              >
                Prev {thumbWindowSize}
              </button>
              <span className="font-mono tabular-nums">
                {thumbWindowStart.toLocaleString('en-US')}–{end.toLocaleString('en-US')}
              </span>
              <button
                type="button"
                disabled={end >= pageCount}
                onClick={() =>
                  setThumbNav({
                    forBucket: currentBucketStart,
                    start: Math.min(pageCount, thumbWindowStart + thumbWindowSize),
                  })
                }
                className="rounded-md border border-[#DDD6C9] px-2 py-0.5 hover:border-[#1F3F36] disabled:opacity-35 dark:border-[#2E2A24]"
              >
                Next {thumbWindowSize}
              </button>
            </div>
          )}
          <div className="study-scroll grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto p-3.5 content-start">
            {pdfDoc &&
              thumbPages.map((p) => {
                const override = pageRotations?.[p];
                const effectiveRot = normalizeRotation(override !== undefined ? override : rotation);
                return (
                  <PdfThumbnailCard
                    key={p}
                    pdfDoc={pdfDoc}
                    pageNum={p}
                    active={p === pageNumber}
                    bookmarked={bookmarks.includes(p)}
                    annotated={annotatedPages.includes(p)}
                    rotation={effectiveRot}
                    hasOverride={override !== undefined && override !== rotation}
                    onRotate={onRotatePage ? (delta) => onRotatePage(p, delta) : undefined}
                    tint={tint}
                    onClick={() => onJumpToPage(p)}
                  />
                );
              })}
          </div>
        </div>
      )}

      {drawerTab === 'index' && (
        <div className="study-scroll flex-1 space-y-6 overflow-y-auto p-5">
          <div>
            <h3 className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Bookmarked folios
            </h3>
            {bookmarks.length === 0 ? (
              <p className="mt-2 text-xs text-[#736C62] dark:text-[#A39B8F]">
                No bookmarks yet. Click the ribbon icon above to keep your place.
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {bookmarks.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onJumpToPage(p)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                      p === pageNumber
                        ? 'border-[#B4955F]/60 bg-[#9A7B4F]/15 text-[#8E7043] dark:border-[#C9A96E] dark:text-[#C9A96E]'
                        : 'border-[#DDD6C9] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:text-[#C4BCB0]'
                    }`}
                  >
                    p. {p.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Annotated folios
            </h3>
            {annotatedPages.length === 0 ? (
              <p className="mt-2 text-xs text-[#736C62] dark:text-[#A39B8F]">
                Pages containing highlights, ink, or notes appear here automatically.
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {annotatedPages.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onJumpToPage(p)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                      p === pageNumber
                        ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border-[#DDD6C9] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:text-[#C4BCB0]'
                    }`}
                  >
                    p. {p.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
