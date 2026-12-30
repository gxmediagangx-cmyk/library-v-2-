'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  MoreHorizontal,
  PanelLeft,
  PenLine,
  Plus,
  Redo2,
  Rows3,
  SlidersHorizontal,
  Square,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AnnotationTool,
  BookMetaRecord,
  EraserFilter,
  EraserMode,
  HighlightTag,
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
} from '@/lib/notebookEngine';
import {
  analyzeSheetHeightShrink,
  rescaleUnifiedSheetHeight,
} from '@/lib/unifiedSheets';
import { DEFAULT_TEXT_STYLE } from '@/lib/studySpaceEngine';
import {
  exportNotebookToPdf,
  triggerBrowserPdfDownload,
} from '@/lib/pdfExport';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';
import { PenToolbarControls } from './PenToolbarControls';
import { HighlighterToolbarControls } from './HighlighterToolbarControls';
import { SyncStatusIndicator } from './SyncStatusIndicator';

type NotebookViewMode = 'single' | 'continuous' | 'split';

interface HistorySnapshot {
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
}

const HEIGHT_PRESETS = [1, 1.4, 2, 3, 4] as const;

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
  const [inspectorOpen, setInspectorOpen] = useState(false);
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
  const [palmRejection, setPalmRejection] = useState(false);
  const [highlightColor, setHighlightColor] = useState('#EED27C');
  const [highlightWidth, setHighlightWidth] = useState(22);
  const [highlightOpacity, setHighlightOpacity] = useState(0.45);
  const [markupStyle, setMarkupStyle] = useState<MarkupStyle>('highlight');
  const [highlightSnap, setHighlightSnap] = useState(false);
  const [highlightTag, setHighlightTag] = useState<HighlightTag | null>(null);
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
  const undoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOutboxKeysRef = useRef(pendingOutboxKeys);

  useEffect(() => {
    sheetsRef.current = sheets;
  }, [sheets]);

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
    return () => {
      flushPendingSheetSaves();
      if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [flushPendingSheetSaves]);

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

  const handleSurfaceChange = useCallback(
    (sheetId: string, next: { strokes: StrokeAnnotation[]; textNotes: TextAnnotation[] }) => {
      const target = sheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      const undoStack = undoStacksRef.current.get(sheetId) ?? [];
      undoStack.push({ strokes: target.strokes, textNotes: target.textNotes });
      if (undoStack.length > 40) undoStack.shift();
      undoStacksRef.current.set(sheetId, undoStack);
      redoStacksRef.current.set(sheetId, []);
      updateHistoryCounts(sheetId);

      const updated: SolvingSheetRecord = {
        ...target,
        strokes: next.strokes,
        textNotes: next.textNotes,
        updatedAt: Date.now(),
      };
      setSheets((prev) => prev.map((s) => (s.id === sheetId ? updated : s)));
      scheduleSheetSave(updated);
    },
    [scheduleSheetSave, updateHistoryCounts]
  );

  const handleUndo = useCallback(() => {
    if (!activeSheet) return;
    const undoStack = undoStacksRef.current.get(activeSheet.id) ?? [];
    const previous = undoStack.pop();
    if (!previous) return;
    const redoStack = redoStacksRef.current.get(activeSheet.id) ?? [];
    redoStack.push({ strokes: activeSheet.strokes, textNotes: activeSheet.textNotes });
    redoStacksRef.current.set(activeSheet.id, redoStack);
    updateHistoryCounts(activeSheet.id);

    const updated: SolvingSheetRecord = {
      ...activeSheet,
      strokes: previous.strokes,
      textNotes: previous.textNotes,
      updatedAt: Date.now(),
    };
    setSheets((prev) => prev.map((s) => (s.id === activeSheet.id ? updated : s)));
    scheduleSheetSave(updated);
  }, [activeSheet, scheduleSheetSave, updateHistoryCounts]);

  const handleRedo = useCallback(() => {
    if (!activeSheet) return;
    const redoStack = redoStacksRef.current.get(activeSheet.id) ?? [];
    const restored = redoStack.pop();
    if (!restored) return;
    const undoStack = undoStacksRef.current.get(activeSheet.id) ?? [];
    undoStack.push({ strokes: activeSheet.strokes, textNotes: activeSheet.textNotes });
    undoStacksRef.current.set(activeSheet.id, undoStack);
    updateHistoryCounts(activeSheet.id);

    const updated: SolvingSheetRecord = {
      ...activeSheet,
      strokes: restored.strokes,
      textNotes: restored.textNotes,
      updatedAt: Date.now(),
    };
    setSheets((prev) => prev.map((s) => (s.id === activeSheet.id ? updated : s)));
    scheduleSheetSave(updated);
  }, [activeSheet, scheduleSheetSave, updateHistoryCounts]);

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
      const { created, updated } = duplicateNotebookSheet(source, sheetsRef.current);
      setSheets(updated);
      setActiveSheetId(created.id);
      await persistSheetNow(created);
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
        <div className="mb-1.5 flex w-full items-center justify-between gap-2 px-1 text-[11px] text-[#6B645A]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8A8175]">
              {String(idx + 1).padStart(2, '0')}
            </span>
            <span className="truncate font-serif text-xs font-medium text-[#2A251F]">
              {sheet.title}
            </span>
            <span className="text-[10px] uppercase tracking-[0.08em] text-[#8A8175]">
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
            onChange={(next) => handleSurfaceChange(sheet.id, next)}
          />
        </div>
      </div>
    );
  };

  const railContent = (
    <div className="flex h-full flex-col bg-[#F5F1E9]">
      <div className="flex items-center justify-between border-b border-[#E3DCCE] px-3.5 py-2.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6B645A]">
          Sheets ({activeSheets.length})
        </span>
        <button
          type="button"
          onClick={() => setMobileRailOpen(false)}
          aria-label="Close sheets sidebar"
          className="p-1 text-[#6B645A] hover:text-[#1B1917] md:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Add Sheet Buttons */}
      <div className="border-b border-[#E3DCCE] p-3">
        <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#8A8175]">
          Quick Add Sheet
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
              className="inline-flex items-center justify-center gap-1 border border-[#D8D0C2] bg-white px-2 py-1.5 text-[11px] font-medium text-[#2A251F] transition-colors hover:border-[#1B3A32] hover:bg-[#EFF4F1]"
            >
              <Plus className="h-3 w-3 text-[#1B3A32]" />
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
                  ? 'border-[#1B3A32] bg-white shadow-sm'
                  : 'border-[#E5DEC9] bg-[#FAF8F4] hover:border-[#CBC1B0]'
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
                      className="w-full border border-[#1B3A32] bg-white px-1.5 py-0.5 text-xs focus:outline-none"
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
                      className="w-full truncate text-left text-xs font-medium text-[#1B1917]"
                    >
                      {idx + 1}. {sheet.title}
                    </button>
                  )}

                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[#7A7267]">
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
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === activeSheets.length - 1}
                      onClick={() => void handleReorderSheet(sheet.id, 'down')}
                      aria-label={`Move ${sheet.title} down`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicateSheet(sheet)}
                      aria-label={`Duplicate ${sheet.title}`}
                      className="p-1 text-[#6B645A] hover:text-[#1B1917]"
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
                      className="p-1 text-[#6B645A] hover:text-[#1B1917]"
                    >
                      <MoreHorizontal className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleArchiveSheet(sheet)}
                      aria-label={`Archive ${sheet.title}`}
                      className="ml-auto p-1 text-[#7A7267] hover:text-[#6E2B2A]"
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
          <div className="mt-3 border-t border-[#E3DCCE] pt-2">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="flex w-full items-center justify-between px-1 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7A7267] hover:text-[#1B1917]"
            >
              <span>Archived ({archivedSheets.length})</span>
              <span>{showArchived ? 'Hide' : 'Show'}</span>
            </button>
            {showArchived && (
              <div className="mt-1.5 space-y-1">
                {archivedSheets.map((sheet) => (
                  <div
                    key={sheet.id}
                    className="flex items-center justify-between gap-2 border border-dashed border-[#D6CEC0] bg-[#FAF8F4]/70 px-2 py-1.5 text-[11px]"
                  >
                    <span className="truncate text-[#6B645A]">{sheet.title}</span>
                    <button
                      type="button"
                      onClick={() => void handleRestoreSheet(sheet)}
                      aria-label={`Restore ${sheet.title}`}
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-[#1B3A32] hover:underline"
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
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#ECE7DC] text-[#1B1917]">
      {/* Studio Header */}
      <header className="relative z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#DED6C7] bg-[#FAF8F4] px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              flushPendingSheetSaves();
              onBack();
            }}
            aria-label="Back to library"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-[#4A443C] hover:text-[#1B1917]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Library</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                setMobileRailOpen(true);
              } else {
                setRailOpen((v) => !v);
              }
            }}
            aria-label="Toggle sheets panel"
            className="inline-flex h-8 w-8 items-center justify-center border border-[#DDD5C7] bg-white text-[#4A443C] hover:border-[#1B3A32]"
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
                className="w-44 border border-[#1B3A32] bg-white px-2 py-0.5 font-serif text-sm font-semibold focus:outline-none sm:w-64"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(notebook.title);
                  setEditingTitle(true);
                }}
                title="Click to rename notebook"
                className="block max-w-[180px] truncate text-left font-serif text-base font-semibold leading-tight text-[#1B1917] hover:underline sm:max-w-xs"
              >
                {notebook.title}
              </button>
            )}
            <div className="flex items-center gap-2 text-[11px] text-[#7A7267]">
              <span className="hidden truncate sm:inline">{breadcrumb}</span>
              <span className="hidden text-[#C5BCAE] sm:inline">·</span>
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
          <div className="hidden border border-[#DDD5C7] bg-white sm:flex">
            {(
              [
                { id: 'single', label: 'Single', icon: Square },
                { id: 'continuous', label: 'Scroll', icon: Rows3 },
                { id: 'split', label: 'Split', icon: Columns2 },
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
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                    active ? 'bg-[#1B3A32] text-[#FAF8F4]' : 'text-[#554E45] hover:bg-[#F3EFE6]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{item.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-label="Sheet style settings"
            className={`inline-flex h-8 items-center gap-1.5 border px-2.5 text-xs font-medium transition-colors ${
              inspectorOpen
                ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4]'
                : 'border-[#DDD5C7] bg-white text-[#3F3A33] hover:border-[#1B3A32]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Sheet</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf || activeSheets.length === 0}
            aria-label="Export notebook as PDF"
            className="inline-flex h-8 items-center gap-1.5 border border-[#DDD5C7] bg-white px-2.5 text-xs font-medium text-[#3F3A33] transition-colors hover:border-[#1B3A32] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{exportingPdf ? 'Exporting…' : 'PDF'}</span>
          </button>
        </div>
      </header>

      {/* Secondary Tool Ribbon */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[#DED6C7] bg-[#F5F1E9] px-3 py-1.5 sm:px-4">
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
                onClick={() => {
                  setTool(item.id);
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
                    ? 'bg-[#1B3A32] text-[#FAF8F4]'
                    : 'text-[#4A443C] hover:bg-[#E9E2D4]'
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
              onClick={() =>
                setOpenPopover((curr) =>
                  curr === tool ? 'none' : tool
                )
              }
              className="ml-1 border border-[#D4CCC0] bg-white px-2 py-1 text-[11px] font-medium text-[#4A443C] hover:border-[#1B3A32]"
            >
              Options
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {activeSheet && (
            <div className="hidden items-center gap-1 border-r border-[#D8D0C2] pr-2 lg:flex">
              {(['blank', 'lined', 'dotted', 'grid'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    void handlePatchSheet(activeSheet.id, {
                      paperStyle: st,
                      showMarginLine: st === 'lined' ? Boolean(activeSheet.showMarginLine ?? true) : false,
                    })
                  }
                  className={`px-2 py-1 text-[11px] transition-colors ${
                    activeSheet.paperStyle === st
                      ? 'bg-[#2A251F] font-semibold text-[#FAF8F4]'
                      : 'text-[#6B645A] hover:bg-[#E9E2D4]'
                  }`}
                >
                  {getNotebookDefaultStyleLabel(st)}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleUndo}
            disabled={activeHistoryCounts.undo === 0}
            aria-label="Undo"
            className="inline-flex h-7 w-7 items-center justify-center text-[#4A443C] hover:bg-[#E9E2D4] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={activeHistoryCounts.redo === 0}
            aria-label="Redo"
            className="inline-flex h-7 w-7 items-center justify-center text-[#4A443C] hover:bg-[#E9E2D4] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tool Popovers */}
      {openPopover === 'pen' && (
        <div className="border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-3 shadow-sm">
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
              onTogglePalmRejection={setPalmRejection}
              favorites={[]}
              onSaveFavorite={() => undefined}
              onApplyFavorite={() => undefined}
              onRemoveFavorite={() => undefined}
            />
          </div>
        </div>
      )}

      {openPopover === 'highlighter' && (
        <div className="border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-3 shadow-sm">
          <div className="mx-auto max-w-4xl">
            <HighlighterToolbarControls
              highlightColor={highlightColor}
              onChangeColor={setHighlightColor}
              recentColors={[highlightColor]}
              highlightWidth={highlightWidth}
              onChangeWidth={setHighlightWidth}
              highlightOpacity={highlightOpacity}
              onChangeOpacity={setHighlightOpacity}
              highlightSnap={highlightSnap}
              onChangeSnap={setHighlightSnap}
              markupStyle={markupStyle}
              onChangeMarkupStyle={setMarkupStyle}
              highlightTag={highlightTag}
              onChangeTag={setHighlightTag}
              favorites={[]}
              onSaveFavorite={() => undefined}
              onApplyFavorite={() => undefined}
              onRemoveFavorite={() => undefined}
            />
          </div>
        </div>
      )}

      {openPopover === 'eraser' && (
        <div className="flex flex-wrap items-center gap-4 border-b border-[#DED6C7] bg-[#FAF8F4] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-1">
            {(['stroke', 'partial', 'region'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setEraserMode(m)}
                className={`px-2.5 py-1 capitalize ${
                  eraserMode === m
                    ? 'bg-[#1B3A32] font-medium text-[#FAF8F4]'
                    : 'border border-[#D8D0C2] bg-white text-[#4A443C]'
                }`}
              >
                {m === 'region' ? 'Area' : m}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[#554E45]">
            Size
            <input
              type="range"
              min={8}
              max={64}
              value={eraserSize}
              onChange={(e) => setEraserSize(Number(e.target.value))}
              className="accent-[#1B3A32]"
            />
          </label>
          <div className="flex items-center gap-3">
            {(['pen', 'highlighter', 'text'] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-1 capitalize text-[#4A443C]">
                <input
                  type="checkbox"
                  checked={eraserFilter[k]}
                  onChange={(e) =>
                    setEraserFilter((prev) => ({ ...prev, [k]: e.target.checked }))
                  }
                  className="accent-[#1B3A32]"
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
          <aside className="hidden w-60 shrink-0 border-r border-[#DED6C7] md:block">
            {railContent}
          </aside>
        )}

        {/* Mobile Sheet Drawer */}
        {mobileRailOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div
              className="fixed inset-0 bg-[#1B1917]/45"
              onClick={() => setMobileRailOpen(false)}
            />
            <aside className="relative z-10 h-full w-72 border-r border-[#DED6C7] shadow-xl">
              {railContent}
            </aside>
          </div>
        )}

        {/* Canvas Stage */}
        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs text-[#6B645A]">
              Loading notebook sheets…
            </div>
          ) : !activeSheet ? (
            <div className="mx-auto mt-16 max-w-sm border border-dashed border-[#CBC1B0] bg-[#FAF8F4] p-8 text-center">
              <FilePlus2 className="mx-auto h-6 w-6 text-[#8A8175]" />
              <p className="mt-2 font-serif text-base font-medium text-[#1B1917]">
                No sheets yet
              </p>
              <button
                type="button"
                onClick={() => void handleAddSheet('lined')}
                className="mt-4 bg-[#1B3A32] px-4 py-2 text-xs font-semibold text-[#FAF8F4]"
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
                    <span className="text-[11px] text-[#7A7267]">Right sheet:</span>
                    <select
                      value={splitSheet.id}
                      onChange={(e) => setSplitSheetId(e.target.value)}
                      className="border border-[#D8D0C2] bg-white px-2 py-1 text-xs focus:outline-none"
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
                <div className="flex min-h-[260px] flex-col items-center justify-center border border-dashed border-[#CBC1B0] bg-[#FAF8F4]/70 p-8 text-center">
                  <Layers className="h-5 w-5 text-[#8A8175]" />
                  <p className="mt-2 text-xs text-[#6B645A]">
                    Add a second sheet to compare notes side by side.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleAddSheet('grid')}
                    className="mt-3 bg-[#1B3A32] px-3 py-1.5 text-xs font-medium text-[#FAF8F4]"
                  >
                    Add Graph Sheet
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
                      className="mx-auto flex items-center justify-center border border-dashed border-[#D3CBBB] bg-[#FAF8F4]/60 text-xs text-[#8A8175]"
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
        {inspectorOpen && activeSheet && (
          <aside className="absolute inset-y-0 right-0 z-30 w-72 overflow-y-auto border-l border-[#DED6C7] bg-[#FAF8F4] p-4 shadow-xl lg:static lg:shadow-none">
            <div className="flex items-center justify-between border-b border-[#E3DCCE] pb-2.5">
              <div className="flex items-center gap-2">
                <Grid3X3 className="h-4 w-4 text-[#1B3A32]" />
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1B1917]">
                  Sheet Style
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close sheet inspector"
                className="p-1 text-[#6B645A] hover:text-[#1B1917]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5 text-xs">
              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A]">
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
                            ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4]'
                            : 'border-[#D8D0C2] bg-white text-[#3F3A33] hover:border-[#1B3A32]'
                        }`}
                      >
                        {getNotebookDefaultStyleLabel(st)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A]">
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
                          active ? 'border-[#1B3A32] bg-[#EFF4F1]' : 'border-[#E2DACB] bg-white'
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
                        <span className="truncate text-[#4A443C]">{swatch.label.split(' ')[1] || swatch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A]">
                  Line / Grid Spacing
                </p>
                <div className="flex border border-[#D8D0C2] bg-white">
                  {PAPER_SPACING_OPTIONS.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        void handlePatchSheet(activeSheet.id, { lineSpacing: sp.id as PaperSpacing })
                      }
                      className={`flex-1 py-1.5 text-[11px] font-medium ${
                        (activeSheet.lineSpacing ?? 'normal') === sp.id
                          ? 'bg-[#1B3A32] text-[#FAF8F4]'
                          : 'text-[#554E45] hover:bg-[#F3EFE6]'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A]">
                  Orientation
                </p>
                <div className="flex border border-[#D8D0C2] bg-white">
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
                          ? 'bg-[#1B3A32] text-[#FAF8F4]'
                          : 'text-[#554E45] hover:bg-[#F3EFE6]'
                      }`}
                    >
                      {ori}
                    </button>
                  ))}
                </div>
              </div>

              {activeSheet.paperStyle === 'lined' && (
                <label className="flex cursor-pointer items-center justify-between border border-[#E2DACB] bg-white px-3 py-2">
                  <span className="text-[#3F3A33]">Left margin line</span>
                  <input
                    type="checkbox"
                    checked={Boolean(activeSheet.showMarginLine)}
                    onChange={(e) =>
                      void handlePatchSheet(activeSheet.id, {
                        showMarginLine: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#1B3A32]"
                  />
                </label>
              )}

              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A]">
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
                          ? 'border-[#1B3A32] bg-[#1B3A32] text-[#FAF8F4]'
                          : 'border-[#D8D0C2] bg-white text-[#4A443C] hover:border-[#1B3A32]'
                      }`}
                    >
                      {preset}×
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Height Shrink Warning Modal */}
      {pendingShrink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1917]/50 p-4">
          <div className="w-full max-w-sm border border-[#DFD8CB] bg-[#FAF8F4] p-5 shadow-xl">
            <h3 className="font-serif text-base font-semibold text-[#1B1917]">
              Shorten this sheet?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#554E45]">
              {pendingShrink.wouldClampCount} item
              {pendingShrink.wouldClampCount === 1 ? '' : 's'} near the bottom edge would be
              compressed to fit {pendingShrink.nextHeightScale}× height.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingShrink(null)}
                className="px-3 py-1.5 text-xs text-[#6B645A] hover:text-[#1B1917]"
              >
                Keep Current Height
              </button>
              <button
                type="button"
                onClick={confirmHeightShrink}
                className="bg-[#6E2B2A] px-3 py-1.5 text-xs font-semibold text-[#FAF8F4]"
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
            <div className="pointer-events-auto flex items-center gap-3 border border-[#D8D0C2] bg-[#1B1917] px-4 py-2.5 text-xs text-[#FAF8F4] shadow-lg">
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
            <div className="pointer-events-auto border border-[#D8D0C2] bg-[#FAF8F4] px-4 py-2 text-xs text-[#2A251F] shadow-md">
              {notice}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
