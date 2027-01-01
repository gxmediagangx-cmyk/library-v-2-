'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Columns2,
  Copy,
  Download,
  Eraser,
  FilePlus2,
  Grid3X3,
  Hand,
  Highlighter,
  Layers,
  Moon,
  PanelLeft,
  Pencil,
  PenLine,
  Plus,
  Redo2,
  Rows3,
  SlidersHorizontal,
  Square,
  Sun,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AnnotationTool,
  BookMetaRecord,
  EraserFilter,
  EraserMode,
  MarkupStyle,
  PaperColor,
  PaperSpacing,
  PaperStyle,
  PenShape,
  PenStyle,
  SheetOrientation,
  SolvingSheetRecord,
  StrokeAnnotation,
  TextAnnotation,
} from '@/lib/types';
import {
  enqueueSyncOp,
  getLocalSolvingSheetsForBook,
  getSyncOutboxForOwner,
  putLocalSolvingSheet,
  removeSyncOutboxKeyIfUnchanged,
} from '@/lib/localDb';
import {
  flushSyncOutbox,
  pushSolvingSheet,
  subscribeNotebookSheets,
} from '@/lib/cloudSync';
import { canAttemptCloudSync, makeOutboxKey } from '@/lib/syncOutbox';
import {
  PAPER_COLOR_OPTIONS,
  PAPER_SPACING_OPTIONS,
  computeNotebookSheetDimensions,
  computeNotebookSyncState,
  computeSheetSyncState,
  createNotebookSheet,
  decideCloudSheetSync,
  duplicateNotebookSheet,
  getEnhancedPaperBackgroundStyle,
  getNotebookDefaultStyleLabel,
  getPaperColorPalette,
  reorderNotebookSheets,
  shouldCoalesceNotebookTextHistory,
  stepNotebookHistoryStack,
} from '@/lib/notebookEngine';
import {
  analyzeSheetHeightShrink,
  rescaleUnifiedSheetHeight,
} from '@/lib/unifiedSheets';
import { getHighlightDefaultOpacity } from '@/lib/highlighterEngine';
import { DEFAULT_TEXT_STYLE } from '@/lib/studySpaceEngine';
import {
  exportNotebookToPdf,
  triggerBrowserPdfDownload,
} from '@/lib/pdfExport';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';
import { PenToolbarControls, type PenFavoritePreset } from './PenToolbarControls';
import {
  HighlighterToolbarControls,
  type HighlightFavoritePreset,
} from './HighlighterToolbarControls';
import { SyncStatusIndicator } from './SyncStatusIndicator';

type NotebookViewMode = 'single' | 'continuous' | 'split';

interface HistorySnapshot {
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
}

const HEIGHT_PRESETS = [1, 1.4, 2, 3, 4] as const;

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface NotebookStudioProps {
  notebook: BookMetaRecord;
  breadcrumb: string;
  userId: string | null;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  onPatchBook: (bookId: string, patch: Partial<BookMetaRecord>) => void;
  onBack: () => void;
}

export function NotebookStudio({
  notebook,
  breadcrumb,
  userId,
  darkMode = false,
  onToggleDarkMode,
  onPatchBook,
  onBack,
}: NotebookStudioProps) {
  const [isOnline, setIsOnline] = useState(
    () => (typeof navigator === 'undefined' ? true : navigator.onLine)
  );
  const [pendingOutboxKeys, setPendingOutboxKeys] = useState<Set<string>>(() => new Set());
  const [failedOutboxKeys, setFailedOutboxKeys] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [sheets, setSheets] = useState<SolvingSheetRecord[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>('');
  const [splitSheetId, setSplitSheetId] = useState<string>('');
  const [viewMode, setViewMode] = useState<NotebookViewMode>('single');
  const [railOpen, setRailOpen] = useState(true);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isOverlayInspector, setIsOverlayInspector] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [showArchived, setShowArchived] = useState(false);
  const [isPullingCloud, setIsPullingCloud] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(notebook.title);
  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [sheetTitleDraft, setSheetTitleDraft] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [undoArchiveSheet, setUndoArchiveSheet] = useState<SolvingSheetRecord | null>(null);
  const [pendingShrink, setPendingShrink] = useState<{
    sheetId: string;
    nextHeightScale: number;
    wouldClampCount: number;
  } | null>(null);
  const [openPopover, setOpenPopover] = useState<'none' | 'pen' | 'highlighter' | 'eraser' | 'style'>('none');
  const [visibleContinuousIds, setVisibleContinuousIds] = useState<Record<string, boolean>>({});
  const [historyCountsBySheet, setHistoryCountsBySheet] = useState<
    Record<string, { undo: number; redo: number }>
  >({});

  // Tool states shared across all sheets in the notebook
  const [tool, setTool] = useState<AnnotationTool>('pen');
  const [penColor, setPenColor] = useState('#1B1917');
  const [penWidth, setPenWidth] = useState(3);
  const [penOpacity, setPenOpacity] = useState(1);
  const [penStyle, setPenStyle] = useState<PenStyle>('fountain');
  const [penShape, setPenShape] = useState<PenShape>('free');
  const [penSmoothing, setPenSmoothing] = useState<0 | 1 | 2>(1);
  const [palmRejection, setPalmRejection] = useState<boolean>(() =>
    readLocalJson<boolean>('the_library_stylus_only_v1', false)
  );
  const [penFavorites, setPenFavorites] = useState<PenFavoritePreset[]>(() =>
    readLocalJson<PenFavoritePreset[]>('the_library_pen_favs_v1', [])
  );
  const [highlightColor, setHighlightColor] = useState('#EED27C');
  const [highlightWidth, setHighlightWidth] = useState(22);
  const [highlightOpacity, setHighlightOpacity] = useState(0.45);
  const [markupStyle, setMarkupStyle] = useState<MarkupStyle>('highlight');
  const [hlFavorites, setHlFavorites] = useState<HighlightFavoritePreset[]>(() =>
    readLocalJson<HighlightFavoritePreset[]>('the_library_hl_favs_v1', [])
  );
  const [eraserMode, setEraserMode] = useState<EraserMode>('stroke');
  const [eraserSize, setEraserSize] = useState(24);
  const [eraserFilter, setEraserFilter] = useState<EraserFilter>({
    pen: true,
    highlighter: true,
    text: true,
  });

  const sheetsRef = useRef<SolvingSheetRecord[]>([]);
  const saveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const dirtySheetIdsRef = useRef<Set<string>>(new Set());
  const undoStacksRef = useRef<Map<string, HistorySnapshot[]>>(new Map());
  const redoStacksRef = useRef<Map<string, HistorySnapshot[]>>(new Map());
  const lastTextHistoryRef = useRef<{ sheetId: string; noteId: string | null; at: number }>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const toolRef = useRef(tool);
  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  const activeSheetIdRef = useRef(activeSheetId);
  useEffect(() => {
    activeSheetIdRef.current = activeSheetId;
  }, [activeSheetId]);
  const resetTextHistory = useCallback(() => {
    lastTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
  }, []);
  const selectTool = useCallback(
    (next: AnnotationTool) => {
      if (next !== toolRef.current) {
        resetTextHistory();
      }
      setTool(next);
    },
    [resetTextHistory]
  );
  const undoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOutboxKeysRef = useRef(pendingOutboxKeys);
  const railBtnRef = useRef<HTMLButtonElement | null>(null);
  const styleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (pendingShrink) {
        setPendingShrink(null);
        return;
      }
      if (isTyping) return;
      if (openPopover !== 'none') {
        setOpenPopover('none');
      } else if (isMobileViewport && mobileRailOpen) {
        setMobileRailOpen(false);
        requestAnimationFrame(() => railBtnRef.current?.focus());
      } else if (inspectorOpen) {
        setInspectorOpen(false);
        requestAnimationFrame(() => styleBtnRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectorOpen, isMobileViewport, mobileRailOpen, openPopover, pendingShrink]);

  const handleTogglePalmRejection = useCallback((next: boolean) => {
    setPalmRejection(next);
    writeLocalJson('the_library_stylus_only_v1', next);
  }, []);

  const handleSavePenFavorite = useCallback(() => {
    if (penStyle === 'laser') return;
    const preset: PenFavoritePreset = {
      id: `pf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      color: penColor,
      width: penWidth,
      opacity: penOpacity,
      style: penStyle,
    };
    setPenFavorites((prev) => {
      const next = [...prev.slice(-7), preset];
      writeLocalJson('the_library_pen_favs_v1', next);
      return next;
    });
  }, [penColor, penOpacity, penStyle, penWidth]);

  const handleSaveHlFavorite = useCallback(() => {
    const preset: HighlightFavoritePreset = {
      id: `hf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      color: highlightColor,
      width: highlightWidth,
      opacity: highlightOpacity,
      markupStyle,
    };
    setHlFavorites((prev) => {
      const next = [...prev.slice(-7), preset];
      writeLocalJson('the_library_hl_favs_v1', next);
      return next;
    });
  }, [highlightColor, highlightOpacity, highlightWidth, markupStyle]);

  useEffect(() => {
    sheetsRef.current = sheets;
  }, [sheets]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqMobile = window.matchMedia('(max-width: 767px)');
    const mqOverlay = window.matchMedia('(max-width: 1023px)');
    const syncMobile = () => {
      setIsMobileViewport(mqMobile.matches);
      if (!mqMobile.matches) {
        setMobileRailOpen(false);
      }
    };
    const syncOverlay = () => setIsOverlayInspector(mqOverlay.matches);
    syncMobile();
    syncOverlay();
    mqMobile.addEventListener?.('change', syncMobile);
    mqOverlay.addEventListener?.('change', syncOverlay);
    return () => {
      mqMobile.removeEventListener?.('change', syncMobile);
      mqOverlay.removeEventListener?.('change', syncOverlay);
    };
  }, []);

  useEffect(() => {
    pendingOutboxKeysRef.current = pendingOutboxKeys;
  }, [pendingOutboxKeys]);

  const refreshOutboxKeys = useCallback(async () => {
    if (!userId) {
      setPendingOutboxKeys(new Set());
      return;
    }
    try {
      const entries = await getSyncOutboxForOwner(userId);
      setPendingOutboxKeys(new Set(entries.map((e) => e.key)));
    } catch {
      // ignore outbox read failure
    }
  }, [userId]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    queueMicrotask(() => {
      void refreshOutboxKeys();
    });
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshOutboxKeys]);

  const onQueueSheetUpsert = useCallback(
    async (sheet: SolvingSheetRecord) => {
      if (!userId) return;
      const key = makeOutboxKey(userId, 'sheet', sheet.id);
      await enqueueSyncOp({
        ownerId: userId,
        entity: 'sheet',
        entityId: sheet.id,
        op: 'upsert',
        bookId: notebook.id,
        pageNumber: sheet.pageNumber,
        updatedAt: sheet.updatedAt,
      });
      setPendingOutboxKeys((prev) => new Set(prev).add(key));
      if (!canAttemptCloudSync()) return;
      try {
        await pushSolvingSheet(userId, { ...sheet, ownerId: userId });
        await removeSyncOutboxKeyIfUnchanged(key, sheet.updatedAt);
        setFailedOutboxKeys((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        await refreshOutboxKeys();
      } catch {
        setFailedOutboxKeys((prev) => new Set(prev).add(key));
      }
    },
    [notebook.id, refreshOutboxKeys, userId]
  );

  const onRetrySync = useCallback(() => {
    if (!userId || !canAttemptCloudSync()) return;
    setIsPullingCloud(true);
    void flushSyncOutbox(userId)
      .then((res) => {
        const failed = new Set(res.failedItems.map((f) => f.key));
        setFailedOutboxKeys(failed);
        return refreshOutboxKeys();
      })
      .finally(() => setIsPullingCloud(false));
  }, [refreshOutboxKeys, userId]);

  const showNotice = useCallback((msg: string, ms = 4200) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, ms);
  }, []);

  const persistSheetNow = useCallback(
    async (sheet: SolvingSheetRecord) => {
      const nextSheet = { ...sheet, updatedAt: Date.now() };
      await putLocalSolvingSheet(nextSheet);
      await onQueueSheetUpsert(nextSheet);
    },
    [onQueueSheetUpsert]
  );

  const scheduleSheetSave = useCallback(
    (sheet: SolvingSheetRecord) => {
      dirtySheetIdsRef.current.add(sheet.id);
      const existing = saveTimersRef.current.get(sheet.id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        saveTimersRef.current.delete(sheet.id);
        dirtySheetIdsRef.current.delete(sheet.id);
        void putLocalSolvingSheet(sheet).then(() => onQueueSheetUpsert(sheet));
      }, 320);
      saveTimersRef.current.set(sheet.id, timer);
    },
    [onQueueSheetUpsert]
  );

  const flushLocalSheetSaveOnly = useCallback((sheetId: string) => {
    const found = sheetsRef.current.find((s) => s.id === sheetId);
    if (!found || !dirtySheetIdsRef.current.has(sheetId)) return;
    // Persist immediately to local IndexedDB without triggering an extra cloud write.
    void putLocalSolvingSheet(found);
  }, []);

  const flushPendingSheetSaves = useCallback(() => {
    const entries = Array.from(saveTimersRef.current.entries());
    for (const [sheetId, timer] of entries) {
      clearTimeout(timer);
      saveTimersRef.current.delete(sheetId);
      dirtySheetIdsRef.current.delete(sheetId);
      const found = sheetsRef.current.find((s) => s.id === sheetId);
      if (found) {
        void putLocalSolvingSheet(found).then(() => onQueueSheetUpsert(found));
      }
    }
  }, [onQueueSheetUpsert]);

  useEffect(() => {
    const flushAndReset = () => {
      flushPendingSheetSaves();
      resetTextHistory();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushAndReset();
    };
    window.addEventListener('pagehide', flushAndReset);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushAndReset);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushPendingSheetSaves();
      if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [flushPendingSheetSaves, resetTextHistory]);

  // Initial local load (component is keyed by notebook.id so loading starts true)
  useEffect(() => {
    let active = true;
    getLocalSolvingSheetsForBook(notebook.id)
      .then(async (local) => {
        if (!active) return;
        let resolved = local
          .slice()
          .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        if (resolved.length === 0) {
          const initialSheet = createNotebookSheet({
            bookId: notebook.id,
            order: 0,
            title: `${getNotebookDefaultStyleLabel(notebook.notebookMeta?.defaultPaperStyle)} Sheet 1`,
            paperStyle: notebook.notebookMeta?.defaultPaperStyle ?? 'lined',
            paperColor: notebook.notebookMeta?.defaultPaperColor ?? 'cream',
            lineSpacing: notebook.notebookMeta?.defaultLineSpacing ?? 'normal',
            orientation: notebook.notebookMeta?.defaultOrientation ?? 'portrait',
            showMarginLine: notebook.notebookMeta?.defaultShowMarginLine ?? true,
            heightScale: 1.4,
            ownerId: userId ?? undefined,
          });
          await putLocalSolvingSheet(initialSheet);
          if (userId) await onQueueSheetUpsert(initialSheet);
          resolved = [initialSheet];
        }
        if (!active) return;
        setSheets(resolved);
        const firstActive = resolved.find((s) => !s.archived) ?? resolved[0];
        const secondActive = resolved.find((s) => !s.archived && s.id !== firstActive?.id);
        if (firstActive) setActiveSheetId(firstActive.id);
        if (secondActive) setSplitSheetId(secondActive.id);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebook.id]);

  // Real-time multi-device sheet sync via Firestore onSnapshot
  useEffect(() => {
    if (!userId || !isOnline) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setIsPullingCloud(true);
    });

    const unsub = subscribeNotebookSheets(
      userId,
      notebook.id,
      async (remoteSheets) => {
        if (!active) return;
        setIsPullingCloud(false);
        const localById = new Map(sheetsRef.current.map((s) => [s.id, s]));
        let changed = false;
        const nextList = sheetsRef.current.slice();
        const forkedCopies: SolvingSheetRecord[] = [];

        for (const remote of remoteSheets) {
          const local = localById.get(remote.id);
          const outboxKey = makeOutboxKey(userId, 'sheet', remote.id);
          const hasPending =
            dirtySheetIdsRef.current.has(remote.id) ||
            pendingOutboxKeysRef.current.has(outboxKey);
          const decision = decideCloudSheetSync({
            local,
            remote,
            hasPendingLocalWrite: hasPending,
          });

          if (decision.action === 'accept-remote') {
            await putLocalSolvingSheet(decision.winner);
            const idx = nextList.findIndex((s) => s.id === decision.winner.id);
            if (idx >= 0) nextList[idx] = decision.winner;
            else nextList.push(decision.winner);
            changed = true;
          } else if (decision.action === 'fork-conflict' && decision.conflictCopy) {
            await putLocalSolvingSheet(decision.winner);
            await putLocalSolvingSheet(decision.conflictCopy);
            const idx = nextList.findIndex((s) => s.id === decision.winner.id);
            if (idx >= 0) nextList[idx] = decision.winner;
            else nextList.push(decision.winner);
            nextList.push(decision.conflictCopy);
            forkedCopies.push(decision.conflictCopy);
            changed = true;
          }
        }

        if (changed && active) {
          const sorted = nextList.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
          setSheets(sorted);
          const activeCount = sorted.filter((s) => !s.archived).length;
          if (activeCount > 0 && activeCount !== notebook.pageCount) {
            onPatchBook(notebook.id, { pageCount: activeCount });
          }
          if (forkedCopies.length > 0) {
            for (const fc of forkedCopies) {
              void pushSolvingSheet(userId, fc).catch(() => onQueueSheetUpsert(fc));
            }
            showNotice(
              `Saved "${forkedCopies[0].title}" so offline edits from both devices are kept.`,
              7000
            );
          }
        }
      },
      () => {
        if (active) setIsPullingCloud(false);
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [isOnline, notebook.id, notebook.pageCount, onPatchBook, onQueueSheetUpsert, showNotice, userId]);

  const activeSheets = useMemo(
    () =>
      sheets
        .filter((s) => !s.archived)
        .slice()
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
    [sheets]
  );

  const archivedSheets = useMemo(
    () =>
      sheets
        .filter((s) => s.archived)
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sheets]
  );

  const activeSheet = useMemo(
    () => activeSheets.find((s) => s.id === activeSheetId) ?? activeSheets[0] ?? null,
    [activeSheetId, activeSheets]
  );

  const splitSheet = useMemo(
    () =>
      activeSheets.find((s) => s.id === splitSheetId && s.id !== activeSheet?.id) ??
      activeSheets.find((s) => s.id !== activeSheet?.id) ??
      null,
    [activeSheet?.id, activeSheets, splitSheetId]
  );

  // Lazy mount sheets in continuous scroll mode using IntersectionObserver
  useEffect(() => {
    if (viewMode !== 'continuous') return;
    if (typeof IntersectionObserver === 'undefined') {
      queueMicrotask(() => {
        const allVisible: Record<string, boolean> = {};
        for (const s of activeSheets) allVisible[s.id] = true;
        setVisibleContinuousIds(allVisible);
      });
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleContinuousIds((prev) => {
          let dirty = false;
          const next = { ...prev };
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.sheetId;
            if (!id) continue;
            if (entry.isIntersecting && !next[id]) {
              next[id] = true;
              dirty = true;
            }
          }
          return dirty ? next : prev;
        });
      },
      { rootMargin: '400px 0px' }
    );
    const nodes = document.querySelectorAll('[data-sheet-slot]');
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [activeSheets, viewMode]);

  const syncCounts = useMemo(() => {
    let pendingCount = 0;
    let failedCount = 0;
    const pendingSheetIds = new Set<string>();
    const failedSheetIds = new Set<string>();

    if (userId) {
      const bookKey = makeOutboxKey(userId, 'book', notebook.id);
      if (pendingOutboxKeys.has(bookKey)) pendingCount += 1;
      if (failedOutboxKeys.has(bookKey)) failedCount += 1;
      for (const s of sheets) {
        const key = makeOutboxKey(userId, 'sheet', s.id);
        if (pendingOutboxKeys.has(key)) {
          pendingCount += 1;
          pendingSheetIds.add(s.id);
        }
        if (failedOutboxKeys.has(key)) {
          failedCount += 1;
          failedSheetIds.add(s.id);
        }
      }
    }
    return { pendingCount, failedCount, pendingSheetIds, failedSheetIds };
  }, [failedOutboxKeys, notebook.id, pendingOutboxKeys, sheets, userId]);

  const headerSyncState = useMemo(
    () =>
      computeNotebookSyncState({
        bookId: notebook.id,
        isSignedIn: Boolean(userId),
        isOnline,
        isPullingCloud,
        pendingCount: syncCounts.pendingCount,
        failedCount: syncCounts.failedCount,
      }),
    [isOnline, isPullingCloud, notebook.id, syncCounts.failedCount, syncCounts.pendingCount, userId]
  );

  const activeToolConfig: ActiveToolConfig = useMemo(
    () => ({
      tool,
      penColor,
      penWidth,
      penOpacity,
      penStyle,
      penShape,
      penSmoothing,
      highlightColor,
      highlightWidth,
      highlightOpacity,
      markupStyle,
      eraserMode,
      eraserSize,
      eraserFilter,
      textStyle: DEFAULT_TEXT_STYLE,
      stylusOnly: palmRejection,
    }),
    [
      eraserFilter,
      eraserMode,
      eraserSize,
      highlightColor,
      highlightOpacity,
      highlightWidth,
      markupStyle,
      palmRejection,
      penColor,
      penOpacity,
      penShape,
      penSmoothing,
      penStyle,
      penWidth,
      tool,
    ]
  );

  const updateHistoryCounts = useCallback((sheetId: string) => {
    const undo = undoStacksRef.current.get(sheetId)?.length ?? 0;
    const redo = redoStacksRef.current.get(sheetId)?.length ?? 0;
    setHistoryCountsBySheet((prev) => ({
      ...prev,
      [sheetId]: { undo, redo },
    }));
  }, []);

  useEffect(() => {
    lastTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
  }, [activeSheetId]);

  const handleSurfaceChange = useCallback(
    (sheetId: string, next: { strokes: StrokeAnnotation[]; textNotes: TextAnnotation[] }) => {
      const target = sheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      const now = Date.now();
      const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
        sheetId,
        prevStrokes: target.strokes,
        nextStrokes: next.strokes,
        prevNotes: target.textNotes,
        nextNotes: next.textNotes,
        last: lastTextHistoryRef.current,
        now,
      });

      if (!coalesce) {
        const undoStack = undoStacksRef.current.get(sheetId) ?? [];
        undoStack.push({ strokes: target.strokes, textNotes: target.textNotes });
        if (undoStack.length > 40) undoStack.shift();
        undoStacksRef.current.set(sheetId, undoStack);
        redoStacksRef.current.set(sheetId, []);
        updateHistoryCounts(sheetId);
      }
      lastTextHistoryRef.current = nextLast;

      const updated: SolvingSheetRecord = {
        ...target,
        strokes: next.strokes,
        textNotes: next.textNotes,
        updatedAt: now,
      };
      sheetsRef.current = sheetsRef.current.map((s) => (s.id === sheetId ? updated : s));
      setSheets((prev) => prev.map((s) => (s.id === sheetId ? updated : s)));
      scheduleSheetSave(updated);
    },
    [scheduleSheetSave, updateHistoryCounts]
  );

  const handleUndo = useCallback(() => {
    const liveActive = sheetsRef.current
      .filter((s) => !s.archived)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    const targetSheet =
      liveActive.find((s) => s.id === activeSheetIdRef.current) ?? liveActive[0] ?? null;
    if (!targetSheet) return;
    const undoStack = undoStacksRef.current.get(targetSheet.id) ?? [];
    const redoStack = redoStacksRef.current.get(targetSheet.id) ?? [];
    const { restored, nextSource, nextTarget } = stepNotebookHistoryStack(
      undoStack,
      redoStack,
      { strokes: targetSheet.strokes, textNotes: targetSheet.textNotes },
      40
    );
    if (!restored) return;
    lastTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
    undoStacksRef.current.set(targetSheet.id, nextSource);
    redoStacksRef.current.set(targetSheet.id, nextTarget);
    updateHistoryCounts(targetSheet.id);

    const updated: SolvingSheetRecord = {
      ...targetSheet,
      strokes: restored.strokes,
      textNotes: restored.textNotes,
      updatedAt: Date.now(),
    };
    sheetsRef.current = sheetsRef.current.map((s) => (s.id === targetSheet.id ? updated : s));
    setSheets((prev) => prev.map((s) => (s.id === targetSheet.id ? updated : s)));
    scheduleSheetSave(updated);
  }, [scheduleSheetSave, updateHistoryCounts]);

  const handleRedo = useCallback(() => {
    const liveActive = sheetsRef.current
      .filter((s) => !s.archived)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    const targetSheet =
      liveActive.find((s) => s.id === activeSheetIdRef.current) ?? liveActive[0] ?? null;
    if (!targetSheet) return;
    const redoStack = redoStacksRef.current.get(targetSheet.id) ?? [];
    const undoStack = undoStacksRef.current.get(targetSheet.id) ?? [];
    const { restored, nextSource, nextTarget } = stepNotebookHistoryStack(
      redoStack,
      undoStack,
      { strokes: targetSheet.strokes, textNotes: targetSheet.textNotes },
      40
    );
    if (!restored) return;
    lastTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
    redoStacksRef.current.set(targetSheet.id, nextSource);
    undoStacksRef.current.set(targetSheet.id, nextTarget);
    updateHistoryCounts(targetSheet.id);

    const updated: SolvingSheetRecord = {
      ...targetSheet,
      strokes: restored.strokes,
      textNotes: restored.textNotes,
      updatedAt: Date.now(),
    };
    sheetsRef.current = sheetsRef.current.map((s) => (s.id === targetSheet.id ? updated : s));
    setSheets((prev) => prev.map((s) => (s.id === targetSheet.id ? updated : s)));
    scheduleSheetSave(updated);
  }, [scheduleSheetSave, updateHistoryCounts]);

  useEffect(() => {
    const onHistoryKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || pendingShrink) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTyping) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onHistoryKey);
    return () => window.removeEventListener('keydown', onHistoryKey);
  }, [handleRedo, handleUndo, pendingShrink]);

  const activeHistoryCounts = activeSheet
    ? historyCountsBySheet[activeSheet.id] ?? { undo: 0, redo: 0 }
    : { undo: 0, redo: 0 };

  const handleAddSheet = useCallback(
    async (paperStyle: PaperStyle) => {
      const nextOrder = activeSheets.length;
      const baseColor =
        activeSheet?.paperColor ?? notebook.notebookMeta?.defaultPaperColor ?? 'cream';
      const baseSpacing =
        activeSheet?.lineSpacing ?? notebook.notebookMeta?.defaultLineSpacing ?? 'normal';
      const baseOrientation =
        activeSheet?.orientation ?? notebook.notebookMeta?.defaultOrientation ?? 'portrait';
      const created = createNotebookSheet({
        bookId: notebook.id,
        order: nextOrder,
        title: `${getNotebookDefaultStyleLabel(paperStyle)} Sheet ${nextOrder + 1}`,
        paperStyle,
        paperColor: baseColor,
        lineSpacing: baseSpacing,
        orientation: baseOrientation,
        showMarginLine:
          paperStyle === 'lined'
            ? notebook.notebookMeta?.defaultShowMarginLine ?? true
            : false,
        heightScale: 1.4,
        ownerId: userId ?? undefined,
      });
      setSheets((prev) => [...prev, created]);
      setActiveSheetId(created.id);
      setMobileRailOpen(false);
      await persistSheetNow(created);
      onPatchBook(notebook.id, { pageCount: activeSheets.length + 1 });
      showNotice(`Added ${getNotebookDefaultStyleLabel(paperStyle)} sheet.`);
    },
    [activeSheet, activeSheets.length, notebook.id, notebook.notebookMeta, onPatchBook, persistSheetNow, showNotice, userId]
  );

  const handlePatchSheet = useCallback(
    async (sheetId: string, patch: Partial<SolvingSheetRecord>) => {
      const target = sheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      const updated: SolvingSheetRecord = {
        ...target,
        ...patch,
        updatedAt: Date.now(),
      };
      setSheets((prev) => prev.map((s) => (s.id === sheetId ? updated : s)));
      await persistSheetNow(updated);
    },
    [persistSheetNow]
  );

  const handleDuplicateSheet = useCallback(
    async (source: SolvingSheetRecord) => {
      const prevOrderById = new Map(sheetsRef.current.map((s) => [s.id, s.order]));
      const { created, updated } = duplicateNotebookSheet(source, sheetsRef.current);
      setSheets(updated);
      setActiveSheetId(created.id);
      const toPersist = updated.filter(
        (s) => s.id === created.id || prevOrderById.get(s.id) !== s.order
      );
      for (const sheet of toPersist) {
        await persistSheetNow(sheet);
      }
      onPatchBook(notebook.id, { pageCount: updated.filter((s) => !s.archived).length });
      showNotice(`Duplicated "${source.title}".`);
    },
    [notebook.id, onPatchBook, persistSheetNow, showNotice]
  );

  const handleReorderSheet = useCallback(
    async (sheetId: string, direction: 'up' | 'down') => {
      const { updated, changed } = reorderNotebookSheets(sheetsRef.current, sheetId, direction);
      if (changed.length === 0) return;
      setSheets(updated);
      for (const ch of changed) {
        await persistSheetNow(ch);
      }
    },
    [persistSheetNow]
  );

  const handleArchiveSheet = useCallback(
    async (sheet: SolvingSheetRecord) => {
      if (activeSheets.length <= 1) {
        showNotice('Keep at least one sheet in the notebook.');
        return;
      }
      const patched: SolvingSheetRecord = {
        ...sheet,
        archived: true,
        updatedAt: Date.now(),
      };
      const remaining = sheetsRef.current.map((s) => (s.id === sheet.id ? patched : s));
      setSheets(remaining);
      const nextActive = remaining
        .filter((s) => !s.archived)
        .sort((a, b) => a.order - b.order)[0];
      if (activeSheetId === sheet.id && nextActive) setActiveSheetId(nextActive.id);
      await persistSheetNow(patched);
      onPatchBook(notebook.id, { pageCount: remaining.filter((s) => !s.archived).length });

      setUndoArchiveSheet(patched);
      if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = setTimeout(() => {
        setUndoArchiveSheet((curr) => (curr?.id === patched.id ? null : curr));
      }, 6500);
    },
    [activeSheetId, activeSheets.length, notebook.id, onPatchBook, persistSheetNow, showNotice]
  );

  const handleRestoreSheet = useCallback(
    async (sheet: SolvingSheetRecord) => {
      const patched: SolvingSheetRecord = {
        ...sheet,
        archived: false,
        order: activeSheets.length,
        updatedAt: Date.now(),
      };
      setSheets((prev) => prev.map((s) => (s.id === sheet.id ? patched : s)));
      setActiveSheetId(patched.id);
      setUndoArchiveSheet(null);
      await persistSheetNow(patched);
      onPatchBook(notebook.id, { pageCount: activeSheets.length + 1 });
      showNotice(`Restored "${sheet.title}".`);
    },
    [activeSheets.length, notebook.id, onPatchBook, persistSheetNow, showNotice]
  );

  const handleRequestHeightChange = useCallback(
    (sheet: SolvingSheetRecord, nextHeightScale: number) => {
      const analysis = analyzeSheetHeightShrink(
        sheet.strokes,
        sheet.textNotes,
        sheet.heightScale,
        nextHeightScale
      );
      if (analysis.isShrink && analysis.wouldClampCount > 0) {
        setPendingShrink({
          sheetId: sheet.id,
          nextHeightScale,
          wouldClampCount: analysis.wouldClampCount,
        });
        return;
      }
      const rescaled = rescaleUnifiedSheetHeight(sheet, nextHeightScale);
      setSheets((prev) => prev.map((s) => (s.id === sheet.id ? rescaled : s)));
      void persistSheetNow(rescaled);
    },
    [persistSheetNow]
  );

  const confirmHeightShrink = useCallback(() => {
    if (!pendingShrink) return;
    const target = sheetsRef.current.find((s) => s.id === pendingShrink.sheetId);
    if (target) {
      const rescaled = rescaleUnifiedSheetHeight(target, pendingShrink.nextHeightScale);
      setSheets((prev) => prev.map((s) => (s.id === target.id ? rescaled : s)));
      void persistSheetNow(rescaled);
    }
    setPendingShrink(null);
  }, [pendingShrink, persistSheetNow]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const result = await exportNotebookToPdf(notebook, sheetsRef.current);
      triggerBrowserPdfDownload(result.blob, result.filename);
      showNotice(`Exported ${result.pageCount}-sheet PDF.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExportingPdf(false);
    }
  };

  const commitTitleRename = () => {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (trimmed && trimmed !== notebook.title) {
      onPatchBook(notebook.id, { title: trimmed });
    }
  };

  const renderSheetCanvas = (sheet: SolvingSheetRecord, idx: number, compact = false) => {
    const palette = getPaperColorPalette(sheet.paperColor);
    const dims = computeNotebookSheetDimensions({
      orientation: sheet.orientation ?? notebook.notebookMeta?.defaultOrientation ?? 'portrait',
      heightScale: sheet.heightScale,
      baseWidthPx: compact ? 640 : sheet.orientation === 'landscape' ? 1040 : 820,
    });
    const bgStyle = getEnhancedPaperBackgroundStyle({
      paperStyle: sheet.paperStyle,
      paperColor: sheet.paperColor ?? notebook.notebookMeta?.defaultPaperColor ?? 'cream',
      lineSpacing: sheet.lineSpacing ?? notebook.notebookMeta?.defaultLineSpacing ?? 'normal',
      showMarginLine: sheet.showMarginLine ?? false,
    });
    const sheetSync = computeSheetSyncState({
      sheetId: sheet.id,
      isSignedIn: Boolean(userId),
      isOnline,
      pendingSheetIds: syncCounts.pendingSheetIds,
      failedSheetIds: syncCounts.failedSheetIds,
    });

    return (
      <div
        key={sheet.id}
        data-sheet-slot={sheet.id}
        data-sheet-id={sheet.id}
        className="mx-auto flex flex-col items-center"
        style={{ width: '100%', maxWidth: dims.widthPx }}
      >
        <div className="mb-1.5 flex w-full items-center justify-between gap-2 px-1 text-[11px] text-[#6B645A] dark:text-[#A39B8F]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8A8175] dark:text-[#9A9184]">
              {String(idx + 1).padStart(2, '0')}
            </span>
            <span className="truncate font-serif text-xs font-medium text-[#2A251F] dark:text-[#F2EFE7]">
              {sheet.title}
            </span>
            <span className="text-[10px] uppercase tracking-[0.08em] text-[#8A8175] dark:text-[#9A9184]">
              · {getNotebookDefaultStyleLabel(sheet.paperStyle)}
            </span>
          </div>
          <SyncStatusIndicator
            status={sheetSync.status}
            label={sheetSync.label}
            compact
            onRetry={onRetrySync}
          />
        </div>

        <div
          className="w-full overflow-hidden border shadow-[0_6px_28px_rgba(32,26,20,0.08)]"
          style={{
            borderColor: palette.swatchBorder,
            height: dims.heightPx,
            backgroundColor: palette.bg,
          }}
        >
          <StudyCanvasSurface
            strokes={sheet.strokes}
            textNotes={sheet.textNotes}
            paperStyle={sheet.paperStyle}
            darkMode={palette.isDark}
            activeTool={activeToolConfig}
            customBackgroundStyle={bgStyle}
            testId={`notebook-sheet-canvas-${sheet.id}`}
            className="h-full w-full"
            emptyHint="Write, highlight, or tap with Text to begin this sheet."
            onRequestPanTool={() => selectTool('pan')}
            onFlushLocal={() => flushLocalSheetSaveOnly(sheet.id)}
            onResetTextHistory={resetTextHistory}
            onChange={(next) => handleSurfaceChange(sheet.id, next)}
          />
        </div>
      </div>
    );
  };

  const railContent = (
    <div className="flex h-full flex-col bg-[#F5F1E9] dark:bg-[#191714]">
      <div className="flex items-center justify-between border-b border-[#E3DCCE] px-3.5 py-2.5 dark:border-[#2A2620]">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6B645A] dark:text-[#A39B8F]">
          Sheets ({activeSheets.length})
        </span>
        <button
          type="button"
          onClick={() => {
            setMobileRailOpen(false);
            requestAnimationFrame(() => railBtnRef.current?.focus());
          }}
          aria-label="Close sheets sidebar"
          className="p-1 text-[#6B645A] hover:text-[#1B1917] md:hidden dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Add Sheet Buttons */}
      <div className="border-b border-[#E3DCCE] p-3 dark:border-[#2A2620]">
        <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#8A8175] dark:text-[#A39B8F]">
          Add Sheet
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { style: 'blank', label: 'Blank' },
              { style: 'lined', label: 'Lined' },
              { style: 'dotted', label: 'Dots' },
              { style: 'grid', label: 'Graph' },
            ] as const
          ).map((item) => (
            <button
              key={item.style}
              type="button"
              onClick={() => void handleAddSheet(item.style)}
              aria-label={`Add ${item.label} sheet`}
              className="inline-flex items-center justify-center gap-1 border border-[#D8D0C2] bg-white px-2 py-1.5 text-[11px] font-medium text-[#2A251F] transition-colors hover:border-[#1B3A32] hover:bg-[#EFF4F1] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#E7E1D6] dark:hover:border-[#C9A96E] dark:hover:bg-[#23201B]"
            >
              <Plus className="h-3 w-3 text-[#1B3A32] dark:text-[#C9A96E]" />
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Sheets List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {activeSheets.map((sheet, idx) => {
          const isActive = sheet.id === activeSheet?.id;
          const palette = getPaperColorPalette(sheet.paperColor);
          const miniStyle = getEnhancedPaperBackgroundStyle({
            paperStyle: sheet.paperStyle,
            paperColor: sheet.paperColor,
            lineSpacing: 'compact',
            showMarginLine: false,
          });
          const sheetSync = computeSheetSyncState({
            sheetId: sheet.id,
            isSignedIn: Boolean(userId),
            isOnline,
            pendingSheetIds: syncCounts.pendingSheetIds,
            failedSheetIds: syncCounts.failedSheetIds,
          });

          return (
            <div
              key={sheet.id}
              className={`group border p-2 transition-colors ${
                isActive
                  ? 'border-[#1B3A32] bg-white shadow-sm dark:border-[#C9A96E] dark:bg-[#221F1A]'
                  : 'border-[#E5DEC9] bg-[#FAF8F4] hover:border-[#CBC1B0] dark:border-[#2C2822] dark:bg-[#131210] dark:hover:border-[#6A5E4B]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSheetId(sheet.id);
                    setMobileRailOpen(false);
                  }}
                  aria-label={`Open sheet ${sheet.title}`}
                  className="h-12 w-9 shrink-0 border"
                  style={{ ...miniStyle, borderColor: palette.swatchBorder }}
                />
                <div className="min-w-0 flex-1">
                  {renamingSheetId === sheet.id ? (
                    <input
                      type="text"
                      value={sheetTitleDraft}
                      autoFocus
                      onChange={(e) => setSheetTitleDraft(e.target.value)}
                      onBlur={() => {
                        const clean = sheetTitleDraft.trim();
                        if (clean) void handlePatchSheet(sheet.id, { title: clean });
                        setRenamingSheetId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const clean = sheetTitleDraft.trim();
                          if (clean) void handlePatchSheet(sheet.id, { title: clean });
                          setRenamingSheetId(null);
                        } else if (e.key === 'Escape') {
                          setRenamingSheetId(null);
                        }
                      }}
                      className="w-full border border-[#1B3A32] bg-white px-1.5 py-0.5 text-xs text-[#1B1917] focus:outline-none dark:border-[#C9A96E] dark:bg-[#131210] dark:text-[#F2EFE7]"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSheetId(sheet.id);
                        setMobileRailOpen(false);
                      }}
                      onDoubleClick={() => {
                        setRenamingSheetId(sheet.id);
                        setSheetTitleDraft(sheet.title);
                      }}
                      className="w-full truncate text-left text-xs font-medium text-[#1B1917] dark:text-[#F2EFE7]"
                    >
                      {idx + 1}. {sheet.title}
                    </button>
                  )}

                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[#7A7267] dark:text-[#A39B8F]">
                    <span>
                      {getNotebookDefaultStyleLabel(sheet.paperStyle)} · {sheet.heightScale}×
                    </span>
                    <SyncStatusIndicator
                      status={sheetSync.status}
                      label={sheetSync.label}
                      compact
                      onRetry={onRetrySync}
                    />
                  </div>

                  <div className="mt-1.5 flex items-center gap-0.5 opacity-90 sm:opacity-75 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleReorderSheet(sheet.id, 'up')}
                      aria-label={`Move ${sheet.title} up`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] disabled:opacity-30 dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === activeSheets.length - 1}
                      onClick={() => void handleReorderSheet(sheet.id, 'down')}
                      aria-label={`Move ${sheet.title} down`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] disabled:opacity-30 dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicateSheet(sheet)}
                      aria-label={`Duplicate ${sheet.title}`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingSheetId(sheet.id);
                        setSheetTitleDraft(sheet.title);
                      }}
                      aria-label={`Rename ${sheet.title}`}
                      title={`Rename ${sheet.title}`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleArchiveSheet(sheet)}
                      aria-label={`Archive ${sheet.title}`}
                      className="ml-auto p-1 text-[#7A7267] hover:text-[#6E2B2A] dark:text-[#A39B8F] dark:hover:text-[#E28D8A]"
                    >
                      <Archive className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {archivedSheets.length > 0 && (
          <div className="mt-3 border-t border-[#E3DCCE] pt-2 dark:border-[#2A2620]">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="flex w-full items-center justify-between px-1 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7A7267] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
            >
              <span>Archived ({archivedSheets.length})</span>
              <span>{showArchived ? 'Hide' : 'Show'}</span>
            </button>
            {showArchived && (
              <div className="mt-1.5 space-y-1">
                {archivedSheets.map((sheet) => (
                  <div
                    key={sheet.id}
                    className="flex items-center justify-between gap-2 border border-dashed border-[#D6CEC0] bg-[#FAF8F4]/70 px-2 py-1.5 text-[11px] dark:border-[#3A342C] dark:bg-[#131210]/70"
                  >
                    <span className="truncate text-[#6B645A] dark:text-[#AEA69A]">{sheet.title}</span>
                    <button
                      type="button"
                      onClick={() => void handleRestoreSheet(sheet)}
                      aria-label={`Restore ${sheet.title}`}
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-[#1B3A32] hover:underline dark:text-[#C9A96E]"
                    >
                      <ArchiveRestore className="h-3 w-3" />
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#ECE7DC] text-[#1B1917] dark:bg-[#131210] dark:text-[#F2EFE7]">
      {/* Studio Header */}
      <header className="relative z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#DED6C7] bg-[#FAF8F4] px-3 py-2 sm:px-4 dark:border-[#2A2620] dark:bg-[#191714]">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              flushPendingSheetSaves();
              onBack();
            }}
            aria-label="Back to library"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-[#4A443C] hover:text-[#1B1917] dark:text-[#C4BCB0] dark:hover:text-[#F2EFE7]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Library</span>
          </button>

          <button
            ref={railBtnRef}
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                setMobileRailOpen((v) => !v);
              } else {
                setRailOpen((v) => !v);
              }
            }}
            aria-label="Toggle sheets panel"
            aria-expanded={isMobileViewport ? mobileRailOpen : railOpen}
            aria-controls={isMobileViewport ? 'notebook-mobile-sheets-rail' : 'notebook-sheets-rail'}
            title="Show or hide sheets list"
            className="inline-flex h-8 w-8 items-center justify-center border border-[#DDD5C7] bg-white text-[#4A443C] hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]"
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <div className="min-w-0">
            {editingTitle ? (
              <input
                type="text"
                value={titleDraft}
                autoFocus
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitleRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTitleRename();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                className="w-44 border border-[#1B3A32] bg-white px-2 py-0.5 font-serif text-sm font-semibold text-[#1B1917] focus:outline-none sm:w-64 dark:border-[#C9A96E] dark:bg-[#131210] dark:text-[#F2EFE7]"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(notebook.title);
                  setEditingTitle(true);
                }}
                title="Click to rename notebook"
                className="block max-w-[180px] truncate text-left font-serif text-base font-semibold leading-tight text-[#1B1917] hover:underline sm:max-w-xs dark:text-[#F2EFE7]"
              >
                {notebook.title}
              </button>
            )}
            <div className="flex items-center gap-2 text-[11px] text-[#7A7267] dark:text-[#A39B8F]">
              <span className="hidden truncate sm:inline">{breadcrumb}</span>
              <span className="hidden text-[#C5BCAE] sm:inline dark:text-[#574F44]">·</span>
              <SyncStatusIndicator
                status={headerSyncState.status}
                label={headerSyncState.label}
                detail={headerSyncState.detail}
                compact
                onRetry={onRetrySync}
              />
            </div>
          </div>
        </div>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-1.5">
          <div className="flex border border-[#DDD5C7] bg-white dark:border-[#322D26] dark:bg-[#131210]">
            {(
              [
                { id: 'single', label: 'Single', icon: Square, desktopOnly: false },
                { id: 'continuous', label: 'Scroll', icon: Rows3, desktopOnly: false },
                { id: 'split', label: 'Split', icon: Columns2, desktopOnly: true },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = viewMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewMode(item.id)}
                  aria-label={`${item.label} view`}
                  aria-pressed={active}
                  className={`${item.desktopOnly ? 'hidden sm:inline-flex' : 'inline-flex'} items-center gap-1 px-2 py-1.5 text-[11px] font-medium transition-colors sm:px-2.5 ${
                    active
                      ? 'bg-[#1B3A32] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'text-[#554E45] hover:bg-[#F3EFE6] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{item.label}</span>
                </button>
              );
            })}
          </div>

          <button
            ref={styleBtnRef}
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-label="Sheet style settings"
            aria-pressed={inspectorOpen}
            aria-expanded={inspectorOpen}
            aria-controls="notebook-style-inspector"
            title="Sheet style settings (ruling, tint, spacing, orientation, height)"
            className={`inline-flex h-8 items-center gap-1.5 border px-2.5 text-xs font-medium transition-colors ${
              inspectorOpen
                ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'border-[#DDD5C7] bg-white text-[#3F3A33] hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Style</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf || activeSheets.length === 0}
            aria-label="Export notebook as PDF"
            className="inline-flex h-8 items-center gap-1.5 border border-[#DDD5C7] bg-white px-2.5 text-xs font-medium text-[#3F3A33] transition-colors hover:border-[#1B3A32] disabled:opacity-50 dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{exportingPdf ? 'Exporting…' : 'PDF'}</span>
          </button>

          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              title={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex h-8 w-8 items-center justify-center border border-[#DDD5C7] bg-white text-[#3F3A33] transition-colors hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </header>

      {/* Secondary Tool Ribbon */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[#DED6C7] bg-[#F5F1E9] px-3 py-1.5 sm:px-4 dark:border-[#2A2620] dark:bg-[#1B1916]">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'pan', label: 'Pan', icon: Hand },
              { id: 'pen', label: 'Pen', icon: PenLine },
              { id: 'highlighter', label: 'Highlight', icon: Highlighter },
              { id: 'eraser', label: 'Eraser', icon: Eraser },
              { id: 'text', label: 'Text', icon: Type },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={`${item.label} tool`}
                aria-pressed={active}
                onClick={() => {
                  selectTool(item.id);
                  if (item.id === 'pen' && openPopover !== 'pen' && tool === 'pen') {
                    setOpenPopover('pen');
                  } else if (
                    item.id === 'highlighter' &&
                    openPopover !== 'highlighter' &&
                    tool === 'highlighter'
                  ) {
                    setOpenPopover('highlighter');
                  } else if (
                    item.id === 'eraser' &&
                    openPopover !== 'eraser' &&
                    tool === 'eraser'
                  ) {
                    setOpenPopover('eraser');
                  } else {
                    setOpenPopover('none');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#1B3A32] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#4A443C] hover:bg-[#E9E2D4] dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}

          {(tool === 'pen' || tool === 'highlighter' || tool === 'eraser') && (
            <button
              type="button"
              aria-expanded={openPopover === tool}
              onClick={() =>
                setOpenPopover((curr) =>
                  curr === tool ? 'none' : tool
                )
              }
              className="ml-1 border border-[#D4CCC0] bg-white px-2 py-1 text-[11px] font-medium text-[#4A443C] hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]"
            >
              Options
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={activeHistoryCounts.undo === 0}
            aria-label="Undo"
            className="inline-flex h-7 w-7 items-center justify-center text-[#4A443C] hover:bg-[#E9E2D4] disabled:opacity-35 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={activeHistoryCounts.redo === 0}
            aria-label="Redo"
            className="inline-flex h-7 w-7 items-center justify-center text-[#4A443C] hover:bg-[#E9E2D4] disabled:opacity-35 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tool Popovers */}
      {openPopover === 'pen' && (
        <div className="border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-3 shadow-sm dark:border-[#2A2620] dark:bg-[#191714]">
          <div className="mx-auto max-w-4xl">
            <PenToolbarControls
              penColor={penColor}
              onChangeColor={setPenColor}
              recentColors={[penColor]}
              penWidth={penWidth}
              onChangeWidth={setPenWidth}
              penOpacity={penOpacity}
              onChangeOpacity={setPenOpacity}
              penStyle={penStyle}
              onChangeStyle={setPenStyle}
              penShape={penShape}
              onChangeShape={setPenShape}
              smoothing={penSmoothing}
              onChangeSmoothing={setPenSmoothing}
              palmRejection={palmRejection}
              onTogglePalmRejection={handleTogglePalmRejection}
              favorites={penFavorites}
              onSaveFavorite={handleSavePenFavorite}
              onApplyFavorite={(preset) => {
                setPenColor(preset.color);
                setPenWidth(preset.width);
                setPenOpacity(preset.opacity);
                setPenStyle(preset.style);
              }}
              onRemoveFavorite={(id) => {
                setPenFavorites((prev) => {
                  const next = prev.filter((x) => x.id !== id);
                  writeLocalJson('the_library_pen_favs_v1', next);
                  return next;
                });
              }}
            />
          </div>
        </div>
      )}

      {openPopover === 'highlighter' && (
        <div className="border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-3 shadow-sm dark:border-[#2A2620] dark:bg-[#191714]">
          <div className="mx-auto max-w-4xl">
            <HighlighterToolbarControls
              highlightColor={highlightColor}
              onChangeColor={setHighlightColor}
              recentColors={[highlightColor]}
              highlightWidth={highlightWidth}
              onChangeWidth={setHighlightWidth}
              highlightOpacity={highlightOpacity}
              onChangeOpacity={setHighlightOpacity}
              highlightSnap={false}
              onChangeSnap={() => undefined}
              markupStyle={markupStyle}
              onChangeMarkupStyle={(style) => {
                setMarkupStyle(style);
                setHighlightOpacity(getHighlightDefaultOpacity(style));
              }}
              highlightTag={null}
              onChangeTag={() => undefined}
              favorites={hlFavorites}
              onSaveFavorite={handleSaveHlFavorite}
              onApplyFavorite={(preset) => {
                setHighlightColor(preset.color);
                setHighlightWidth(preset.width);
                setHighlightOpacity(preset.opacity);
                setMarkupStyle(preset.markupStyle);
              }}
              onRemoveFavorite={(id) => {
                setHlFavorites((prev) => {
                  const next = prev.filter((x) => x.id !== id);
                  writeLocalJson('the_library_hl_favs_v1', next);
                  return next;
                });
              }}
              showSnap={false}
              showTag={false}
            />
          </div>
        </div>
      )}

      {openPopover === 'eraser' && (
        <div className="flex flex-wrap items-center gap-4 border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-2.5 text-xs dark:border-[#2A2620] dark:bg-[#191714]">
          <div className="flex items-center gap-1">
            {(['stroke', 'partial', 'region'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={eraserMode === m}
                onClick={() => setEraserMode(m)}
                className={`px-2.5 py-1 capitalize ${
                  eraserMode === m
                    ? 'bg-[#1B3A32] font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'border border-[#D8D0C2] bg-white text-[#4A443C] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0]'
                }`}
              >
                {m === 'region' ? 'Area' : m}
              </button>
            ))}
          </div>
          {eraserMode === 'region' ? (
            <span className="text-[11px] text-[#6B645A] dark:text-[#A39B8F]">
              Drag a box to erase inside
            </span>
          ) : (
            <label className="flex items-center gap-2 text-[#554E45] dark:text-[#C4BCB0]">
              Size
              <input
                type="range"
                min={8}
                max={64}
                value={eraserSize}
                onChange={(e) => setEraserSize(Number(e.target.value))}
                className="accent-[#1B3A32] dark:accent-[#C9A96E]"
              />
              <span className="w-6 font-mono text-[10px] tabular-nums">{eraserSize}</span>
            </label>
          )}
          <div className="flex items-center gap-3">
            {(['pen', 'highlighter', 'text'] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-1 capitalize text-[#4A443C] dark:text-[#C4BCB0]">
                <input
                  type="checkbox"
                  checked={eraserFilter[k]}
                  onChange={(e) =>
                    setEraserFilter((prev) => ({ ...prev, [k]: e.target.checked }))
                  }
                  className="accent-[#1B3A32] dark:accent-[#C9A96E]"
                />
                {k}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Sheet Rail */}
        {railOpen && (
          <aside
            id="notebook-sheets-rail"
            className="hidden w-60 shrink-0 border-r border-[#DED6C7] md:block dark:border-[#2A2620]"
          >
            {railContent}
          </aside>
        )}

        {/* Mobile Sheet Drawer */}
        <AnimatePresence initial={false}>
          {isMobileViewport && mobileRailOpen && (
            <React.Fragment key="mobile-rail-layer">
              <motion.div
                key="mobile-rail-backdrop"
                aria-hidden="true"
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReducedMotion || !isMobileViewport ? undefined : { opacity: 0, pointerEvents: 'none' }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-0 z-40 bg-[#1B1917]/45 md:hidden"
                onClick={() => {
                  setMobileRailOpen(false);
                  requestAnimationFrame(() => railBtnRef.current?.focus());
                }}
              />
              <motion.aside
                key="mobile-rail-panel"
                id="notebook-mobile-sheets-rail"
                aria-label="Notebook sheets drawer"
                initial={prefersReducedMotion ? false : { x: '-100%' }}
                animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
                exit={
                  prefersReducedMotion || !isMobileViewport
                    ? undefined
                    : { x: '-100%', pointerEvents: 'none' }
                }
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-y-0 left-0 z-50 h-full w-72 border-r border-[#DED6C7] shadow-xl md:hidden dark:border-[#2A2620]"
              >
                {railContent}
              </motion.aside>
            </React.Fragment>
          )}
        </AnimatePresence>

        {/* Canvas Stage */}
        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs text-[#6B645A] dark:text-[#A39B8F]">
              Loading notebook sheets…
            </div>
          ) : !activeSheet ? (
            <div className="mx-auto mt-16 max-w-sm border border-dashed border-[#CBC1B0] bg-[#FAF8F4] p-8 text-center dark:border-[#3A342C] dark:bg-[#191714]">
              <FilePlus2 className="mx-auto h-6 w-6 text-[#8A8175] dark:text-[#A39B8F]" />
              <p className="mt-2 font-serif text-base font-medium text-[#1B1917] dark:text-[#F2EFE7]">
                No sheets yet
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleAddSheet(notebook.notebookMeta?.defaultPaperStyle ?? 'lined')
                }
                className="mt-4 bg-[#1B3A32] px-4 py-2 text-xs font-semibold text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]"
              >
                Add First Sheet
              </button>
            </div>
          ) : viewMode === 'single' ? (
            <div className="space-y-4">
              {renderSheetCanvas(activeSheet, activeSheets.findIndex((s) => s.id === activeSheet.id))}
            </div>
          ) : viewMode === 'split' ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              {renderSheetCanvas(activeSheet, activeSheets.findIndex((s) => s.id === activeSheet.id), true)}
              {splitSheet ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-end gap-2 px-1">
                    <span className="text-[11px] text-[#7A7267] dark:text-[#A39B8F]">Right sheet:</span>
                    <select
                      value={splitSheet.id}
                      onChange={(e) => setSplitSheetId(e.target.value)}
                      className="border border-[#D8D0C2] bg-white px-2 py-1 text-xs text-[#1B1917] focus:outline-none dark:border-[#322D26] dark:bg-[#191714] dark:text-[#F2EFE7]"
                    >
                      {activeSheets
                        .filter((s) => s.id !== activeSheet.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                    </select>
                  </div>
                  {renderSheetCanvas(splitSheet, activeSheets.findIndex((s) => s.id === splitSheet.id), true)}
                </div>
              ) : (
                <div className="flex min-h-[260px] flex-col items-center justify-center border border-dashed border-[#CBC1B0] bg-[#FAF8F4]/70 p-8 text-center dark:border-[#3A342C] dark:bg-[#191714]/80">
                  <Layers className="h-5 w-5 text-[#8A8175] dark:text-[#A39B8F]" />
                  <p className="mt-2 text-xs text-[#6B645A] dark:text-[#A39B8F]">
                    Add a second sheet to compare notes side by side.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAddSheet(
                        notebook.notebookMeta?.defaultPaperStyle ?? activeSheet.paperStyle ?? 'lined'
                      )
                    }
                    className="mt-3 bg-[#1B3A32] px-3 py-1.5 text-xs font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]"
                  >
                    Add Second Sheet
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-8 pb-16">
              {activeSheets.map((sheet, idx) => {
                const isNear =
                  idx < 3 || sheet.id === activeSheet.id || Boolean(visibleContinuousIds[sheet.id]);
                if (!isNear) {
                  const dims = computeNotebookSheetDimensions({
                    orientation: sheet.orientation ?? notebook.notebookMeta?.defaultOrientation ?? 'portrait',
                    heightScale: sheet.heightScale,
                  });
                  return (
                    <div
                      key={sheet.id}
                      data-sheet-slot={sheet.id}
                      data-sheet-id={sheet.id}
                      className="mx-auto flex items-center justify-center border border-dashed border-[#D3CBBB] bg-[#FAF8F4]/60 text-xs text-[#8A8175] dark:border-[#3A342C] dark:bg-[#191714]/60 dark:text-[#A39B8F]"
                      style={{ width: '100%', maxWidth: dims.widthPx, height: Math.min(dims.heightPx, 420) }}
                    >
                      {sheet.title}
                    </div>
                  );
                }
                return renderSheetCanvas(sheet, idx);
              })}
            </div>
          )}
        </main>

        {/* Sheet Style Inspector */}
        <AnimatePresence initial={false}>
          {inspectorOpen && activeSheet && (
            <React.Fragment key="style-inspector-layer">
              <motion.div
                key="style-inspector-backdrop"
                aria-hidden="true"
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, pointerEvents: 'none' }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => {
                  setInspectorOpen(false);
                  requestAnimationFrame(() => styleBtnRef.current?.focus());
                }}
                className="absolute inset-0 z-20 bg-[#1B1917]/35 lg:hidden"
              />
              <motion.aside
                key="style-inspector-panel"
                id="notebook-style-inspector"
                aria-label="Sheet style settings"
                initial={
                  prefersReducedMotion
                    ? false
                    : isOverlayInspector
                    ? { x: '100%' }
                    : { opacity: 0, x: 12 }
                }
                animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? undefined
                    : isOverlayInspector
                    ? { x: '100%', pointerEvents: 'none' }
                    : { opacity: 0, x: 12, pointerEvents: 'none' }
                }
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-y-0 right-0 z-30 w-72 overflow-y-auto border-l border-[#DED6C7] bg-[#FAF8F4] p-4 shadow-xl lg:static lg:shadow-none dark:border-[#2A2620] dark:bg-[#191714]"
              >
              <div className="flex items-center justify-between border-b border-[#E3DCCE] pb-2.5 dark:border-[#2A2620]">
                <div className="flex items-center gap-2">
                  <Grid3X3 className="h-4 w-4 text-[#1B3A32] dark:text-[#C9A96E]" />
                  <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1B1917] dark:text-[#F2EFE7]">
                    Sheet Style
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInspectorOpen(false);
                    requestAnimationFrame(() => styleBtnRef.current?.focus());
                  }}
                  aria-label="Close sheet inspector"
                  className="p-1 text-[#6B645A] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-5 text-xs">
                <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#A39B8F]">
                    Paper Ruling
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['blank', 'lined', 'dotted', 'grid'] as const).map((st) => {
                      const active = activeSheet.paperStyle === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            void handlePatchSheet(activeSheet.id, {
                              paperStyle: st,
                              showMarginLine:
                                st === 'lined' ? Boolean(activeSheet.showMarginLine ?? true) : false,
                            })
                          }
                          className={`border px-2.5 py-2 font-medium transition-colors ${
                            active
                              ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                              : 'border-[#D8D0C2] bg-white text-[#3F3A33] hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]'
                          }`}
                        >
                          {getNotebookDefaultStyleLabel(st)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#A39B8F]">
                    Paper Tint
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {PAPER_COLOR_OPTIONS.map((swatch) => {
                      const active = (activeSheet.paperColor ?? 'cream') === swatch.id;
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          onClick={() =>
                            void handlePatchSheet(activeSheet.id, { paperColor: swatch.id as PaperColor })
                          }
                          className={`flex flex-col items-center gap-1 border p-1.5 text-[10px] ${
                            active
                              ? 'border-[#1B3A32] bg-[#EFF4F1] dark:border-[#C9A96E] dark:bg-[#C9A96E]/15'
                              : 'border-[#E2DACB] bg-white dark:border-[#322D26] dark:bg-[#131210]'
                          }`}
                        >
                          <span
                            className="flex h-6 w-full items-center justify-center border"
                            style={{ backgroundColor: swatch.bg, borderColor: swatch.swatchBorder }}
                          >
                            {active && (
                              <Check
                                className="h-3 w-3"
                                style={{ color: swatch.isDark ? '#FAF8F4' : '#1B3A32' }}
                              />
                            )}
                          </span>
                          <span className="truncate text-[#4A443C] dark:text-[#C4BCB0]">
                            {swatch.label.split(' ')[1] || swatch.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#A39B8F]">
                    Line / Grid Spacing
                  </p>
                  <div className="flex border border-[#D8D0C2] bg-white dark:border-[#322D26] dark:bg-[#131210]">
                    {PAPER_SPACING_OPTIONS.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() =>
                          void handlePatchSheet(activeSheet.id, { lineSpacing: sp.id as PaperSpacing })
                        }
                        className={`flex-1 py-1.5 text-[11px] font-medium ${
                          (activeSheet.lineSpacing ?? 'normal') === sp.id
                            ? 'bg-[#1B3A32] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'text-[#554E45] hover:bg-[#F3EFE6] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]'
                        }`}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#A39B8F]">
                    Orientation
                  </p>
                  <div className="flex border border-[#D8D0C2] bg-white dark:border-[#322D26] dark:bg-[#131210]">
                    {(['portrait', 'landscape'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() =>
                          void handlePatchSheet(activeSheet.id, {
                            orientation: ori as SheetOrientation,
                          })
                        }
                        className={`flex-1 py-1.5 text-[11px] font-medium capitalize ${
                          (activeSheet.orientation ?? 'portrait') === ori
                            ? 'bg-[#1B3A32] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'text-[#554E45] hover:bg-[#F3EFE6] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]'
                        }`}
                      >
                        {ori}
                      </button>
                    ))}
                  </div>
                </div>

                {activeSheet.paperStyle === 'lined' && (
                  <label className="flex cursor-pointer items-center justify-between border border-[#E2DACB] bg-white px-3 py-2 dark:border-[#322D26] dark:bg-[#131210]">
                    <span className="text-[#3F3A33] dark:text-[#D4CCC0]">Left margin line</span>
                    <input
                      type="checkbox"
                      checked={Boolean(activeSheet.showMarginLine)}
                      onChange={(e) =>
                        void handlePatchSheet(activeSheet.id, {
                          showMarginLine: e.target.checked,
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#1B3A32] dark:accent-[#C9A96E]"
                    />
                  </label>
                )}

                <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#A39B8F]">
                    Sheet Height
                  </p>
                  <div className="grid grid-cols-5 gap-1">
                    {HEIGHT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleRequestHeightChange(activeSheet, preset)}
                        className={`border py-1.5 text-[11px] font-medium ${
                          Math.abs((activeSheet.heightScale || 1.4) - preset) < 0.05
                            ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'border-[#D8D0C2] bg-white text-[#4A443C] hover:border-[#1B3A32] dark:border-[#322D26] dark:bg-[#131210] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]'
                        }`}
                      >
                        {preset}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.aside>
            </React.Fragment>
          )}
        </AnimatePresence>
      </div>

      {/* Height Shrink Warning Modal */}
      {pendingShrink && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1917]/50 p-4"
        >
          <div className="w-full max-w-sm border border-[#DFD8CB] bg-[#FAF8F4] p-5 shadow-xl dark:border-[#322D26] dark:bg-[#191714]">
            <h3 className="font-serif text-base font-semibold text-[#1B1917] dark:text-[#F2EFE7]">
              Shorten this sheet?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#554E45] dark:text-[#C4BCB0]">
              {pendingShrink.wouldClampCount} item
              {pendingShrink.wouldClampCount === 1 ? '' : 's'} near the bottom edge would be
              compressed to fit {pendingShrink.nextHeightScale}× height.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingShrink(null)}
                className="px-3 py-1.5 text-xs text-[#6B645A] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
              >
                Keep Current Height
              </button>
              <button
                type="button"
                onClick={confirmHeightShrink}
                className="bg-[#6E2B2A] px-3 py-1.5 text-xs font-semibold text-[#FAF8F4] dark:bg-[#9E3F3D]"
              >
                Shorten Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Undo Archive Toast & Notices */}
      {(undoArchiveSheet || notice) && (
        <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex flex-col items-end gap-2">
          {undoArchiveSheet && (
            <div className="pointer-events-auto flex items-center gap-3 border border-[#D8D0C2] bg-[#1B1917] px-4 py-2.5 text-xs text-[#FAF8F4] shadow-lg dark:border-[#3A342C] dark:bg-[#24211C]">
              <span>Archived &ldquo;{undoArchiveSheet.title}&rdquo;</span>
              <button
                type="button"
                onClick={() => void handleRestoreSheet(undoArchiveSheet)}
                className="font-semibold text-[#DFC487] underline underline-offset-2"
              >
                Undo
              </button>
            </div>
          )}
          {notice && (
            <div className="pointer-events-auto border border-[#D8D0C2] bg-[#FAF8F4] px-4 py-2 text-xs text-[#2A251F] shadow-md dark:border-[#3A342C] dark:bg-[#191714] dark:text-[#F2EFE7]">
              {notice}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
