'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Download,
  FileStack,
  FileText,
  Layers,
  Loader2,
  NotebookPen,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildReplacedExportRecord,
  compareExportPreflight,
  computeNextVersionNumber,
  createSavedExportRecord,
  formatExportBytes,
  isSaveFilePickerSupported,
  trySavePdfWithFilePicker,
} from '@/lib/exportVault';
import { getSavedExportsForBook, putSavedExport } from '@/lib/localDb';
import {
  DEFAULT_EXPORT_CONTENT_TOGGLES,
  exportBookAsAnnotatedPdf,
  previewBookExportSummary,
  triggerBrowserPdfDownload,
  type PdfExportContentToggles,
  type PdfExportLayoutMode,
  type PdfExportProgress,
  type PdfExportResult,
  type PdfExportScope,
  type PdfExportSummaryPreview,
} from '@/lib/pdfExport';
import type { BookMetaRecord, SavedExportRecord } from '@/lib/types';

const EXPORT_PREFS_STORAGE_KEY = 'the-library:export-prefs-v1';

interface SavedExportPrefs {
  layoutMode: PdfExportLayoutMode;
  scope: PdfExportScope;
  toggles: PdfExportContentToggles;
}

function loadExportPrefs(): SavedExportPrefs {
  if (typeof window === 'undefined') {
    return {
      layoutMode: 'interleaved',
      scope: 'full',
      toggles: { ...DEFAULT_EXPORT_CONTENT_TOGGLES },
    };
  }
  try {
    const raw = window.localStorage.getItem(EXPORT_PREFS_STORAGE_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as Partial<SavedExportPrefs>;
    const validModes: PdfExportLayoutMode[] = ['interleaved', 'separate', 'notes-only', 'appendix'];
    const validScopes: PdfExportScope[] = ['full', 'annotated-only', 'range'];
    return {
      layoutMode:
        parsed.layoutMode && validModes.includes(parsed.layoutMode)
          ? parsed.layoutMode
          : 'interleaved',
      scope: parsed.scope && validScopes.includes(parsed.scope) ? parsed.scope : 'full',
      toggles: {
        ...DEFAULT_EXPORT_CONTENT_TOGGLES,
        ...(parsed.toggles || {}),
      },
    };
  } catch {
    return {
      layoutMode: 'interleaved',
      scope: 'full',
      toggles: { ...DEFAULT_EXPORT_CONTENT_TOGGLES },
    };
  }
}

function saveExportPrefs(prefs: SavedExportPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPORT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

interface ExportPdfModalProps {
  book: BookMetaRecord | null;
  onBeforeExport?: () => Promise<void>;
  onOpenVault?: () => void;
  onClose: () => void;
}

const LAYOUT_OPTIONS: Array<{
  id: PdfExportLayoutMode;
  title: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'interleaved',
    title: 'All-in-One (Interleaved)',
    desc: 'Each page’s solving sheets and notes appear right after that book page.',
    icon: Layers,
  },
  {
    id: 'separate',
    title: 'Two Separate PDFs',
    desc: 'Clean annotated book PDF plus a standalone Study Notes PDF with an index.',
    icon: FileStack,
  },
  {
    id: 'notes-only',
    title: 'Notes & Solving Packet',
    desc: 'Only your solving sheets, margins, pins, notes, and highlight digest.',
    icon: NotebookPen,
  },
  {
    id: 'appendix',
    title: 'Book + Appendix at End',
    desc: 'Book pages stay uninterrupted, with all study sheets grouped at the back.',
    icon: BookOpen,
  },
];

const TOGGLE_META: Array<{
  key: keyof PdfExportContentToggles;
  label: string;
  countKey?: keyof PdfExportSummaryPreview;
}> = [
  { key: 'includeInkAndHighlights', label: 'Ink & highlights', countKey: 'inkAndHighlightCount' },
  { key: 'includeTextCards', label: 'Text cards', countKey: 'textCardCount' },
  { key: 'includeSolvingSheets', label: 'Solving sheets', countKey: 'solvingSheetCount' },
  { key: 'includeMargins', label: 'Side margins', countKey: 'marginSheetCount' },
  { key: 'includeStickyPins', label: 'Sticky pin sheets', countKey: 'stickyPinCount' },
  { key: 'includePageNotes', label: 'Page summary notes', countKey: 'pageNoteCount' },
  { key: 'includeHighlightDigest', label: 'Highlight digest', countKey: 'highlightDigestCount' },
];

export function ExportPdfModal({
  book,
  onBeforeExport,
  onOpenVault,
  onClose,
}: ExportPdfModalProps) {
  const initialPrefs = useMemo(() => loadExportPrefs(), []);
  const [layoutMode, setLayoutMode] = useState<PdfExportLayoutMode>(initialPrefs.layoutMode);
  const [scope, setScope] = useState<PdfExportScope>(initialPrefs.scope);
  const [rangeState, setRangeState] = useState<{ bookId: string; start: number; end: number }>(() => ({
    bookId: book?.id || '',
    start: 1,
    end: Math.max(1, book?.pageCount || 1),
  }));
  const [toggles, setToggles] = useState<PdfExportContentToggles>(initialPrefs.toggles);
  const [preview, setPreview] = useState<PdfExportSummaryPreview | null>(null);
  const [savedExports, setSavedExports] = useState<SavedExportRecord[]>([]);
  const [destinationMode, setDestinationMode] = useState<'new' | 'replace'>('new');
  const [replaceTargetId, setReplaceTargetId] = useState<string>('');
  const [confirmDataDrop, setConfirmDataDrop] = useState(false);
  const [useFilePicker, setUseFilePicker] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<PdfExportProgress | null>(null);
  const [result, setResult] = useState<PdfExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filePickerSupported = useMemo(() => isSaveFilePickerSupported(), []);

  const maxPage = Math.max(1, book?.pageCount || 1);
  const rangeStart =
    book && rangeState.bookId === book.id
      ? Math.max(1, Math.min(maxPage, rangeState.start))
      : 1;
  const rangeEnd =
    book && rangeState.bookId === book.id
      ? Math.max(rangeStart, Math.min(maxPage, rangeState.end))
      : maxPage;

  useEffect(() => {
    saveExportPrefs({ layoutMode, scope, toggles });
  }, [layoutMode, scope, toggles]);

  useEffect(() => {
    if (!book) return;
    let active = true;
    getSavedExportsForBook(book.id)
      .then((rows) => {
        if (!active) return;
        setSavedExports(rows);
        setReplaceTargetId((prev) =>
          prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id || ''
        );
      })
      .catch(() => {
        if (active) setSavedExports([]);
      });
    return () => {
      active = false;
    };
  }, [book]);

  useEffect(() => {
    if (!book) return;
    let active = true;
    previewBookExportSummary(book, scope, rangeStart, rangeEnd, toggles)
      .then((summary) => {
        if (active) setPreview(summary);
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, [book, scope, rangeStart, rangeEnd, toggles]);

  useEffect(() => {
    if (!book) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [book, exporting, onClose]);

  const replaceTarget =
    destinationMode === 'replace'
      ? savedExports.find((r) => r.id === replaceTargetId) || null
      : null;

  const preflight = useMemo(() => {
    if (!replaceTarget || !preview) return null;
    return compareExportPreflight(
      {
        annotatedSourcePages: replaceTarget.stats.annotatedSourcePages,
        solvingSheetsAdded: replaceTarget.stats.solvingSheetsAdded,
        totalStrokes: replaceTarget.stats.totalStrokes,
        totalNotes: replaceTarget.stats.totalNotes,
      },
      {
        annotatedSourcePages: preview.annotatedPageCount,
        solvingSheetsAdded: toggles.includeSolvingSheets ? preview.solvingSheetCount : 0,
        totalStrokes: preview.estimatedTotalStrokes,
        totalNotes: preview.estimatedTotalNotes,
      }
    );
  }, [replaceTarget, preview, toggles]);

  if (!book) return null;

  const pct =
    progress && progress.totalPages > 0
      ? Math.min(100, Math.round((progress.currentPage / progress.totalPages) * 100))
      : 0;

  const toggleItem = (key: keyof PdfExportContentToggles) => {
    setToggles((prev) => ({ ...prev, [key]: !prev[key] }));
    setResult(null);
  };

  const handleStartExport = async () => {
    setError(null);
    setResult(null);
    setSavedNotice(null);
    setExporting(true);
    setProgress({
      phase: 'loading',
      currentPage: 0,
      totalPages: maxPage,
      message: 'Preparing saved notes and solving sheets...',
    });

    try {
      if (onBeforeExport) {
        await onBeforeExport();
      }
      const res = await exportBookAsAnnotatedPdf(
        book,
        {
          layoutMode,
          scope,
          rangeStart,
          rangeEnd,
          toggles,
        },
        (p) => setProgress(p)
      );

      // Persist snapshot safely into the local Saved Exports Vault
      const payload = {
        bookId: book.id,
        bookTitle: book.title,
        filename: res.filename,
        exportMode: res.layoutMode,
        scopeSummary: res.scopeSummary,
        toggles: { ...toggles },
        stats: res.stats,
        blob: res.blob,
        companionBlob: res.companionBlob,
        companionFilename: res.companionFilename,
      };

      let finalRecord: SavedExportRecord | null = null;
      let vaultMessage = '';
      try {
        if (destinationMode === 'replace' && replaceTarget) {
          const finalCheck = compareExportPreflight(replaceTarget.stats, res.stats);
          if (finalCheck.hasDataDrop && !confirmDataDrop) {
            const nextVer = computeNextVersionNumber(savedExports);
            finalRecord = createSavedExportRecord(
              `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              payload,
              nextVer
            );
            vaultMessage = `Saved safely as new copy (${finalRecord.filename}) because counts were lower than "${replaceTarget.filename}".`;
          } else {
            finalRecord = buildReplacedExportRecord(replaceTarget, payload);
            vaultMessage = `Updated "${finalRecord.filename}". Previous version kept as a recovery backup.`;
          }
        } else {
          const nextVer = computeNextVersionNumber(savedExports);
          finalRecord = createSavedExportRecord(
            `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            payload,
            nextVer
          );
          vaultMessage = `Saved copy "${finalRecord.filename}" in your app vault.`;
        }
        await putSavedExport(finalRecord);
        const refreshed = await getSavedExportsForBook(book.id);
        setSavedExports(refreshed);
        setReplaceTargetId(finalRecord.id);
        setSavedNotice(vaultMessage);
      } catch {
        setSavedNotice('Downloaded PDF, though device storage could not save an extra vault copy.');
      }

      const outFilename = finalRecord ? finalRecord.filename : res.filename;
      const outCompanionName = finalRecord ? finalRecord.companionFilename : res.companionFilename;
      setResult({
        ...res,
        filename: outFilename,
        companionFilename: outCompanionName,
      });

      let primaryDownloadCancelled = false;
      if (useFilePicker && filePickerSupported) {
        const picked = await trySavePdfWithFilePicker(res.blob, outFilename);
        if (picked === 'unsupported') {
          triggerBrowserPdfDownload(res.blob, outFilename);
        } else if (picked === 'cancelled') {
          primaryDownloadCancelled = true;
          setSavedNotice(
            (prev) => `${prev ? `${prev} ` : ''}File picker cancelled — use the download button below whenever ready.`
          );
        }
      } else {
        triggerBrowserPdfDownload(res.blob, outFilename);
      }

      if (!primaryDownloadCancelled && res.companionBlob && outCompanionName) {
        const companionBlob = res.companionBlob;
        setTimeout(() => {
          triggerBrowserPdfDownload(companionBlob, outCompanionName);
        }, 500);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not export this PDF right now. Your saved annotations remain untouched.'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#262320]/45 p-3 sm:p-4 backdrop-blur-[2px] dark:bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Export study PDF"
      data-testid="export-pdf-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] shadow-[0_24px_60px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#191714]">
        <div className="flex items-start justify-between gap-4 border-b border-[#ECE7DD] px-5 py-4 sm:px-6 dark:border-[#28241F]">
          <div className="min-w-0">
            <h2 className="font-serif text-xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              Export Study PDF
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#736C62] dark:text-[#A39B8F]">
              {book.title} · {maxPage} pages
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenVault && (
              <button
                type="button"
                onClick={onOpenVault}
                disabled={exporting}
                data-testid="open-saved-exports-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6C9] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#4A443C] transition-colors hover:border-[#1F3F36] disabled:opacity-40 dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#D5CEC2]"
              >
                <Archive className="h-3.5 w-3.5" />
                Saved ({savedExports.length})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              aria-label="Close export modal"
              className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] disabled:opacity-40 dark:text-[#A39B8F] dark:hover:bg-[#24211C]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
          {/* 1. Layout Mode */}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#736C62] dark:text-[#A39B8F]">
              How to arrange notes &amp; solving sheets
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {LAYOUT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = layoutMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => {
                      setLayoutMode(opt.id);
                      setResult(null);
                    }}
                    data-testid={`export-mode-${opt.id}`}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-[#1F3F36] bg-[#1F3F36]/5 ring-1 ring-[#1F3F36]/20 dark:border-[#C9A96E] dark:bg-[#C9A96E]/10 dark:ring-[#C9A96E]/25'
                        : 'border-[#E2DCD0] bg-[#FFFFFF] hover:border-[#B8B0A2] dark:border-[#2C2822] dark:bg-[#201D19]'
                    }`}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#262320] dark:text-[#F2EFE7]">
                        {opt.title}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[#736C62] dark:text-[#A39B8F]">
                        {opt.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Page Scope */}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#736C62] dark:text-[#A39B8F]">
              Page scope
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'full', label: `Full book (${maxPage} pp.)` },
                  { id: 'annotated-only', label: 'Annotated pages only' },
                  { id: 'range', label: 'Custom range' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={exporting}
                  onClick={() => {
                    setScope(s.id);
                    setResult(null);
                  }}
                  data-testid={`export-scope-${s.id}`}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === s.id
                      ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'border-[#E2DCD0] bg-[#FFFFFF] text-[#4A443C] hover:border-[#B8B0A2] dark:border-[#2C2822] dark:bg-[#201D19] dark:text-[#D5CEC2]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {scope === 'range' && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-2.5 text-xs dark:border-[#2C2822] dark:bg-[#211E1A]">
                <label className="flex items-center gap-1.5 text-[#4A443C] dark:text-[#D5CEC2]">
                  <span>From page</span>
                  <input
                    type="number"
                    min={1}
                    max={maxPage}
                    value={rangeStart}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(maxPage, Number(e.target.value) || 1));
                      setRangeState({
                        bookId: book.id,
                        start: val,
                        end: Math.max(val, rangeEnd),
                      });
                      setResult(null);
                    }}
                    className="w-16 rounded-md border border-[#D4CCC0] bg-[#FFFFFF] px-2 py-1 font-mono text-xs text-[#262320] dark:border-[#3A352D] dark:bg-[#191714] dark:text-[#F2EFE7]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[#4A443C] dark:text-[#D5CEC2]">
                  <span>to</span>
                  <input
                    type="number"
                    min={rangeStart}
                    max={maxPage}
                    value={rangeEnd}
                    onChange={(e) => {
                      const val = Math.max(rangeStart, Math.min(maxPage, Number(e.target.value) || rangeStart));
                      setRangeState({
                        bookId: book.id,
                        start: rangeStart,
                        end: val,
                      });
                      setResult(null);
                    }}
                    className="w-16 rounded-md border border-[#D4CCC0] bg-[#FFFFFF] px-2 py-1 font-mono text-xs text-[#262320] dark:border-[#3A352D] dark:bg-[#191714] dark:text-[#F2EFE7]"
                  />
                </label>
                <span className="ml-auto font-mono text-[11px] text-[#736C62] dark:text-[#A39B8F]">
                  {rangeEnd - rangeStart + 1} source page{rangeEnd - rangeStart === 0 ? '' : 's'}
                </span>
              </div>
            )}
          </div>

          {/* 3. Content Toggles */}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#736C62] dark:text-[#A39B8F]">
              Include in export
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {TOGGLE_META.map((item) => {
                const checked = toggles[item.key];
                const count = item.countKey && preview ? preview[item.countKey] : null;
                return (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#E7E1D6] bg-[#FFFFFF] px-3 py-2 text-xs transition-colors hover:border-[#C9C1B4] dark:border-[#2C2822] dark:bg-[#201D19]"
                  >
                    <span className="flex items-center gap-2 text-[#262320] dark:text-[#F2EFE7]">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={exporting}
                        onChange={() => toggleItem(item.key)}
                        className="h-3.5 w-3.5 rounded border-[#B8B0A2] accent-[#1F3F36] dark:accent-[#C9A96E]"
                      />
                      <span>{item.label}</span>
                    </span>
                    {count !== null && (
                      <span className="font-mono text-[11px] tabular-nums text-[#736C62] dark:text-[#A39B8F]">
                        {count}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Live Summary Strip */}
          {preview && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] px-3.5 py-2.5 text-[11px] text-[#4A443C] dark:border-[#2C2822] dark:bg-[#211E1A] dark:text-[#C8C0B4]">
              <span>
                <strong className="font-mono font-semibold text-[#262320] dark:text-[#F2EFE7]">
                  {preview.annotatedPageCount}
                </strong>{' '}
                annotated page{preview.annotatedPageCount === 1 ? '' : 's'}
              </span>
              <span>
                <strong className="font-mono font-semibold text-[#262320] dark:text-[#F2EFE7]">
                  {preview.solvingSheetCount}
                </strong>{' '}
                solving sheet{preview.solvingSheetCount === 1 ? '' : 's'}
              </span>
              <span>
                <strong className="font-mono font-semibold text-[#262320] dark:text-[#F2EFE7]">
                  {preview.estimatedCompanionPages}
                </strong>{' '}
                companion page{preview.estimatedCompanionPages === 1 ? '' : 's'} est.
              </span>
              {toggles.includeHighlightDigest && preview.highlightDigestCount > 0 && (
                <span>
                  <strong className="font-mono font-semibold text-[#262320] dark:text-[#F2EFE7]">
                    {preview.highlightDigestCount}
                  </strong>{' '}
                  quote{preview.highlightDigestCount === 1 ? '' : 's'} in digest
                </span>
              )}
            </div>
          )}

          {/* 4. Save Destination & Preflight Safety */}
          <div className="rounded-xl border border-[#E2DCD0] bg-[#FAF8F4] p-3.5 dark:border-[#2C2822] dark:bg-[#1E1B17]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#736C62] dark:text-[#A39B8F]">
                Save destination
              </span>
              {savedExports.length > 0 && (
                <span className="font-mono text-[10px] text-[#736C62] dark:text-[#A39B8F]">
                  {savedExports.length} saved cop{savedExports.length === 1 ? 'y' : 'ies'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  setDestinationMode('new');
                  setConfirmDataDrop(false);
                }}
                data-testid="export-dest-new"
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  destinationMode === 'new'
                    ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'border-[#E2DCD0] bg-[#FFFFFF] text-[#4A443C] dark:border-[#2C2822] dark:bg-[#24211C] dark:text-[#D5CEC2]'
                }`}
              >
                Save as new copy (Recommended)
              </button>
              <button
                type="button"
                disabled={exporting || savedExports.length === 0}
                onClick={() => {
                  setDestinationMode('replace');
                  setConfirmDataDrop(false);
                }}
                data-testid="export-dest-replace"
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  destinationMode === 'replace'
                    ? 'border-[#8C6D3F] bg-[#8C6D3F] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'border-[#E2DCD0] bg-[#FFFFFF] text-[#4A443C] dark:border-[#2C2822] dark:bg-[#24211C] dark:text-[#D5CEC2]'
                }`}
              >
                Replace existing copy
              </button>
            </div>

            {destinationMode === 'replace' && savedExports.length > 0 && (
              <div className="mt-2.5 space-y-2">
                <select
                  value={replaceTargetId}
                  onChange={(e) => {
                    setReplaceTargetId(e.target.value);
                    setConfirmDataDrop(false);
                  }}
                  aria-label="Select saved export to replace"
                  className="w-full rounded-lg border border-[#D4CCC0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#262320] dark:border-[#3A352D] dark:bg-[#191714] dark:text-[#F2EFE7]"
                >
                  {savedExports.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      {rec.filename} (v{rec.versionNumber} · {rec.stats.annotatedSourcePages} annotated pp. ·{' '}
                      {rec.stats.solvingSheetsAdded} sheets · {formatExportBytes(rec.stats.byteSize)})
                    </option>
                  ))}
                </select>

                <p className="text-[11px] text-[#5F594F] dark:text-[#BDB4A6]">
                  The replaced copy is automatically kept as a <strong>Previous Version</strong> backup
                  in your vault so you can restore it anytime.
                </p>

                {preflight?.hasDataDrop && (
                  <div
                    data-testid="export-preflight-warning"
                    className="rounded-lg border border-[#DFC086] bg-[#FDF6E7] p-2.5 text-xs text-[#6B4E1A] dark:border-[#5C4720] dark:bg-[#2A2112] dark:text-[#F0D39A]"
                  >
                    <div className="flex items-start gap-2 font-medium">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Preflight check found fewer items than the saved copy:</span>
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-6 text-[11px]">
                      {preflight.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                    <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] font-medium">
                      <input
                        type="checkbox"
                        checked={confirmDataDrop}
                        onChange={(e) => setConfirmDataDrop(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#8C6D3F]"
                      />
                      <span>Keep old copy as recovery backup and replace anyway</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {filePickerSupported && (
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-[#E8E2D7] pt-2 text-[11px] text-[#4A443C] dark:border-[#2C2822] dark:text-[#C8C0B4]">
                <input
                  type="checkbox"
                  checked={useFilePicker}
                  disabled={exporting}
                  onChange={(e) => setUseFilePicker(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1F3F36] dark:accent-[#C9A96E]"
                />
                <span>Choose a specific file on this computer to overwrite directly</span>
              </label>
            )}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-[#DCE5DD] bg-[#F3F7F4] p-3 text-xs text-[#234339] dark:border-[#27382F] dark:bg-[#19231D] dark:text-[#B9D4C3]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Runs 100% offline inside your device. Export is strictly read-only — your book, notes,
              and solving sheets are never altered or removed.
            </span>
          </div>

          {exporting && progress && (
            <div
              data-testid="export-pdf-progress"
              className="rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-3.5 dark:border-[#2C2822] dark:bg-[#211E1A]"
            >
              <div className="flex items-center justify-between text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1F3F36] dark:text-[#C9A96E]" />
                  {progress.message}
                </span>
                <span className="font-mono tabular-nums">{pct}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DCD0] dark:bg-[#2E2A24]">
                <div
                  className="h-full bg-[#1F3F36] transition-[width] duration-150 dark:bg-[#C9A96E]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {result && (
            <div
              data-testid="export-pdf-success"
              className="rounded-xl border border-[#BBD3C2] bg-[#EFF6F1] p-3.5 text-xs text-[#1E3D34] dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Exported {result.filename}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerBrowserPdfDownload(result.blob, result.filename)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-current/25 px-2.5 py-1 font-medium hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <FileText className="h-3 w-3" />
                    {result.companionBlob ? 'Book PDF' : 'Save again'}
                  </button>
                  {result.companionBlob && result.companionFilename && (
                    <button
                      type="button"
                      onClick={() =>
                        triggerBrowserPdfDownload(result.companionBlob!, result.companionFilename!)
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-current/25 px-2.5 py-1 font-medium hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <NotebookPen className="h-3 w-3" />
                      Notes PDF
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 opacity-85">
                {result.totalOutputPages} page{result.totalOutputPages === 1 ? '' : 's'}
                {result.companionFilename
                  ? ` + companion notes (${result.companionPagesAdded} note page${
                      result.companionPagesAdded === 1 ? '' : 's'
                    })`
                  : result.companionPagesAdded > 0
                    ? ` (${result.companionPagesAdded} companion sheet${
                        result.companionPagesAdded === 1 ? '' : 's'
                      } included)`
                    : ''}
                {result.stats.solvingSheetsAdded > 0
                  ? ` · ${result.stats.solvingSheetsAdded} solving sheet${
                      result.stats.solvingSheetsAdded === 1 ? '' : 's'
                    }`
                  : ''}
                .
              </p>
              {savedNotice && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-current/15 pt-1.5 text-[11px] opacity-90">
                  <span>{savedNotice}</span>
                  {onOpenVault && (
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="shrink-0 font-semibold underline underline-offset-2"
                    >
                      Open vault
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              data-testid="export-pdf-error"
              className="rounded-xl border border-[#D8B4B3] bg-[#FAF0F0] p-3 text-xs text-[#6E2B2A] dark:border-[#4A2524] dark:bg-[#281818] dark:text-[#F0B8B8]"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#ECE7DD] px-5 py-3.5 sm:px-6 dark:border-[#28241F]">
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#4A443C] transition-colors hover:border-[#1F3F36] disabled:opacity-40 dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#D5CEC2]"
          >
            {result ? 'Done' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={
              exporting ||
              Boolean(destinationMode === 'replace' && preflight?.hasDataDrop && !confirmDataDrop)
            }
            onClick={() => void handleStartExport()}
            data-testid="start-export-pdf-btn"
            className="inline-flex items-center gap-2 rounded-xl bg-[#1F3F36] px-4 py-2 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#173029] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D7BA83]"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {exporting
              ? 'Exporting PDF...'
              : result
                ? 'Export again'
                : layoutMode === 'separate'
                  ? 'Export 2 PDFs'
                  : 'Export PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
