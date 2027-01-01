'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  Columns2,
  Download,
  Eraser,
  FileUp,
  FlipHorizontal2,
  Hand,
  Highlighter,
  Maximize2,
  Minus,
  Moon,
  PanelRight,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  ScrollText,
  SlidersHorizontal,
  Sun,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  clampPageNumber,
  generateId,
  pageDocId,
} from '@/lib/format';
import {
  enqueueSyncOp,
  enqueueSyncOpsBatch,
  getLocalAnnotatedPageNumbers,
  getLocalPageAnnotation,
  getLocalPagesForBook,
  getLocalPdfBlob,
  getLocalSolvingSheetsForPage,
  getSyncOutboxEntry,
  putLocalPageAnnotation,
  putLocalPdfBlob,
  putLocalSolvingSheet,
  putLocalSolvingSheetsBatch,
  removeSyncOutboxKeyIfUnchanged,
} from '@/lib/localDb';
import {
  pullPageAnnotation,
  pullSolvingSheetsForPage,
  pushPageAnnotation,
  pushSolvingSheet,
} from '@/lib/cloudSync';
import { canAttemptCloudSync, makeOutboxKey } from '@/lib/syncOutbox';
import {
  applyBookPatch,
  BOOK_LAST_PAGE_DEBOUNCE_MS,
  hasPageAnnotationContent,
  shouldAcceptCloudPageDoc,
  shouldAcceptCloudSheet,
} from '@/lib/syncMerge';
import { computePdfFingerprint } from '@/lib/fingerprint';
import {
  buildContinuousLayout,
  clampZoom,
  computeBlankSheetDimensions,
  computeContentZoomAnchorScroll,
  computeContinuousLayerWidth,
  computeFitPageZoom,
  computeFitWidthZoom,
  computePinchPreviewTransform,
  computePinchTargetZoom,
  computeReadingProgress,
  computeTouchDistance,
  computeTouchMidpoint,
  computeVisibleContinuousRange,
  computeWheelZoomDelta,
  DEFAULT_SPLIT_RATIO,
  findActiveContinuousPage,
  getSpreadPages,
  getTintFilter,
  isCleanSingleTap,
  normalizeRotation,
  resolveContinuousScrollTarget,
  resolveSplitLayout,
  rotatePointNorm,
  stepPageByMode,
  stepZoom,
  unrotatePointNorm,
  type PageRotation,
  type PdfOutlineNode,
  type ReaderTint,
  type ReaderViewMode,
  type SplitLayoutMode,
  type UnrotatedPageSize,
} from '@/lib/readerView';
import { clampPoint, findTextNoteAt, simplifyStrokePoints } from '@/lib/annotationEngine';
import {
  buildShapePoints,
  isStrokeStraightLineCandidate,
  smoothPoints,
} from '@/lib/inkEngine';
import {
  buildAreaHighlight,
  getHighlightDefaultOpacity,
  getHighlightDisplayBounds,
  findHighlighterAt,
  isLineMarkupStyle,
  rotateRectNorm,
  snapMultiLineHighlights,
  type TextSpanNorm,
} from '@/lib/highlighterEngine';
import {
  DEFAULT_ERASER_FILTER,
  eraseInRegion,
  eraseStrokesWithFilter,
  findEraserPreviewIds,
  findRegionPreviewIds,
} from '@/lib/eraserEngine';
import {
  createRichTextNote,
  createStickySheet,
  DEFAULT_TEXT_STYLE,
  duplicateTextNote,
  getNextNoteZIndex,
  resolveCalloutDropSide,
  type TextStyleDefaults,
} from '@/lib/studySpaceEngine';
import {
  sameRecordOutsideKeys,
  shouldCoalesceNotebookTextHistory,
  type NotebookTextHistoryState,
} from '@/lib/notebookEngine';
import {
  analyzeSheetHeightShrink,
  applySheetHistorySnapshot,
  createSheetHistorySnapshot,
  createUnifiedSolvingSheet,
  duplicateSolvingSheet,
  mergeLegacyAndUnifiedSheets,
  normalizeSheetHeightPreset,
  pushSheetHistorySnapshot,
  reorderSolvingSheets,
  rescaleUnifiedSheetHeight,
  resolveSheetSelectionTarget,
  SHEET_HEIGHT_PRESETS,
  type SheetHistorySnapshot,
} from '@/lib/unifiedSheets';
import {
  HIGHLIGHT_COLORS,
  PEN_COLORS,
  type AnnotationTool,
  type BookMetaRecord,
  type EraserFilter,
  type EraserMode,
  type HighlightRect,
  type HighlightTag,
  type MarginSheetData,
  type MarkupStyle,
  type PageAnnotationDoc,
  type PaperStyle,
  type PenShape,
  type PenStyle,
  type Point2D,
  type ScratchpadData,
  type SolvingSheetRecord,
  type StickySheetAnnotation,
  type StrokeAnnotation,
  type TextAnnotation,
} from '@/lib/types';
import { ClearPageMenu } from './ClearPageMenu';
import { EraserToolbarControls } from './EraserToolbarControls';
import { ExportPdfModal } from './ExportPdfModal';
import { HighlightEditPopover } from './HighlightEditPopover';
import {
  HighlighterToolbarControls,
  type HighlightFavoritePreset,
} from './HighlighterToolbarControls';
import { MarginSheetPanel } from './MarginSheetPanel';
import { PdfPageSurface, type PdfDocumentLike, type PdfPageLike } from './PdfPageSurface';
import { PenToolbarControls, type PenFavoritePreset } from './PenToolbarControls';
import {
  ReaderNavigationDrawer,
  type DrawerHighlightItem,
  type DrawerTab,
} from './ReaderNavigationDrawer';
import { RichTextNoteCard } from './RichTextNoteCard';
import { SavedExportsModal } from './SavedExportsModal';
import { SolvingSheetsBar } from './SolvingSheetsBar';
import { SplitScratchpadDrawer } from './SplitScratchpadDrawer';
import { StickyPinSheet } from './StickyPinSheet';
import { StrokeLayer } from './StrokeLayer';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';
import { StudySpaceMenu } from './StudySpaceMenu';
import { TextToolbarControls } from './TextToolbarControls';
import { useFirebaseAuth } from './FirebaseProvider';
import {
  downloadPdfFromDrive,
  DriveApiError,
  DriveAuthError,
  ensureLibraryFolders,
  findDriveBookByAppProperty,
  verifyDriveFileExists,
} from '@/lib/googleDrive';
import { decideAutoRestoreOnOpen } from '@/lib/deviceStorage';
import { evaluatePointerInput, resolveStylusPressure } from '@/lib/stylusInput';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

interface BookReaderProps {
  book: BookMetaRecord;
  breadcrumb: string;
  userId: string | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onBack: () => void;
  onUpdateBook: (next: BookMetaRecord) => void;
  onPatchBook?: (bookId: string, patch: Partial<BookMetaRecord>) => void;
  onLocalPdfRestored?: (bookId: string, sizeBytes: number) => void;
}

interface PdfOutlineRawItem {
  title?: string;
  dest?: string | unknown[] | null;
  items?: PdfOutlineRawItem[];
}

interface PdfJsDocumentExtended extends PdfDocumentLike {
  getOutline?: () => Promise<PdfOutlineRawItem[] | null>;
  getDestination?: (dest: string) => Promise<unknown[] | null>;
  getPageIndex?: (ref: unknown) => Promise<number>;
  destroy?: () => Promise<void>;
}

interface PdfJsPageExtended extends PdfPageLike {
  getTextContent?: () => Promise<{
    items: Array<{
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
    }>;
  }>;
}

const MAX_UNDO = 40;
const PAPER_PRESETS: PaperStyle[] = ['blank', 'lined', 'dotted', 'grid'];

function createEmptyPageDoc(bookId: string, pageNumber: number, ownerId?: string | null): PageAnnotationDoc {
  return {
    id: pageDocId(bookId, pageNumber),
    bookId,
    pageNumber,
    strokes: [],
    textNotes: [],
    pageNote: '',
    stickySheets: [],
    callouts: [],
    extraPages: [],
    ...(ownerId ? { ownerId } : {}),
    updatedAt: 0,
  };
}

function createEmptyMargin(): MarginSheetData {
  return {
    enabled: false,
    width: 300,
    paperStyle: 'lined',
    strokes: [],
    textNotes: [],
  };
}

function createEmptyScratchpad(): ScratchpadData {
  return {
    paperStyle: 'lined',
    strokes: [],
    textNotes: [],
    heightScale: 1.5,
    updatedAt: 0,
  };
}

function sanitizePageRotationsMap(raw: Record<number, PageRotation> | undefined): Record<number, PageRotation> {
  const clean: Record<number, PageRotation> = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const [k, v] of Object.entries(raw)) {
    const pNum = Math.floor(Number(k));
    if (Number.isFinite(pNum) && pNum >= 1) {
      clean[pNum] = normalizeRotation(Number(v));
    }
  }
  return clean;
}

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

function writeLocalJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

async function resolvePdfOutline(pdf: PdfJsDocumentExtended): Promise<PdfOutlineNode[]> {
  if (!pdf.getOutline) return [];
  const raw = await pdf.getOutline().catch(() => null);
  if (!raw || raw.length === 0) return [];

  const convert = async (items: PdfOutlineRawItem[], depth: number): Promise<PdfOutlineNode[]> => {
    if (depth > 6) return [];
    const nodes: PdfOutlineNode[] = [];
    for (const item of items.slice(0, 200)) {
      let pageNumber: number | null = null;
      try {
        let dest = item.dest;
        if (typeof dest === 'string' && pdf.getDestination) {
          dest = await pdf.getDestination(dest);
        }
        if (Array.isArray(dest) && dest[0] && pdf.getPageIndex) {
          const idx = await pdf.getPageIndex(dest[0]);
          if (Number.isFinite(idx) && idx >= 0) {
            pageNumber = idx + 1;
          }
        }
      } catch {
        pageNumber = null;
      }
      const children =
        Array.isArray(item.items) && item.items.length > 0
          ? await convert(item.items, depth + 1)
          : [];
      nodes.push({
        title: String(item.title || '').trim() || 'Untitled section',
        pageNumber,
        children,
      });
    }
    return nodes;
  };

  return convert(raw, 0);
}

export function BookReader({
  book,
  breadcrumb,
  userId,
  darkMode,
  onToggleDarkMode,
  onBack,
  onUpdateBook,
  onPatchBook,
  onLocalPdfRestored,
}: BookReaderProps) {
  const {
    driveAccessToken,
    driveLinkedEmail,
    drivePreviouslyLinked,
    connectGoogleDrive,
    handleDriveUnauthorized,
  } = useFirebaseAuth();
  const isOnline = useOnlineStatus();
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocumentExtended | null>(null);
  const [pdfLoading, setPdfLoading] = useState(true);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [missingPdf, setMissingPdf] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [driveRestorePct, setDriveRestorePct] = useState<number | null>(null);
  const [driveRestoreError, setDriveRestoreError] = useState<string | null>(null);
  const [pdfTick, setPdfTick] = useState(0);
  const autoRestoreAttemptedRef = useRef<string | null>(null);

  const [pageNumber, setPageNumber] = useState(() =>
    clampPageNumber(book.lastPage || 1, Math.max(1, book.pageCount || 1))
  );
  const [pageInput, setPageInput] = useState(() =>
    String(clampPageNumber(book.lastPage || 1, Math.max(1, book.pageCount || 1)))
  );
  const [pageCount, setPageCount] = useState(() => Math.max(1, book.pageCount || 1));

  // View controls (canvasDims derives synchronously from baseDims * zoom so scroll bounds never lag behind)
  const [zoom, setZoom] = useState(1.0);
  const [baseDims, setBaseDims] = useState({ width: 612, height: 792 });
  const canvasDims = useMemo(
    () => ({
      width: Math.max(1, Math.floor(baseDims.width * zoom)),
      height: Math.max(1, Math.floor(baseDims.height * zoom)),
    }),
    [baseDims.height, baseDims.width, zoom]
  );
  const [viewMode, setViewMode] = useState<ReaderViewMode>(() => {
    const saved = readLocalJson<ReaderViewMode>('the_library_view_mode_v1', 'single');
    return saved === 'single' || saved === 'spread' || saved === 'continuous' ? saved : 'single';
  });
  const handleChangeViewMode = useCallback((next: ReaderViewMode) => {
    setViewMode(next);
    writeLocalJson('the_library_view_mode_v1', next);
  }, []);
  const [tint, setTint] = useState<ReaderTint>('day');
  const [coverOffset] = useState(true);

  // Rotation state (whole PDF + per-page overrides), synced immediately with book metadata
  const [globalRotation, setGlobalRotation] = useState<PageRotation>(() =>
    normalizeRotation(book.globalRotation || 0)
  );
  const [pageRotations, setPageRotations] = useState<Record<number, PageRotation>>(() =>
    sanitizePageRotationsMap(book.pageRotations)
  );
  const [rotationMenuOpen, setRotationMenuOpen] = useState(false);
  const [rotationMenuPos, setRotationMenuPos] = useState({ top: 56, left: 16 });
  const [specificRotatePage, setSpecificRotatePage] = useState<string>(() =>
    String(clampPageNumber(book.lastPage || 1, Math.max(1, book.pageCount || 1)))
  );
  const rotationBtnRef = useRef<HTMLButtonElement | null>(null);
  const rotationMenuRef = useRef<HTMLDivElement | null>(null);
  const rotationCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const rotationDialogId = `reader-rotate-${useId()}`;

  const getPageRotation = useCallback(
    (pNum: number): PageRotation => {
      const override = pageRotations[pNum];
      return normalizeRotation(override !== undefined ? override : globalRotation);
    },
    [globalRotation, pageRotations]
  );

  const currentPageRotation = getPageRotation(pageNumber);
  const customRotatedPages = useMemo(() => {
    return Object.entries(pageRotations)
      .map(([k, v]) => ({ page: Number(k), rotation: normalizeRotation(Number(v)) }))
      .filter((entry) => Number.isFinite(entry.page) && entry.page >= 1 && entry.rotation !== globalRotation)
      .sort((a, b) => a.page - b.page);
  }, [pageRotations, globalRotation]);

  // Keep refs fresh so callbacks & timers always see latest state without re-triggering PDF reload
  const bookRef = useRef(book);
  useEffect(() => {
    bookRef.current = book;
  }, [book]);

  const onUpdateBookRef = useRef(onUpdateBook);
  useEffect(() => {
    onUpdateBookRef.current = onUpdateBook;
  }, [onUpdateBook]);

  const onPatchBookRef = useRef(onPatchBook);
  useEffect(() => {
    onPatchBookRef.current = onPatchBook;
  }, [onPatchBook]);

  const patchBook = useCallback((patch: Partial<BookMetaRecord>) => {
    const next = applyBookPatch(bookRef.current, patch);
    bookRef.current = next;
    if (onPatchBookRef.current) {
      onPatchBookRef.current(next.id, patch);
    } else {
      onUpdateBookRef.current(next);
    }
  }, []);

  const lastPageTimerRef = useRef<number | null>(null);
  const pendingLastPageRef = useRef<number | null>(null);

  const flushPendingLastPagePatch = useCallback(() => {
    if (lastPageTimerRef.current) {
      window.clearTimeout(lastPageTimerRef.current);
      lastPageTimerRef.current = null;
    }
    const targetPage = pendingLastPageRef.current;
    if (targetPage === null) return;
    pendingLastPageRef.current = null;
    if (targetPage !== bookRef.current.lastPage) {
      patchBook({ lastPage: targetPage });
    }
  }, [patchBook]);

  const scheduleLastPagePatch = useCallback(
    (nextPage: number) => {
      pendingLastPageRef.current = nextPage;
      if (lastPageTimerRef.current) {
        window.clearTimeout(lastPageTimerRef.current);
      }
      lastPageTimerRef.current = window.setTimeout(() => {
        lastPageTimerRef.current = null;
        const targetPage = pendingLastPageRef.current;
        if (targetPage === null) return;
        pendingLastPageRef.current = null;
        if (targetPage !== bookRef.current.lastPage) {
          patchBook({ lastPage: targetPage });
        }
      }, BOOK_LAST_PAGE_DEBOUNCE_MS);
    },
    [patchBook]
  );

  const persistRotation = useCallback(
    (nextGlobal: PageRotation, nextOverrides: Record<number, PageRotation>) => {
      const cleanOverrides: Record<number, PageRotation> = {};
      for (const [k, v] of Object.entries(nextOverrides)) {
        const pNum = Math.floor(Number(k));
        const rot = normalizeRotation(Number(v));
        if (Number.isFinite(pNum) && pNum >= 1 && rot !== nextGlobal) {
          cleanOverrides[pNum] = rot;
        }
      }
      setGlobalRotation(nextGlobal);
      setPageRotations(cleanOverrides);
      patchBook({
        globalRotation: nextGlobal,
        pageRotations: cleanOverrides,
      });
    },
    [patchBook]
  );

  const handleRotatePage = useCallback(
    (targetPage: number, delta: -90 | 90 | 180) => {
      const safePage = clampPageNumber(targetPage, pageCount);
      const current = getPageRotation(safePage);
      const nextRot = normalizeRotation(current + delta);
      const nextMap = { ...pageRotations, [safePage]: nextRot };
      persistRotation(globalRotation, nextMap);
    },
    [getPageRotation, globalRotation, pageCount, pageRotations, persistRotation]
  );

  const handleResetPageRotation = useCallback(
    (targetPage: number) => {
      const nextMap = { ...pageRotations };
      delete nextMap[targetPage];
      persistRotation(globalRotation, nextMap);
    },
    [globalRotation, pageRotations, persistRotation]
  );

  const handleRotateAllPages = useCallback(
    (delta: -90 | 90 | 180) => {
      const nextGlobal = normalizeRotation(globalRotation + delta);
      const nextMap: Record<number, PageRotation> = {};
      for (const [k, v] of Object.entries(pageRotations)) {
        const pNum = Math.floor(Number(k));
        const shifted = normalizeRotation(Number(v) + delta);
        if (Number.isFinite(pNum) && pNum >= 1 && shifted !== nextGlobal) {
          nextMap[pNum] = shifted;
        }
      }
      persistRotation(nextGlobal, nextMap);
    },
    [globalRotation, pageRotations, persistRotation]
  );

  const handleResetAllRotations = useCallback(() => {
    persistRotation(0, {});
  }, [persistRotation]);

  // Toolbar & drawer state
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerToggleRef = useRef<HTMLButtonElement | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('notes');
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitLayoutMode, setSplitLayoutMode] = useState<SplitLayoutMode>(() =>
    readLocalJson<SplitLayoutMode>('the_library_split_layout_v1', 'auto')
  );
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    const saved = readLocalJson<number>('the_library_split_ratio_v1', DEFAULT_SPLIT_RATIO);
    return Number.isFinite(saved) && saved >= 0.14 && saved <= 0.88 ? saved : DEFAULT_SPLIT_RATIO;
  });
  const [splitAreaSize, setSplitAreaSize] = useState({ width: 1200, height: 760 });
  const [splitPinned, setSplitPinned] = useState(false);
  const [pinnedSheetRecord, setPinnedSheetRecord] = useState<SolvingSheetRecord | null>(null);
  const pinnedSheetRef = useRef<SolvingSheetRecord | null>(null);
  const splitPinnedRef = useRef(false);
  const lastInteractedPaneRef = useRef<'pdf' | 'split'>('pdf');
  const splitAreaRef = useRef<HTMLDivElement | null>(null);

  // Virtualized continuous scroll state
  const [pageSizeCache, setPageSizeCache] = useState<Record<number, UnrotatedPageSize>>({});
  const [contScrollTop, setContScrollTop] = useState(0);
  const [contViewportHeight, setContViewportHeight] = useState(800);
  const pendingContinuousScrollToPageRef = useRef<number | null>(null);
  const suppressNextContScrollRef = useRef(false);
  const scrollSpyTimerRef = useRef<number | null>(null);
  const scrollSpyRafRef = useRef<number | null>(null);
  const prevViewModeRef = useRef<ReaderViewMode>(viewMode);
  const prevSelectedSheetOpenRef = useRef(false);
  const initializedContinuousScrollRef = useRef(false);

  useEffect(() => {
    pinnedSheetRef.current = pinnedSheetRecord;
  }, [pinnedSheetRecord]);
  useEffect(() => {
    splitPinnedRef.current = splitPinned;
  }, [splitPinned]);

  const handleChangeSplitLayoutMode = useCallback((next: SplitLayoutMode) => {
    setSplitLayoutMode(next);
    writeLocalJson('the_library_split_layout_v1', next);
  }, []);

  const handleChangeSplitRatio = useCallback((next: number) => {
    setSplitRatio(next);
    writeLocalJson('the_library_split_ratio_v1', next);
  }, []);

  const handleMeasurePageSize = useCallback((pNum: number, size: UnrotatedPageSize) => {
    if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
      return;
    }
    setPageSizeCache((prev) => {
      const existing = prev[pNum];
      if (existing && Math.abs(existing.width - size.width) < 1 && Math.abs(existing.height - size.height) < 1) {
        return prev;
      }
      return { ...prev, [pNum]: { width: Math.round(size.width), height: Math.round(size.height) } };
    });
  }, []);

  const [exportOpen, setExportOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);

  // Annotation tool state
  const [tool, setTool] = useState<AnnotationTool>('pan');
  const [prevDrawTool, setPrevDrawTool] = useState<AnnotationTool>('pen');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[1]);
  const [penRecentColors, setPenRecentColors] = useState<string[]>([]);
  const [penWidth, setPenWidth] = useState(3.5);
  const [penOpacity, setPenOpacity] = useState(1);
  const [penStyle, setPenStyle] = useState<PenStyle>('ballpoint');
  const [penShape, setPenShape] = useState<PenShape>('free');
  const [penSmoothing, setPenSmoothing] = useState<0 | 1 | 2>(1);
  const [palmRejection, setPalmRejection] = useState<boolean>(() =>
    readLocalJson<boolean>('the_library_stylus_only_v1', false)
  );
  const togglePalmRejection = useCallback((next: boolean) => {
    setPalmRejection(next);
    writeLocalJson('the_library_stylus_only_v1', next);
  }, []);
  const [penFavorites, setPenFavorites] = useState<PenFavoritePreset[]>(() =>
    readLocalJson<PenFavoritePreset[]>('the_library_pen_favs_v1', [])
  );

  const [highlightColor, setHighlightColor] = useState<string>(HIGHLIGHT_COLORS[0]);
  const [hlRecentColors, setHlRecentColors] = useState<string[]>([]);
  const [highlightWidth, setHighlightWidth] = useState(22);
  const [highlightOpacity, setHighlightOpacity] = useState(0.42);
  const [highlightSnap, setHighlightSnap] = useState(true);
  const [markupStyle, setMarkupStyle] = useState<MarkupStyle>('highlight');
  const [highlightTag, setHighlightTag] = useState<HighlightTag | null>(null);
  const [hlFavorites, setHlFavorites] = useState<HighlightFavoritePreset[]>(() =>
    readLocalJson<HighlightFavoritePreset[]>('the_library_hl_favs_v1', [])
  );

  const [eraserMode, setEraserMode] = useState<EraserMode>('stroke');
  const [eraserSize, setEraserSize] = useState(22);
  const [eraserFilter, setEraserFilter] = useState<EraserFilter>(DEFAULT_ERASER_FILTER);
  const [eraserAutoReturn, setEraserAutoReturn] = useState(false);

  const [textStyle, setTextStyle] = useState<TextStyleDefaults>(DEFAULT_TEXT_STYLE);
  const [stickyPinMode, setStickyPinMode] = useState(false);
  const [calloutMode, setCalloutMode] = useState(false);

  // Page annotations & history
  const [pageDoc, setPageDoc] = useState<PageAnnotationDoc>(() =>
    createEmptyPageDoc(book.id, clampPageNumber(book.lastPage || 1, Math.max(1, book.pageCount || 1)), userId)
  );
  const [saveLabel, setSaveLabel] = useState<'Saved' | 'Saving…' | 'Offline'>('Saved');
  const [annotationTick, setAnnotationTick] = useState(0);
  const [annotatedPages, setAnnotatedPages] = useState<number[]>([]);
  const [bookHighlights, setBookHighlights] = useState<DrawerHighlightItem[]>([]);
  const [outline, setOutline] = useState<PdfOutlineNode[]>([]);
  const [outlineLoading, setOutlineLoading] = useState(false);

  const [undoStack, setUndoStack] = useState<PageAnnotationDoc[]>([]);
  const [redoStack, setRedoStack] = useState<PageAnnotationDoc[]>([]);
  const undoStackRef = useRef<PageAnnotationDoc[]>([]);
  const redoStackRef = useRef<PageAnnotationDoc[]>([]);
  const pageDocRef = useRef<PageAnnotationDoc>(pageDoc);
  const pageNumberRef = useRef<number>(pageNumber);

  useEffect(() => {
    pageDocRef.current = pageDoc;
  }, [pageDoc]);
  useEffect(() => {
    pageNumberRef.current = pageNumber;
  }, [pageNumber]);
  useEffect(() => {
    undoStackRef.current = undoStack;
  }, [undoStack]);
  useEffect(() => {
    redoStackRef.current = redoStack;
  }, [redoStack]);

  // Unified solving sheets state for active page:
  // - `fullPageSheetId` controls ONLY the full-page sheet replacing the main PDF stage.
  // - `splitSheetId` controls ONLY the sheet shown inside the side-by-side Split drawer.
  const [rawUnifiedSheets, setRawUnifiedSheets] = useState<SolvingSheetRecord[]>([]);
  const [fullPageSheetId, setFullPageSheetId] = useState<string | null>(null);
  const [splitSheetId, setSplitSheetId] = useState<string | null>(null);
  const [confirmClearFullSheetId, setConfirmClearFullSheetId] = useState<string | null>(null);
  const [confirmDeleteCalloutId, setConfirmDeleteCalloutId] = useState<string | null>(null);
  const [pendingShrinkFullSheet, setPendingShrinkFullSheet] = useState<{
    sheetId: string;
    nextMult: number;
    wouldClampCount: number;
  } | null>(null);
  const userIdRef = useRef<string | null>(userId);
  const lastCoalescedHistoryRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const lastPageTextHistoryRef = useRef<NotebookTextHistoryState>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const lastSheetTextHistoryRef = useRef<NotebookTextHistoryState>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const lastStickyTextHistoryRef = useRef<NotebookTextHistoryState>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const lastMarginTextHistoryRef = useRef<NotebookTextHistoryState>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const lastScratchpadTextHistoryRef = useRef<NotebookTextHistoryState>({
    sheetId: '',
    noteId: null,
    at: 0,
  });
  const resetPageTextHistoryRefs = useCallback(
    (except?: 'page' | 'sticky' | 'margin' | 'scratchpad') => {
      if (except !== 'page') {
        lastPageTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
      if (except !== 'sticky') {
        lastStickyTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
      if (except !== 'margin') {
        lastMarginTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
      if (except !== 'scratchpad') {
        lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
    },
    []
  );
  const [lastArchivedToast, setLastArchivedToast] = useState<SolvingSheetRecord | null>(null);
  const pendingSheetDocsRef = useRef<Map<string, SolvingSheetRecord>>(new Map());
  const sheetLocalTimersRef = useRef<Map<string, number>>(new Map());
  const sheetCloudTimersRef = useRef<Map<string, number>>(new Map());
  const archiveToastTimerRef = useRef<number | null>(null);
  const sheetUndoStacksRef = useRef<Map<string, SheetHistorySnapshot[]>>(new Map());
  const sheetRedoStacksRef = useRef<Map<string, SheetHistorySnapshot[]>>(new Map());
  const [sheetHistoryCounts, setSheetHistoryCounts] = useState<
    Record<string, { undo: number; redo: number }>
  >({});
  const [lastEditedSurface, setLastEditedSurface] = useState<
    { kind: 'pdf' } | { kind: 'sheet'; sheetId: string }
  >({
    kind: 'pdf',
  });
  const syncSheetHistoryCounts = useCallback((sheetId: string) => {
    const undo = sheetUndoStacksRef.current.get(sheetId)?.length || 0;
    const redo = sheetRedoStacksRef.current.get(sheetId)?.length || 0;
    setSheetHistoryCounts((prev) => {
      const existing = prev[sheetId];
      if (existing && existing.undo === undo && existing.redo === redo) return prev;
      return { ...prev, [sheetId]: { undo, redo } };
    });
  }, []);

  const allMergedSheets = useMemo(() => {
    return mergeLegacyAndUnifiedSheets(pageDoc, rawUnifiedSheets, true);
  }, [pageDoc, rawUnifiedSheets]);
  const activeUnifiedSheets = useMemo(
    () => allMergedSheets.filter((s) => !s.archived),
    [allMergedSheets]
  );
  const archivedUnifiedSheets = useMemo(
    () => allMergedSheets.filter((s) => s.archived),
    [allMergedSheets]
  );
  const allMergedSheetsRef = useRef<SolvingSheetRecord[]>(allMergedSheets);
  useEffect(() => {
    allMergedSheetsRef.current = allMergedSheets;
  }, [allMergedSheets]);
  const selectedUnifiedSheet = useMemo(
    () =>
      fullPageSheetId
        ? activeUnifiedSheets.find((s) => s.id === fullPageSheetId) || null
        : null,
    [fullPageSheetId, activeUnifiedSheets]
  );
  const activeSplitSheetId = useMemo(() => {
    if (splitPinned && pinnedSheetRecord) return pinnedSheetRecord.id;
    if (activeUnifiedSheets.length === 0) return null;
    if (splitSheetId && activeUnifiedSheets.some((s) => s.id === splitSheetId)) {
      return splitSheetId;
    }
    return activeUnifiedSheets[0].id;
  }, [activeUnifiedSheets, pinnedSheetRecord, splitPinned, splitSheetId]);

  const splitSheetsForDrawer = useMemo(() => {
    if (splitPinned && pinnedSheetRecord) {
      const alreadyOnPage = activeUnifiedSheets.some((s) => s.id === pinnedSheetRecord.id);
      if (alreadyOnPage) return activeUnifiedSheets;
      return [pinnedSheetRecord, ...activeUnifiedSheets];
    }
    return activeUnifiedSheets;
  }, [activeUnifiedSheets, pinnedSheetRecord, splitPinned]);

  const effectiveSplitDirection = useMemo(
    () => resolveSplitLayout(splitLayoutMode, splitAreaSize.width, splitAreaSize.height),
    [splitAreaSize.height, splitAreaSize.width, splitLayoutMode]
  );

  // Measure the live split area (excluding Navigation Drawer) so panes can never crush the PDF
  useEffect(() => {
    const el = splitAreaRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSplitAreaSize((prev) =>
          Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1
            ? prev
            : { width: Math.round(r.width), height: Math.round(r.height) }
        );
      }
    };
    sync();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', sync);
      return () => window.removeEventListener('resize', sync);
    }
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawerOpen, splitOpen]);

  // Interactive drawing refs/states
  const [activeStroke, setActiveStroke] = useState<StrokeAnnotation | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const selectedNoteIdRef = useRef<string | null>(null);
  const [newlyCreatedNoteId, setNewlyCreatedNoteId] = useState<string | null>(null);
  const [showNextNoteHint, setShowNextNoteHint] = useState(false);
  useEffect(() => {
    selectedNoteIdRef.current = selectedNoteId;
  }, [selectedNoteId]);
  const [selectedHighlight, setSelectedHighlight] = useState<{
    strokeId: string;
    rect: { left: number; top: number; bottom: number; width: number };
  } | null>(null);
  const [ghostStrokeIds, setGhostStrokeIds] = useState<Set<string> | null>(null);
  const [ghostTextNoteIds, setGhostTextNoteIds] = useState<Set<string> | null>(null);
  const [eraserRegionRect, setEraserRegionRect] = useState<HighlightRect | null>(null);
  const ghostStrokeIdsRef = useRef<Set<string> | null>(null);
  const ghostTextNoteIdsRef = useRef<Set<string> | null>(null);
  const eraserRegionRectRef = useRef<HighlightRect | null>(null);
  const [laserTrails, setLaserTrails] = useState<
    Array<{ id: string; points: Point2D[]; opacity: number; width: number }>
  >([]);

  const readerRootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomLayerRef = useRef<HTMLDivElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const cancelBlankSheetGestureRef = useRef<(() => void) | null>(null);
  const activeTouchCountRef = useRef(0);
  const pinchCooldownUntilRef = useRef(0);
  const pendingTapRef = useRef<
    | {
        kind: 'pan';
        pointerId: number;
        startX: number;
        startY: number;
        hitHighlightId: string | null;
        multiTouchOccurred: boolean;
      }
    | {
        kind: 'text';
        pointerId: number;
        startX: number;
        startY: number;
        pt: Point2D;
        hadSelectedNote: boolean;
        multiTouchOccurred: boolean;
      }
    | {
        kind: 'callout';
        pointerId: number;
        startX: number;
        startY: number;
        pt: Point2D;
        displayX: number;
        multiTouchOccurred: boolean;
      }
    | {
        kind: 'sticky';
        pointerId: number;
        startX: number;
        startY: number;
        pt: Point2D;
        multiTouchOccurred: boolean;
      }
    | null
  >(null);
  const clearPlacementModes = useCallback(() => {
    setCalloutMode(false);
    setStickyPinMode(false);
    if (
      pendingTapRef.current?.kind === 'callout' ||
      pendingTapRef.current?.kind === 'sticky'
    ) {
      pendingTapRef.current = null;
    }
  }, []);
  const zoomRef = useRef(zoom);
  const [pinchZoomPct, setPinchZoomPct] = useState<number | null>(null);
  const pendingZoomAnchorRef = useRef<{
    uX: number;
    uY: number;
    anchorX: number;
    anchorY: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    lastZoom: number;
    startMid: { x: number; y: number };
    lastMid: { x: number; y: number };
    uX: number;
    uY: number;
    originX: number;
    originY: number;
  } | null>(null);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Apply content-anchored scroll synchronously after DOM dimensions commit to prevent any X/Y drift
  useLayoutEffect(() => {
    const pending = pendingZoomAnchorRef.current;
    if (!pending) return;
    pendingZoomAnchorRef.current = null;
    const viewport = scrollViewportRef.current;
    const layer = zoomLayerRef.current;
    if (!viewport || !layer) return;

    const vpRect = viewport.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    const nextScroll = computeContentZoomAnchorScroll({
      contentOriginX: layerRect.left - vpRect.left + viewport.scrollLeft,
      contentOriginY: layerRect.top - vpRect.top + viewport.scrollTop,
      unscaledPointX: pending.uX,
      unscaledPointY: pending.uY,
      nextZoom: zoom,
      anchorX: pending.anchorX,
      anchorY: pending.anchorY,
      maxScrollLeft: Math.max(0, viewport.scrollWidth - viewport.clientWidth),
      maxScrollTop: Math.max(0, viewport.scrollHeight - viewport.clientHeight),
    });
    viewport.scrollLeft = nextScroll.scrollLeft;
    viewport.scrollTop = nextScroll.scrollTop;
  }, [zoom, fullPageSheetId]);

  const scheduleAnchoredZoom = useCallback(
    (
      nextZoom: number,
      anchorX: number,
      anchorY: number,
      preComputedPoint?: { uX: number; uY: number }
    ) => {
      const viewport = scrollViewportRef.current;
      const layer = zoomLayerRef.current;
      const prevZoom = zoomRef.current;
      if (viewport && layer && prevZoom > 0) {
        if (preComputedPoint) {
          pendingZoomAnchorRef.current = {
            uX: preComputedPoint.uX,
            uY: preComputedPoint.uY,
            anchorX,
            anchorY,
          };
        } else if (pendingZoomAnchorRef.current) {
          // Rapid wheel ticks in the same commit frame keep the original unscaled content point
          pendingZoomAnchorRef.current = {
            uX: pendingZoomAnchorRef.current.uX,
            uY: pendingZoomAnchorRef.current.uY,
            anchorX,
            anchorY,
          };
        } else {
          const vpRect = viewport.getBoundingClientRect();
          const layerRect = layer.getBoundingClientRect();
          pendingZoomAnchorRef.current = {
            uX: (vpRect.left + anchorX - layerRect.left) / prevZoom,
            uY: (vpRect.top + anchorY - layerRect.top) / prevZoom,
            anchorX,
            anchorY,
          };
        }
      }
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
    },
    []
  );
  const activePageTextSpansRef = useRef<TextSpanNorm[]>([]);
  const activePdfPageRef = useRef<PdfJsPageExtended | null>(null);
  const activeStrokeRef = useRef<StrokeAnnotation | null>(null);
  const previewRafRef = useRef<number | null>(null);

  const dismissFloatingEditors = useCallback(() => {
    pendingTapRef.current = null;
    setSelectedHighlight(null);
    setSelectedNoteId(null);
    setNewlyCreatedNoteId(null);
    setShowNextNoteHint(false);
  }, [setSelectedHighlight, setSelectedNoteId]);

  const cancelPreviewRaf = useCallback(() => {
    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
  }, []);

  const scheduleActiveStrokeFlush = useCallback(() => {
    if (previewRafRef.current !== null) return;
    previewRafRef.current = requestAnimationFrame(() => {
      previewRafRef.current = null;
      const cur = activeStrokeRef.current;
      if (!cur) return;
      setActiveStroke({
        ...cur,
        ...(cur.points ? { points: cur.points.slice() } : {}),
        ...(cur.rects ? { rects: cur.rects.slice() } : {}),
      });
    });
  }, []);

  useEffect(() => cancelPreviewRaf, [cancelPreviewRaf]);
  const drawStateRef = useRef<{
    kind: 'stroke' | 'eraser' | 'region' | 'pan' | 'laser' | null;
    pointerId: number;
    rawPoints: Point2D[];
    startPt: Point2D | null;
    lastPt: Point2D | null;
    panStartX: number;
    panStartY: number;
    scrollStartLeft: number;
    scrollStartTop: number;
    eraserPushedHistory: boolean;
    laserId: string | null;
  }>({
    kind: null,
    pointerId: -1,
    rawPoints: [],
    startPt: null,
    lastPt: null,
    panStartX: 0,
    panStartY: 0,
    scrollStartLeft: 0,
    scrollStartTop: 0,
    eraserPushedHistory: false,
    laserId: null,
  });

  // Save timers for main page annotation doc
  const localSaveTimerRef = useRef<number | null>(null);
  const cloudSaveTimerRef = useRef<number | null>(null);
  const dirtyPageDocsRef = useRef<Map<string, PageAnnotationDoc>>(new Map());

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const flushPendingPageSave = useCallback(async () => {
    if (localSaveTimerRef.current) {
      window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (cloudSaveTimerRef.current) {
      window.clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    const entries = Array.from(dirtyPageDocsRef.current.values());
    if (entries.length === 0) return;
    const uid = userIdRef.current;
    let anyError = false;
    for (const pending of entries) {
      try {
        await putLocalPageAnnotation(pending);
        setAnnotationTick((t) => t + 1);
        if (hasPageAnnotationContent(pending)) {
          setAnnotatedPages((prev) =>
            prev.includes(pending.pageNumber)
              ? prev
              : [...prev, pending.pageNumber].sort((a, b) => a - b)
          );
        }
        if (uid) {
          const key = makeOutboxKey(uid, 'page', pending.id);
          await enqueueSyncOp({
            ownerId: uid,
            entity: 'page',
            entityId: pending.id,
            op: 'upsert',
            bookId: pending.bookId,
            pageNumber: pending.pageNumber,
            updatedAt: pending.updatedAt,
          });
          if (!canAttemptCloudSync()) {
            anyError = true;
            continue;
          }
          await pushPageAnnotation(uid, pending);
          await removeSyncOutboxKeyIfUnchanged(key, pending.updatedAt);
        }
        const curr = dirtyPageDocsRef.current.get(pending.id);
        if (curr && curr.updatedAt <= pending.updatedAt) {
          dirtyPageDocsRef.current.delete(pending.id);
        }
      } catch {
        anyError = true;
      }
    }
    setSaveLabel(anyError ? 'Offline' : 'Saved');
  }, []);

  // Local-only flush for Done/blur: persists dirty page doc to IndexedDB without triggering immediate cloud writes.
  const flushLocalPageSaveOnly = useCallback(() => {
    const cur = pageDocRef.current;
    const dirty = dirtyPageDocsRef.current.get(cur.id);
    if (!dirty) return;
    void putLocalPageAnnotation(dirty)
      .then(() => {
        setAnnotationTick((t) => t + 1);
        if (hasPageAnnotationContent(dirty)) {
          setAnnotatedPages((prev) =>
            prev.includes(dirty.pageNumber)
              ? prev
              : [...prev, dirty.pageNumber].sort((a, b) => a - b)
          );
        }
      })
      .catch(() => undefined);
  }, []);

  const schedulePageSave = useCallback(
    (docToSave: PageAnnotationDoc) => {
      dirtyPageDocsRef.current.set(docToSave.id, docToSave);
      setSaveLabel('Saving…');
      if (localSaveTimerRef.current) window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = window.setTimeout(() => {
        localSaveTimerRef.current = null;
        const latest = dirtyPageDocsRef.current.get(docToSave.id) || docToSave;
        const uid = userIdRef.current;
        putLocalPageAnnotation(latest)
          .then(async () => {
            setAnnotationTick((t) => t + 1);
            if (uid) {
              await enqueueSyncOp({
                ownerId: uid,
                entity: 'page',
                entityId: latest.id,
                op: 'upsert',
                bookId: latest.bookId,
                pageNumber: latest.pageNumber,
                updatedAt: latest.updatedAt,
              }).catch(() => undefined);
              if (!canAttemptCloudSync()) setSaveLabel('Offline');
            } else {
              const curr = dirtyPageDocsRef.current.get(latest.id);
              if (curr && curr.updatedAt <= latest.updatedAt) {
                dirtyPageDocsRef.current.delete(latest.id);
              }
              setSaveLabel('Saved');
            }
            if (hasPageAnnotationContent(latest)) {
              setAnnotatedPages((prev) =>
                prev.includes(latest.pageNumber)
                  ? prev
                  : [...prev, latest.pageNumber].sort((a, b) => a - b)
              );
            }
          })
          .catch(() => setSaveLabel('Offline'));
      }, 220);

      if (userId) {
        if (cloudSaveTimerRef.current) window.clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = window.setTimeout(() => {
          cloudSaveTimerRef.current = null;
          const target = dirtyPageDocsRef.current.get(docToSave.id) || docToSave;
          if (!canAttemptCloudSync()) {
            setSaveLabel('Offline');
            return;
          }
          const key = makeOutboxKey(userId, 'page', target.id);
          pushPageAnnotation(userId, target)
            .then(async () => {
              await removeSyncOutboxKeyIfUnchanged(key, target.updatedAt).catch(() => undefined);
              const curr = dirtyPageDocsRef.current.get(target.id);
              if (curr && curr.updatedAt <= target.updatedAt) {
                dirtyPageDocsRef.current.delete(target.id);
              }
              setSaveLabel('Saved');
            })
            .catch(() => setSaveLabel('Offline'));
        }, 900);
      }
    },
    [userId]
  );

  const flushPendingSheetSaves = useCallback(async () => {
    sheetLocalTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    sheetLocalTimersRef.current.clear();
    sheetCloudTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    sheetCloudTimersRef.current.clear();

    const entries = Array.from(pendingSheetDocsRef.current.values());
    if (entries.length === 0) return;

    try {
      await putLocalSolvingSheetsBatch(entries);
      if (userId) {
        await enqueueSyncOpsBatch(
          entries.map((s) => ({
            ownerId: userId,
            entity: 'sheet' as const,
            entityId: s.id,
            op: 'upsert' as const,
            bookId: s.bookId,
            pageNumber: s.pageNumber,
            updatedAt: s.updatedAt,
          }))
        );
        if (!canAttemptCloudSync()) {
          setSaveLabel('Offline');
          return;
        }
        await Promise.all(
          entries.map((s) =>
            pushSolvingSheet(userId, s).then(() =>
              removeSyncOutboxKeyIfUnchanged(makeOutboxKey(userId, 'sheet', s.id), s.updatedAt)
            )
          )
        );
      }
      for (const s of entries) {
        const cur = pendingSheetDocsRef.current.get(s.id);
        if (cur && cur.updatedAt === s.updatedAt) {
          pendingSheetDocsRef.current.delete(s.id);
        }
      }
      setSaveLabel('Saved');
    } catch {
      setSaveLabel('Offline');
    }
  }, [userId]);

  // Local-only flush for Done/blur on solving sheets: persists dirty sheet to IndexedDB without immediate cloud writes.
  const flushLocalSheetSaveOnly = useCallback((sheetId: string) => {
    const dirty = pendingSheetDocsRef.current.get(sheetId);
    if (!dirty) return;
    void putLocalSolvingSheet(dirty)
      .then(() => {
        if (!dirty.archived) {
          setAnnotatedPages((prev) =>
            prev.includes(dirty.pageNumber)
              ? prev
              : [...prev, dirty.pageNumber].sort((a, b) => a - b)
          );
        }
      })
      .catch(() => undefined);
  }, []);

  const scheduleSheetSave = useCallback(
    (sheet: SolvingSheetRecord) => {
      pendingSheetDocsRef.current.set(sheet.id, sheet);
      setSaveLabel('Saving…');

      const existingLocal = sheetLocalTimersRef.current.get(sheet.id);
      if (existingLocal) window.clearTimeout(existingLocal);
      const localTid = window.setTimeout(() => {
        sheetLocalTimersRef.current.delete(sheet.id);
        const latest = pendingSheetDocsRef.current.get(sheet.id) || sheet;
        putLocalSolvingSheet(latest)
          .then(async () => {
            if (!latest.archived) {
              setAnnotatedPages((prev) =>
                prev.includes(latest.pageNumber)
                  ? prev
                  : [...prev, latest.pageNumber].sort((a, b) => a - b)
              );
            }
            if (userId) {
              await enqueueSyncOp({
                ownerId: userId,
                entity: 'sheet',
                entityId: latest.id,
                op: 'upsert',
                bookId: latest.bookId,
                pageNumber: latest.pageNumber,
                updatedAt: latest.updatedAt,
              }).catch(() => undefined);
              if (!canAttemptCloudSync()) setSaveLabel('Offline');
            } else {
              const cur = pendingSheetDocsRef.current.get(sheet.id);
              if (cur && cur.updatedAt === latest.updatedAt) {
                pendingSheetDocsRef.current.delete(sheet.id);
              }
              setSaveLabel('Saved');
            }
          })
          .catch(() => setSaveLabel('Offline'));
      }, 250);
      sheetLocalTimersRef.current.set(sheet.id, localTid);

      if (userId) {
        const existingCloud = sheetCloudTimersRef.current.get(sheet.id);
        if (existingCloud) window.clearTimeout(existingCloud);
        const cloudTid = window.setTimeout(() => {
          sheetCloudTimersRef.current.delete(sheet.id);
          const latest = pendingSheetDocsRef.current.get(sheet.id) || sheet;
          if (!canAttemptCloudSync()) {
            setSaveLabel('Offline');
            return;
          }
          const key = makeOutboxKey(userId, 'sheet', latest.id);
          pushSolvingSheet(userId, latest)
            .then(async () => {
              await removeSyncOutboxKeyIfUnchanged(key, latest.updatedAt).catch(() => undefined);
              const cur = pendingSheetDocsRef.current.get(sheet.id);
              if (cur && cur.updatedAt === latest.updatedAt) {
                pendingSheetDocsRef.current.delete(sheet.id);
              }
              setSaveLabel('Saved');
            })
            .catch(() => setSaveLabel('Offline'));
        }, 900);
        sheetCloudTimersRef.current.set(sheet.id, cloudTid);
      }
    },
    [userId]
  );

  // Flush pending saves when hiding tab, closing window, or unmounting
  useEffect(() => {
    const flushAll = () => {
      flushPendingLastPagePatch();
      void flushPendingPageSave();
      void flushPendingSheetSaves();
      resetPageTextHistoryRefs();
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushAll();
    };
    window.addEventListener('pagehide', flushAll);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushAll();
      if (archiveToastTimerRef.current) window.clearTimeout(archiveToastTimerRef.current);
    };
  }, [
    flushPendingLastPagePatch,
    flushPendingPageSave,
    flushPendingSheetSaves,
    resetPageTextHistoryRefs,
  ]);

  const commitPageDoc = useCallback(
    (
      updater: (prev: PageAnnotationDoc) => PageAnnotationDoc,
      pushHistory = true,
      options?: { preserveTextHistory?: 'page' | 'sticky' | 'margin' | 'scratchpad' }
    ) => {
      resetPageTextHistoryRefs(options?.preserveTextHistory);
      const prev = pageDocRef.current;
      const next = {
        ...updater(prev),
        ownerId: userId || prev.ownerId,
        updatedAt: Date.now(),
      };
      if (pushHistory) {
        setUndoStack((s) => [...s.slice(-(MAX_UNDO - 1)), prev]);
        setRedoStack([]);
      }
      pageDocRef.current = next;
      setPageDoc(next);
      setLastEditedSurface({ kind: 'pdf' });
      schedulePageSave(next);
    },
    [resetPageTextHistoryRefs, schedulePageSave, setLastEditedSurface, userId]
  );

  const handleUndoPage = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    resetPageTextHistoryRefs();
    const previous = stack[stack.length - 1];
    const current = pageDocRef.current;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-(MAX_UNDO - 1)), current]);
    const restored = { ...previous, updatedAt: Date.now() };
    pageDocRef.current = restored;
    setPageDoc(restored);
    schedulePageSave(restored);
  }, [resetPageTextHistoryRefs, schedulePageSave]);

  const handleRedoPage = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    resetPageTextHistoryRefs();
    const nextDoc = stack[stack.length - 1];
    const current = pageDocRef.current;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-(MAX_UNDO - 1)), current]);
    const restored = { ...nextDoc, updatedAt: Date.now() };
    pageDocRef.current = restored;
    setPageDoc(restored);
    schedulePageSave(restored);
  }, [resetPageTextHistoryRefs, schedulePageSave]);

  const handleUndoSheet = useCallback(
    (sheetId: string) => {
      const stack = sheetUndoStacksRef.current.get(sheetId) || [];
      if (stack.length === 0) return;
      const target =
        pinnedSheetRef.current?.id === sheetId
          ? pinnedSheetRef.current
          : allMergedSheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      const previous = stack[stack.length - 1];
      sheetUndoStacksRef.current.set(sheetId, stack.slice(0, -1));
      const redoStackForSheet = sheetRedoStacksRef.current.get(sheetId) || [];
      sheetRedoStacksRef.current.set(
        sheetId,
        pushSheetHistorySnapshot(redoStackForSheet, createSheetHistorySnapshot(target), MAX_UNDO)
      );
      const restored = applySheetHistorySnapshot(target, previous, Date.now());
      const stamped: SolvingSheetRecord = {
        ...restored,
        ownerId: userId || target.ownerId,
      };
      if (pinnedSheetRef.current?.id === stamped.id) {
        pinnedSheetRef.current = stamped;
        setPinnedSheetRecord(stamped);
      }
      const nextMerged = allMergedSheetsRef.current.some((s) => s.id === stamped.id)
        ? allMergedSheetsRef.current.map((s) => (s.id === stamped.id ? stamped : s))
        : allMergedSheetsRef.current;
      allMergedSheetsRef.current = nextMerged;
      if (stamped.pageNumber === pageNumberRef.current) {
        setRawUnifiedSheets((prev) => {
          const exists = prev.some((s) => s.id === stamped.id);
          return exists ? prev.map((s) => (s.id === stamped.id ? stamped : s)) : [...prev, stamped];
        });
      }
      scheduleSheetSave(stamped);
      setLastEditedSurface({ kind: 'sheet', sheetId });
      syncSheetHistoryCounts(sheetId);
    },
    [scheduleSheetSave, setLastEditedSurface, syncSheetHistoryCounts, userId]
  );

  const handleRedoSheet = useCallback(
    (sheetId: string) => {
      const stack = sheetRedoStacksRef.current.get(sheetId) || [];
      if (stack.length === 0) return;
      const target =
        pinnedSheetRef.current?.id === sheetId
          ? pinnedSheetRef.current
          : allMergedSheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      const nextSnap = stack[stack.length - 1];
      sheetRedoStacksRef.current.set(sheetId, stack.slice(0, -1));
      const undoStackForSheet = sheetUndoStacksRef.current.get(sheetId) || [];
      sheetUndoStacksRef.current.set(
        sheetId,
        pushSheetHistorySnapshot(undoStackForSheet, createSheetHistorySnapshot(target), MAX_UNDO)
      );
      const restored = applySheetHistorySnapshot(target, nextSnap, Date.now());
      const stamped: SolvingSheetRecord = {
        ...restored,
        ownerId: userId || target.ownerId,
      };
      if (pinnedSheetRef.current?.id === stamped.id) {
        pinnedSheetRef.current = stamped;
        setPinnedSheetRecord(stamped);
      }
      const nextMerged = allMergedSheetsRef.current.some((s) => s.id === stamped.id)
        ? allMergedSheetsRef.current.map((s) => (s.id === stamped.id ? stamped : s))
        : allMergedSheetsRef.current;
      allMergedSheetsRef.current = nextMerged;
      if (stamped.pageNumber === pageNumberRef.current) {
        setRawUnifiedSheets((prev) => {
          const exists = prev.some((s) => s.id === stamped.id);
          return exists ? prev.map((s) => (s.id === stamped.id ? stamped : s)) : [...prev, stamped];
        });
      }
      scheduleSheetSave(stamped);
      setLastEditedSurface({ kind: 'sheet', sheetId });
      syncSheetHistoryCounts(sheetId);
    },
    [scheduleSheetSave, setLastEditedSurface, syncSheetHistoryCounts, userId]
  );

  const activeHistorySheetId = useMemo(() => {
    if (fullPageSheetId && activeUnifiedSheets.some((s) => s.id === fullPageSheetId)) {
      return fullPageSheetId;
    }
    if (splitOpen && lastEditedSurface.kind === 'sheet') {
      if (splitPinned && pinnedSheetRecord && lastEditedSurface.sheetId === pinnedSheetRecord.id) {
        return pinnedSheetRecord.id;
      }
      if (activeUnifiedSheets.some((s) => s.id === lastEditedSurface.sheetId)) {
        return lastEditedSurface.sheetId;
      }
    }
    return null;
  }, [activeUnifiedSheets, fullPageSheetId, lastEditedSurface, pinnedSheetRecord, splitOpen, splitPinned]);

  const canUndoActive = useMemo(() => {
    if (activeHistorySheetId) {
      return (sheetHistoryCounts[activeHistorySheetId]?.undo || 0) > 0;
    }
    return undoStack.length > 0;
  }, [activeHistorySheetId, sheetHistoryCounts, undoStack.length]);

  const canRedoActive = useMemo(() => {
    if (activeHistorySheetId) {
      return (sheetHistoryCounts[activeHistorySheetId]?.redo || 0) > 0;
    }
    return redoStack.length > 0;
  }, [activeHistorySheetId, sheetHistoryCounts, redoStack.length]);

  const handleUndo = useCallback(() => {
    if (activeHistorySheetId) {
      handleUndoSheet(activeHistorySheetId);
    } else {
      handleUndoPage();
    }
  }, [activeHistorySheetId, handleUndoPage, handleUndoSheet]);

  const handleRedo = useCallback(() => {
    if (activeHistorySheetId) {
      handleRedoSheet(activeHistorySheetId);
    } else {
      handleRedoPage();
    }
  }, [activeHistorySheetId, handleRedoPage, handleRedoSheet]);

  // Unified solving sheet CRUD (synchronous ref updates prevent rapid-stroke drops)
  const handleCreateUnifiedSheet = useCallback(
    (
      paperStyle: PaperStyle,
      heightScale: number,
      requestedTarget: 'split' | 'full' | 'auto' = 'auto',
      initialPatch?: Partial<Pick<SolvingSheetRecord, 'title' | 'strokes' | 'textNotes'>>
    ) => {
      const baseCreated = createUnifiedSolvingSheet({
        bookId: book.id,
        pageNumber,
        existingSheets: allMergedSheetsRef.current,
        paperStyle,
        heightScale,
        ownerId: userId || undefined,
      });
      const created: SolvingSheetRecord = {
        ...baseCreated,
        ...(initialPatch?.title !== undefined ? { title: initialPatch.title } : {}),
        ...(initialPatch?.strokes !== undefined ? { strokes: initialPatch.strokes } : {}),
        ...(initialPatch?.textNotes !== undefined ? { textNotes: initialPatch.textNotes } : {}),
        updatedAt: Date.now(),
      };
      allMergedSheetsRef.current = [...allMergedSheetsRef.current, created];
      setRawUnifiedSheets((prev) => [...prev, created]);
      scheduleSheetSave(created);
      const target = resolveSheetSelectionTarget(requestedTarget, splitOpen);
      clearPlacementModes();
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      if (target === 'split') {
        lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
        setSplitSheetId(created.id);
        if (splitPinnedRef.current) {
          pinnedSheetRef.current = created;
          setPinnedSheetRecord(created);
        }
      } else {
        // Prevent mounting the same sheet simultaneously in Full-Page and Split View
        if (splitOpen) setSplitOpen(false);
        setFullPageSheetId(created.id);
      }
      setLastEditedSurface({ kind: 'sheet', sheetId: created.id });
    },
    [
      book.id,
      clearPlacementModes,
      pageNumber,
      scheduleSheetSave,
      setLastEditedSurface,
      splitOpen,
      userId,
    ]
  );

  const handleUpdateUnifiedSheet = useCallback(
    (updated: SolvingSheetRecord, options?: { recordHistory?: boolean }) => {
      const shouldRecord = options?.recordHistory !== false;
      const previous =
        pinnedSheetRef.current?.id === updated.id
          ? pinnedSheetRef.current
          : allMergedSheetsRef.current.find((s) => s.id === updated.id);
      const now = Date.now();
      let pushHist = shouldRecord && Boolean(previous);
      if (shouldRecord && previous) {
        const onlyContentChanged = sameRecordOutsideKeys(
          previous as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>,
          ['strokes', 'textNotes', 'updatedAt', 'ownerId']
        );
        if (onlyContentChanged) {
          const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
            sheetId: updated.id,
            prevStrokes: previous.strokes,
            nextStrokes: updated.strokes,
            prevNotes: previous.textNotes,
            nextNotes: updated.textNotes,
            last: lastSheetTextHistoryRef.current,
            now,
          });
          lastSheetTextHistoryRef.current = nextLast;
          pushHist = !coalesce;
        } else {
          lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
        }
        if (pushHist) {
          const undoForSheet = sheetUndoStacksRef.current.get(updated.id) || [];
          sheetUndoStacksRef.current.set(
            updated.id,
            pushSheetHistorySnapshot(undoForSheet, createSheetHistorySnapshot(previous), MAX_UNDO)
          );
          sheetRedoStacksRef.current.set(updated.id, []);
          syncSheetHistoryCounts(updated.id);
        }
      }
      const stamped: SolvingSheetRecord = {
        ...updated,
        ownerId: userId || updated.ownerId,
        updatedAt: Date.now(),
      };
      if (pinnedSheetRef.current?.id === stamped.id) {
        pinnedSheetRef.current = stamped;
        setPinnedSheetRecord(stamped);
      }
      const existsInMerged = allMergedSheetsRef.current.some((s) => s.id === stamped.id);
      allMergedSheetsRef.current = existsInMerged
        ? allMergedSheetsRef.current.map((s) => (s.id === stamped.id ? stamped : s))
        : [...allMergedSheetsRef.current, stamped];
      if (stamped.pageNumber === pageNumberRef.current) {
        setRawUnifiedSheets((prev) => {
          const exists = prev.some((s) => s.id === stamped.id);
          return exists ? prev.map((s) => (s.id === stamped.id ? stamped : s)) : [...prev, stamped];
        });
      }
      scheduleSheetSave(stamped);
      if (shouldRecord) {
        setLastEditedSurface({ kind: 'sheet', sheetId: stamped.id });
      }
    },
    [scheduleSheetSave, setLastEditedSurface, syncSheetHistoryCounts, userId]
  );

  const handleDuplicateUnifiedSheet = useCallback(
    (source: SolvingSheetRecord, requestedTarget: 'split' | 'full' | 'auto' = 'auto') => {
      const maxOrder = allMergedSheets.reduce(
        (max, s) => (Number.isFinite(s.order) && s.order > max ? s.order : max),
        -1
      );
      const copy = duplicateSolvingSheet(source, maxOrder + 1, userId || undefined);
      setRawUnifiedSheets((prev) => [...prev, copy]);
      scheduleSheetSave(copy);
      const target = resolveSheetSelectionTarget(requestedTarget, splitOpen);
      clearPlacementModes();
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      if (target === 'split') {
        lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
        setSplitSheetId(copy.id);
      } else {
        setFullPageSheetId(copy.id);
      }
      setLastEditedSurface({ kind: 'sheet', sheetId: copy.id });
    },
    [
      allMergedSheets,
      clearPlacementModes,
      scheduleSheetSave,
      setLastEditedSurface,
      splitOpen,
      userId,
    ]
  );

  const handleReorderUnifiedSheet = useCallback(
    (sheetId: string, dir: -1 | 1) => {
      const ids = activeUnifiedSheets.map((s) => s.id);
      const idx = ids.indexOf(sheetId);
      const targetIdx = idx + dir;
      if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
      [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
      const { all, changed } = reorderSolvingSheets(allMergedSheets, ids);
      if (changed.length === 0) return;
      setRawUnifiedSheets(all);
      for (const s of changed) {
        scheduleSheetSave(s);
      }
    },
    [activeUnifiedSheets, allMergedSheets, scheduleSheetSave]
  );

  const handleArchiveUnifiedSheet = useCallback(
    (sheetId: string) => {
      const target =
        pinnedSheetRef.current?.id === sheetId
          ? pinnedSheetRef.current
          : allMergedSheetsRef.current.find((s) => s.id === sheetId);
      if (!target) return;
      const archived: SolvingSheetRecord = {
        ...target,
        archived: true,
        ownerId: userId || target.ownerId,
        updatedAt: Date.now(),
      };
      const existsArchived = allMergedSheetsRef.current.some((s) => s.id === archived.id);
      allMergedSheetsRef.current = existsArchived
        ? allMergedSheetsRef.current.map((s) => (s.id === archived.id ? archived : s))
        : allMergedSheetsRef.current;
      if (archived.pageNumber === pageNumberRef.current) {
        setRawUnifiedSheets((prev) => {
          const exists = prev.some((s) => s.id === archived.id);
          return exists ? prev.map((s) => (s.id === archived.id ? archived : s)) : [...prev, archived];
        });
      }
      if (pinnedSheetRef.current?.id === sheetId) {
        pinnedSheetRef.current = null;
        setPinnedSheetRecord(null);
        setSplitPinned(false);
      }
      scheduleSheetSave(archived);
      const remaining = activeUnifiedSheets.filter((s) => s.id !== sheetId);
      if (
        fullPageSheetId === sheetId ||
        splitSheetId === sheetId ||
        lastSheetTextHistoryRef.current.sheetId === sheetId
      ) {
        lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
        lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
      if (fullPageSheetId === sheetId) {
        setFullPageSheetId(remaining.length > 0 && !splitOpen ? remaining[0].id : null);
      }
      if (splitSheetId === sheetId) {
        setSplitSheetId(remaining.length > 0 ? remaining[0].id : null);
      }
      setLastArchivedToast(archived);
      if (archiveToastTimerRef.current) window.clearTimeout(archiveToastTimerRef.current);
      archiveToastTimerRef.current = window.setTimeout(() => {
        setLastArchivedToast(null);
      }, 6000);
    },
    [activeUnifiedSheets, fullPageSheetId, scheduleSheetSave, splitOpen, splitSheetId, userId]
  );

  const handleRestoreUnifiedSheet = useCallback(
    (sheetId: string) => {
      const target = allMergedSheets.find((s) => s.id === sheetId);
      if (!target) return;
      const restored: SolvingSheetRecord = {
        ...target,
        archived: false,
        ownerId: userId || target.ownerId,
        updatedAt: Date.now(),
      };
      setRawUnifiedSheets((prev) => {
        const exists = prev.some((s) => s.id === restored.id);
        return exists ? prev.map((s) => (s.id === restored.id ? restored : s)) : [...prev, restored];
      });
      scheduleSheetSave(restored);
      clearPlacementModes();
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      if (splitOpen) {
        lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
        setSplitSheetId(restored.id);
      } else {
        setFullPageSheetId(restored.id);
      }
      if (lastArchivedToast?.id === sheetId) {
        setLastArchivedToast(null);
      }
    },
    [allMergedSheets, clearPlacementModes, lastArchivedToast, scheduleSheetSave, splitOpen, userId]
  );

  const handleToggleSplitView = useCallback(() => {
    const next = !splitOpen;
    setSplitOpen(next);
    if (next && fullPageSheetId) {
      setSplitSheetId(fullPageSheetId);
      setFullPageSheetId(null);
    }
  }, [fullPageSheetId, splitOpen]);

  const handleToggleStickyPlacement = useCallback(() => {
    const next = !stickyPinMode;
    setStickyPinMode(next);
    if (next) {
      setCalloutMode(false);
      if (fullPageSheetId) {
        setFullPageSheetId(null);
        setLastEditedSurface({ kind: 'pdf' });
      }
    }
  }, [fullPageSheetId, setLastEditedSurface, stickyPinMode]);

  const handleToggleCalloutPlacement = useCallback(() => {
    const next = !calloutMode;
    setCalloutMode(next);
    if (next) {
      setStickyPinMode(false);
      if (fullPageSheetId) {
        setFullPageSheetId(null);
        setLastEditedSurface({ kind: 'pdf' });
      }
    }
  }, [calloutMode, fullPageSheetId, setLastEditedSurface]);

  // Close rotation popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!rotationMenuOpen) return;
    const focusRaf = requestAnimationFrame(() => {
      rotationCloseBtnRef.current?.focus();
    });
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        rotationMenuRef.current &&
        !rotationMenuRef.current.contains(t) &&
        rotationBtnRef.current &&
        !rotationBtnRef.current.contains(t)
      ) {
        setRotationMenuOpen(false);
      }
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setRotationMenuOpen(false);
        requestAnimationFrame(() => rotationBtnRef.current?.focus());
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      cancelAnimationFrame(focusRaf);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [rotationMenuOpen]);

  const toggleRotationMenu = () => {
    if (rotationMenuOpen) {
      setRotationMenuOpen(false);
      return;
    }
    const el = rotationBtnRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 292;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
      setRotationMenuPos({ top: rect.bottom + 8, left });
    }
    setSpecificRotatePage(String(pageNumber));
    setRotationMenuOpen(true);
  };

  // Load PDF document from IndexedDB using PDF.js
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PdfJsDocumentExtended | null = null;

    queueMicrotask(() => {
      if (cancelled) return;
      setPdfLoading(true);
      setPdfError(null);
      setMissingPdf(false);
    });

    (async () => {
      try {
        const blob = await getLocalPdfBlob(book.id);
        if (cancelled) return;
        if (!blob) {
          setMissingPdf(true);
          setPdfLoading(false);
          return;
        }
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const data = new Uint8Array(await blob.arrayBuffer());
        const loadingTask = pdfjsLib.getDocument({ data });
        const doc = (await loadingTask.promise) as unknown as PdfJsDocumentExtended;
        if (cancelled) {
          void doc.destroy?.();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        const total = Math.max(1, doc.numPages || bookRef.current.pageCount || 1);
        setPageCount(total);
        if (total !== bookRef.current.pageCount) {
          patchBook({ pageCount: total });
        }
        setPdfLoading(false);

        setOutlineLoading(true);
        resolvePdfOutline(doc)
          .then((nodes) => {
            if (!cancelled) setOutline(nodes);
          })
          .finally(() => {
            if (!cancelled) setOutlineLoading(false);
          });
      } catch (err) {
        if (cancelled) return;
        setPdfError(
          err instanceof Error ? err.message : 'Unable to open this PDF file locally.'
        );
        setPdfLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadedDoc?.destroy) {
        void loadedDoc.destroy().catch(() => undefined);
      }
    };
  }, [book.id, pdfTick, patchBook]);

  // Load annotated page numbers & book highlights for the drawer
  useEffect(() => {
    let active = true;
    getLocalAnnotatedPageNumbers(book.id)
      .then((pages) => {
        if (active) setAnnotatedPages(pages);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [book.id, annotationTick]);

  useEffect(() => {
    if (!drawerOpen || drawerTab !== 'highlights') return;
    let active = true;
    getLocalPagesForBook(book.id)
      .then((docs) => {
        if (!active) return;
        const items: DrawerHighlightItem[] = [];
        for (const d of docs) {
          for (const s of d.strokes) {
            if (s.tool === 'highlighter') {
              items.push({ pageNumber: d.pageNumber, stroke: s });
            }
          }
        }
        items.sort((a, b) => a.pageNumber - b.pageNumber || a.stroke.createdAt - b.stroke.createdAt);
        setBookHighlights(items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [book.id, drawerOpen, drawerTab, annotationTick]);

  // Load page annotations + unified solving sheets when book/page changes
  // (intentionally ignores userId settling so logging in mid-read never resets undo/sheets/selection).
  useEffect(() => {
    let cancelled = false;
    const pNum = pageNumber;
    const activeUid = userIdRef.current;

    queueMicrotask(() => {
      if (cancelled) return;
      setUndoStack([]);
      setRedoStack([]);
      setSelectedNoteId(null);
      setSelectedHighlight(null);
      ghostStrokeIdsRef.current = null;
      ghostTextNoteIdsRef.current = null;
      eraserRegionRectRef.current = null;
      setGhostStrokeIds(null);
      setGhostTextNoteIds(null);
      setEraserRegionRect(null);
      setFullPageSheetId(null);
      if (!splitPinnedRef.current) {
        setSplitSheetId(null);
        sheetUndoStacksRef.current.clear();
        sheetRedoStacksRef.current.clear();
        setSheetHistoryCounts({});
      } else if (pinnedSheetRef.current) {
        // Keep undo/redo history for the pinned sheet intact across page scrolling
        const pinnedId = pinnedSheetRef.current.id;
        const keepUndo = sheetUndoStacksRef.current.get(pinnedId);
        const keepRedo = sheetRedoStacksRef.current.get(pinnedId);
        sheetUndoStacksRef.current.clear();
        sheetRedoStacksRef.current.clear();
        if (keepUndo) sheetUndoStacksRef.current.set(pinnedId, keepUndo);
        if (keepRedo) sheetRedoStacksRef.current.set(pinnedId, keepRedo);
        syncSheetHistoryCounts(pinnedId);
      }
      setConfirmClearFullSheetId(null);
      setConfirmDeleteCalloutId(null);
      setPendingShrinkFullSheet(null);
      if (!splitPinnedRef.current) {
        setLastEditedSurface({ kind: 'pdf' });
      }
    });

    (async () => {
      const localDoc = await getLocalPageAnnotation(book.id, pNum).catch(() => null);
      if (cancelled) return;
      const baseDoc = localDoc || createEmptyPageDoc(book.id, pNum, activeUid);
      const pendingDoc = dirtyPageDocsRef.current.get(baseDoc.id);
      if (pendingDoc) {
        pageDocRef.current = pendingDoc;
        setPageDoc(pendingDoc);
      } else {
        pageDocRef.current = baseDoc;
        setPageDoc(baseDoc);
      }

      const localSheets = await getLocalSolvingSheetsForPage(book.id, pNum).catch(() => []);
      if (cancelled) return;
      const overlaySheets = localSheets.map((s) => {
        const pend = pendingSheetDocsRef.current.get(s.id);
        return pend && pend.updatedAt >= s.updatedAt ? pend : s;
      });
      for (const pend of pendingSheetDocsRef.current.values()) {
        if (pend.bookId === book.id && pend.pageNumber === pNum && !overlaySheets.some((s) => s.id === pend.id)) {
          overlaySheets.push(pend);
        }
      }
      setRawUnifiedSheets(overlaySheets);

      const uid = userIdRef.current;
      if (!uid || !canAttemptCloudSync()) return;
      try {
        const [cloudDoc, cloudSheets, pageOutboxEntry] = await Promise.all([
          pullPageAnnotation(uid, book.id, pNum).catch(() => null),
          pullSolvingSheetsForPage(uid, book.id, pNum).catch(() => []),
          getSyncOutboxEntry(makeOutboxKey(uid, 'page', baseDoc.id)).catch(() => null),
        ]);
        if (cancelled) return;

        if (
          shouldAcceptCloudPageDoc({
            local: pageDocRef.current,
            cloud: cloudDoc,
            localIsDirty: dirtyPageDocsRef.current.has(baseDoc.id),
            hasPendingOutbox: Boolean(pageOutboxEntry),
          }) &&
          cloudDoc
        ) {
          pageDocRef.current = cloudDoc;
          setPageDoc(cloudDoc);
          await putLocalPageAnnotation(cloudDoc).catch(() => undefined);
          setAnnotationTick((t) => t + 1);
        }

        if (cloudSheets.length > 0) {
          const sheetOutboxEntries = await Promise.all(
            cloudSheets.map((cs) =>
              getSyncOutboxEntry(makeOutboxKey(uid, 'sheet', cs.id)).catch(() => null)
            )
          );
          if (cancelled) return;
          const pendingSheetOutboxIds = new Set<string>();
          cloudSheets.forEach((cs, idx) => {
            if (sheetOutboxEntries[idx]) pendingSheetOutboxIds.add(cs.id);
          });

          setRawUnifiedSheets((prev) => {
            const byId = new Map<string, SolvingSheetRecord>();
            for (const s of prev) byId.set(s.id, s);
            for (const cs of cloudSheets) {
              const pend = pendingSheetDocsRef.current.get(cs.id);
              const existing = pend && pend.updatedAt >= (byId.get(cs.id)?.updatedAt || 0) ? pend : byId.get(cs.id);
              if (
                shouldAcceptCloudSheet({
                  local: existing,
                  cloud: cs,
                  hasPendingLocalSave: Boolean(pend),
                  hasPendingOutbox: pendingSheetOutboxIds.has(cs.id),
                })
              ) {
                byId.set(cs.id, cs);
                void putLocalSolvingSheet(cs).catch(() => undefined);
              } else if (pend) {
                byId.set(pend.id, pend);
              }
            }
            return Array.from(byId.values());
          });
        }
      } catch {
        // Offline gracefully
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [book.id, pageNumber, syncSheetHistoryCounts]);

  // Render active PDF page onto canvas, combining intrinsic page.rotate + user rotation
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || selectedUnifiedSheet) return;
    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then(async (rawPage) => {
        if (cancelled || !canvasRef.current) return;
        const page = rawPage as PdfJsPageExtended;
        activePdfPageRef.current = page;
        const basePdfRotOnly = normalizeRotation(page.rotate || 0);
        const unrotatedVp = page.getViewport({ scale: 1, rotation: basePdfRotOnly });
        if (unrotatedVp.width > 0 && unrotatedVp.height > 0) {
          handleMeasurePageSize(pageNumber, {
            width: Math.round(unrotatedVp.width),
            height: Math.round(unrotatedVp.height),
          });
        }
        const pdfRot = normalizeRotation((page.rotate || 0) + currentPageRotation);
        const unitVp = page.getViewport({ scale: 1, rotation: pdfRot });
        setBaseDims((prev) =>
          Math.abs(prev.width - unitVp.width) < 0.05 && Math.abs(prev.height - unitVp.height) < 0.05
            ? prev
            : { width: Math.max(1, unitVp.width), height: Math.max(1, unitVp.height) }
        );

        const vp = page.getViewport({ scale: zoom, rotation: pdfRot });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(vp.width * dpr));
        canvas.height = Math.max(1, Math.floor(vp.height * dpr));
        canvas.style.width = '';
        canvas.style.height = '';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTask = page.render({ canvasContext: ctx, viewport: vp });
        await renderTask.promise;

        // Cache normalized text spans in canonical 0° user-rotation space for Snap Highlighter
        // using the real PDF viewport transform so intrinsically rotated scans align accurately.
        if (!cancelled && page.getTextContent) {
          try {
            const content = await page.getTextContent();
            const basePdfRot = normalizeRotation(page.rotate || 0);
            const baseVp = page.getViewport({ scale: 1, rotation: basePdfRot }) as {
              width: number;
              height: number;
              convertToViewportPoint?: (x: number, y: number) => [number, number];
            };
            const bw = Math.max(1, baseVp.width);
            const bh = Math.max(1, baseVp.height);
            const spans: TextSpanNorm[] = [];
            for (const item of content.items) {
              const str = (item.str || '').trim();
              if (!str || !Array.isArray(item.transform) || item.transform.length < 6) continue;
              const tx = item.transform[4];
              const ty = item.transform[5];
              const fontH = Math.max(
                6,
                Math.hypot(item.transform[2], item.transform[3]) || item.height || 10
              );
              const rawW = Math.max(4, item.width || fontH * str.length * 0.45);
              let x1: number;
              let y1: number;
              let wNorm: number;
              let hNorm: number;
              if (typeof baseVp.convertToViewportPoint === 'function') {
                const [vx0, vy0] = baseVp.convertToViewportPoint(tx, ty);
                const [vx1, vy1] = baseVp.convertToViewportPoint(tx + rawW, ty + fontH);
                const minX = Math.min(vx0, vx1);
                const maxX = Math.max(vx0, vx1);
                const minY = Math.min(vy0, vy1);
                const maxY = Math.max(vy0, vy1);
                x1 = minX / bw;
                y1 = minY / bh;
                wNorm = (maxX - minX) / bw;
                hNorm = (maxY - minY) / bh;
              } else {
                x1 = tx / bw;
                y1 = 1 - (ty + fontH) / bh;
                wNorm = rawW / bw;
                hNorm = fontH / bh;
              }
              spans.push({
                x: Math.max(0, Math.min(1, x1)),
                y: Math.max(0, Math.min(1, y1)),
                w: Math.max(0.002, Math.min(1, wNorm)),
                h: Math.max(0.005, Math.min(1, hNorm)),
                str,
              });
            }
            activePageTextSpansRef.current = spans;
          } catch {
            activePageTextSpansRef.current = [];
          }
        }
      })
      .catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
          return;
        }
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore cancel error
        }
      }
    };
  }, [pdfDoc, pageNumber, zoom, currentPageRotation, selectedUnifiedSheet, handleMeasurePageSize]);

  // Persist last read page smoothly (debounced during rapid page flipping)
  const jumpToPage = useCallback(
    (target: number, options?: { preserveScroll?: boolean }) => {
      const nextPage = clampPageNumber(target, pageCount);
      if (viewMode === 'continuous' && !options?.preserveScroll) {
        pendingContinuousScrollToPageRef.current = nextPage;
      } else if (options?.preserveScroll) {
        suppressNextContScrollRef.current = true;
      }
      if (nextPage === pageNumberRef.current) {
        setPageInput(String(nextPage));
        return;
      }
      void flushPendingPageSave();
      void flushPendingSheetSaves();
      clearPlacementModes();
      resetPageTextHistoryRefs();
      lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      setSelectedNoteId(null);
      setNewlyCreatedNoteId(null);
      setShowNextNoteHint(false);
      setPageNumber(nextPage);
      setPageInput(String(nextPage));
      scheduleLastPagePatch(nextPage);
    },
    [
      clearPlacementModes,
      flushPendingPageSave,
      flushPendingSheetSaves,
      pageCount,
      resetPageTextHistoryRefs,
      scheduleLastPagePatch,
      viewMode,
    ]
  );

  // Fade laser trails smoothly
  useEffect(() => {
    if (laserTrails.length === 0) return;
    const tid = window.setInterval(() => {
      setLaserTrails((prev) =>
        prev
          .map((t) => ({ ...t, opacity: t.opacity - 0.08 }))
          .filter((t) => t.opacity > 0.04)
      );
    }, 45);
    return () => window.clearInterval(tid);
  }, [laserTrails.length]);

  // Bookmark toggle
  const isBookmarked = book.bookmarks.includes(pageNumber);
  const toggleBookmark = () => {
    const nextBookmarks = isBookmarked
      ? book.bookmarks.filter((p) => p !== pageNumber)
      : [...book.bookmarks, pageNumber].sort((a, b) => a - b);
    patchBook({ bookmarks: nextBookmarks });
  };

  // Zoom step & fit actions (shared by PDF pages and blank solving sheets)
  const handleStepZoom = (direction: 'in' | 'out') => {
    dismissFloatingEditors();
    const nextZoom = stepZoom(zoomRef.current, direction);
    if (Math.abs(nextZoom - zoomRef.current) < 0.005) return;
    const el = scrollViewportRef.current;
    if (!el) {
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
      return;
    }
    scheduleAnchoredZoom(nextZoom, el.clientWidth / 2, el.clientHeight / 2);
  };

  const handleFitWidth = () => {
    const el = scrollViewportRef.current;
    if (!el) return;
    dismissFloatingEditors();
    const nextZoom = selectedUnifiedSheet
      ? computeFitWidthZoom(
          el.clientWidth,
          computeBlankSheetDimensions(
            baseDims.width,
            selectedUnifiedSheet.heightScale || 1.5,
            zoom
          ).baseWidth,
          'single',
          56
        )
      : computeFitWidthZoom(el.clientWidth, baseDims.width, viewMode, 56);
    scheduleAnchoredZoom(nextZoom, el.clientWidth / 2, el.clientHeight / 2);
  };

  const handleFitPage = () => {
    const el = scrollViewportRef.current;
    if (!el) return;
    dismissFloatingEditors();
    const nextZoom = selectedUnifiedSheet
      ? (() => {
          const sheetDims = computeBlankSheetDimensions(
            baseDims.width,
            selectedUnifiedSheet.heightScale || 1.5,
            zoom
          );
          return computeFitPageZoom(
            el.clientWidth,
            el.clientHeight,
            sheetDims.baseWidth,
            sheetDims.fitPageHeight,
            'single',
            56
          );
        })()
      : computeFitPageZoom(el.clientWidth, el.clientHeight, baseDims.width, baseDims.height, viewMode, 56);
    if (viewMode === 'continuous' && !selectedUnifiedSheet) {
      scheduleAnchoredZoom(nextZoom, el.clientWidth / 2, el.clientHeight / 2);
      return;
    }
    pendingZoomAnchorRef.current = null;
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    el.scrollLeft = 0;
    el.scrollTop = 0;
  };

  const toolRef = useRef<AnnotationTool>(tool);
  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  // Tool change helpers
  const selectTool = useCallback(
    (next: AnnotationTool) => {
      if (next !== toolRef.current) {
        resetPageTextHistoryRefs();
        lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      }
      if (next !== 'eraser' && next !== 'pan') {
        setPrevDrawTool(next);
      }
      setTool(next);
      setSelectedHighlight(null);
      setCalloutMode(false);
      if (pendingTapRef.current?.kind === 'callout') {
        pendingTapRef.current = null;
      }
      if (next !== 'text') {
        clearPlacementModes();
        setShowNextNoteHint(false);
      }
    },
    [clearPlacementModes, resetPageTextHistoryRefs, setSelectedHighlight]
  );

  const finishEditingPdfNote = useCallback(
    (opts?: { exitToPan?: boolean; showHint?: boolean }) => {
      const stageEl = stageContainerRef.current;
      if (stageEl) {
        const activeEl = document.activeElement;
        if (
          activeEl instanceof HTMLElement &&
          stageEl.contains(activeEl) &&
          (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT')
        ) {
          activeEl.blur();
        }
      }
      setSelectedNoteId(null);
      setNewlyCreatedNoteId(null);
      lastPageTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
      flushLocalPageSaveOnly();
      if (opts?.exitToPan) {
        setShowNextNoteHint(false);
        selectTool('pan');
      } else if (opts?.showHint) {
        setShowNextNoteHint(true);
      }
    },
    [flushLocalPageSaveOnly, selectTool]
  );

  // Convert client pointer to canonical unrotated 0..1 page coordinates
  const pointerToCanonical = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const el = stageContainerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const displayPt: Point2D = {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
      };
      return clampPoint(unrotatePointNorm(displayPt, currentPageRotation));
    },
    [currentPageRotation]
  );

  const placeCalloutAt = (pt: Point2D, displayX: number) => {
    const count = (pageDocRef.current.callouts?.length || 0) + 1;
    const side = resolveCalloutDropSide(displayX);
    commitPageDoc((prev) => ({
      ...prev,
      callouts: [
        ...(prev.callouts || []),
        {
          id: generateId('cal'),
          x: pt.x,
          y: pt.y,
          side,
          label: String(count),
          color: '#8C6D3F',
          createdAt: Date.now(),
        },
      ],
      margins: {
        ...prev.margins,
        [side]: {
          ...(prev.margins?.[side] || createEmptyMargin()),
          enabled: true,
        },
      },
    }));
    setCalloutMode(false);
  };

  const placeStickyAt = (pt: Point2D) => {
    const idx = (pageDocRef.current.stickySheets?.length || 0) + 1;
    const sheet = createStickySheet(pt.x, pt.y, idx, textStyle.color);
    commitPageDoc((prev) => ({
      ...prev,
      stickySheets: [...(prev.stickySheets || []), sheet],
    }));
    setStickyPinMode(false);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (selectedUnifiedSheet) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activeTouchCountRef.current >= 2 || Date.now() < pinchCooldownUntilRef.current) {
      pendingTapRef.current = null;
      return;
    }

    const target = e.target as HTMLElement;
    if (
      target.closest('[data-text-note="true"]') ||
      target.closest('[data-sticky-sheet="true"]') ||
      target.closest('[data-sticky-pin="true"]') ||
      target.closest('[data-callout-pin="true"]')
    ) {
      return;
    }

    const pt = pointerToCanonical(e.clientX, e.clientY);
    if (!pt) return;

    const pointerDecision = evaluatePointerInput(e.pointerType, palmRejection, tool === 'pan');
    if (!pointerDecision.allowAnnotate) {
      if (tool !== 'pan') {
        // Stylus-only mode active & finger touched: pan cleanly without writing or dropping notes
        const vp = scrollViewportRef.current;
        if (vp && e.isPrimary !== false) {
          drawStateRef.current = {
            kind: 'pan',
            pointerId: e.pointerId,
            rawPoints: [],
            startPt: pt,
            lastPt: pt,
            panStartX: e.clientX,
            panStartY: e.clientY,
            scrollStartLeft: vp.scrollLeft,
            scrollStartTop: vp.scrollTop,
            eraserPushedHistory: false,
            laserId: null,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }
    }

    // Callout connector drop mode
    if (calloutMode) {
      e.preventDefault();
      const el = stageContainerRef.current;
      const rect = el?.getBoundingClientRect();
      const displayX =
        rect && rect.width > 0
          ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
          : pt.x;
      if (e.pointerType === 'touch') {
        pendingTapRef.current = {
          kind: 'callout',
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          pt,
          displayX,
          multiTouchOccurred: false,
        };
        return;
      }
      placeCalloutAt(pt, displayX);
      return;
    }

    // Sticky sheet placement mode (works regardless of active tool)
    if (stickyPinMode) {
      e.preventDefault();
      if (e.pointerType === 'touch') {
        pendingTapRef.current = {
          kind: 'sticky',
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          pt,
          multiTouchOccurred: false,
        };
        return;
      }
      placeStickyAt(pt);
      return;
    }

    // Text creation
    if (tool === 'text') {
      e.preventDefault();
      if (e.pointerType === 'touch') {
        pendingTapRef.current = {
          kind: 'text',
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          pt,
          hadSelectedNote: selectedNoteIdRef.current !== null,
          multiTouchOccurred: false,
        };
        return;
      }
      if (selectedNoteIdRef.current !== null) {
        finishEditingPdfNote({ showHint: true });
        return;
      }
      const note = createRichTextNote(
        pt.x,
        pt.y,
        textStyle,
        getNextNoteZIndex(pageDocRef.current.textNotes)
      );
      commitPageDoc((prev) => ({
        ...prev,
        textNotes: [...prev.textNotes, note],
      }));
      setShowNextNoteHint(false);
      setNewlyCreatedNoteId(note.id);
      setSelectedNoteId(note.id);
      return;
    }

    // Pan tool: defer highlight popover to clean single-finger pointerup so pinching never triggers it
    if (tool === 'pan') {
      const hitHl = findHighlighterAt(pageDocRef.current.strokes, pt, currentPageRotation);
      pendingTapRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        hitHighlightId: hitHl?.id || null,
        multiTouchOccurred: false,
      };
      const vp = scrollViewportRef.current;
      if (vp) {
        drawStateRef.current = {
          kind: 'pan',
          pointerId: e.pointerId,
          rawPoints: [],
          startPt: pt,
          lastPt: pt,
          panStartX: e.clientX,
          panStartY: e.clientY,
          scrollStartLeft: vp.scrollLeft,
          scrollStartTop: vp.scrollTop,
          eraserPushedHistory: false,
          laserId: null,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    // Eraser tool
    if (tool === 'eraser') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (eraserMode === 'region') {
        drawStateRef.current = {
          kind: 'region',
          pointerId: e.pointerId,
          rawPoints: [],
          startPt: pt,
          lastPt: pt,
          panStartX: 0,
          panStartY: 0,
          scrollStartLeft: 0,
          scrollStartTop: 0,
          eraserPushedHistory: false,
          laserId: null,
        };
        const initialBox = { x: pt.x, y: pt.y, w: 0.001, h: 0.001 };
        eraserRegionRectRef.current = initialBox;
        ghostStrokeIdsRef.current = null;
        ghostTextNoteIdsRef.current = null;
        setEraserRegionRect(initialBox);
        setGhostStrokeIds(null);
        setGhostTextNoteIds(null);
        return;
      }

      drawStateRef.current = {
        kind: 'eraser',
        pointerId: e.pointerId,
        rawPoints: [],
        startPt: pt,
        lastPt: pt,
        panStartX: 0,
        panStartY: 0,
        scrollStartLeft: 0,
        scrollStartTop: 0,
        eraserPushedHistory: false,
        laserId: null,
      };
      const radius = eraserSize / 1000;
      const pageAspect =
        currentPageRotation === 90 || currentPageRotation === 270
          ? baseDims.height > 0
            ? baseDims.width / baseDims.height
            : 1 / 1.294
          : baseDims.width > 0
          ? baseDims.height / baseDims.width
          : 1.294;
      const hit = findEraserPreviewIds(
        pageDocRef.current.strokes,
        pageDocRef.current.textNotes,
        pt,
        radius,
        'stroke',
        eraserFilter,
        pageAspect
      );
      if (hit.strokeIds.size > 0) {
        ghostStrokeIdsRef.current = new Set(hit.strokeIds);
        setGhostStrokeIds(ghostStrokeIdsRef.current);
      } else {
        ghostStrokeIdsRef.current = null;
        setGhostStrokeIds(null);
      }
      if (eraserMode === 'stroke' && hit.textNoteIds.size > 0) {
        ghostTextNoteIdsRef.current = new Set(hit.textNoteIds);
        setGhostTextNoteIds(ghostTextNoteIdsRef.current);
      } else {
        ghostTextNoteIdsRef.current = null;
        setGhostTextNoteIds(null);
      }
      return;
    }

    // Pen Laser Pointer (ephemeral)
    if (tool === 'pen' && penStyle === 'laser') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const lid = generateId('las');
      drawStateRef.current = {
        kind: 'laser',
        pointerId: e.pointerId,
        rawPoints: [pt],
        startPt: pt,
        lastPt: pt,
        panStartX: 0,
        panStartY: 0,
        scrollStartLeft: 0,
        scrollStartTop: 0,
        eraserPushedHistory: false,
        laserId: lid,
      };
      setLaserTrails((prev) => [...prev, { id: lid, points: [pt], opacity: 1, width: penWidth * 1.4 }]);
      return;
    }

    // Pen or Highlighter stroke start
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pressure = resolveStylusPressure(e.pointerType, e.pressure);
    const firstPt: Point2D = pressure !== undefined ? { ...pt, p: pressure } : pt;
    drawStateRef.current = {
      kind: 'stroke',
      pointerId: e.pointerId,
      rawPoints: [firstPt],
      startPt: firstPt,
      lastPt: firstPt,
      panStartX: 0,
      panStartY: 0,
      scrollStartLeft: 0,
      scrollStartTop: 0,
      eraserPushedHistory: false,
      laserId: null,
    };
    const isHl = tool === 'highlighter';
    const preview: StrokeAnnotation = {
      id: '__active__',
      tool: isHl ? 'highlighter' : 'pen',
      color: isHl ? highlightColor : penColor,
      width: isHl ? highlightWidth : penWidth,
      opacity: isHl ? highlightOpacity : penOpacity,
      points: [firstPt],
      ...(!isHl && penStyle !== 'laser' ? { penStyle } : {}),
      ...(!isHl && penShape !== 'free' ? { shape: penShape } : {}),
      ...(isHl ? { markupStyle } : {}),
      ...(isHl && highlightTag ? { highlightTag } : {}),
      createdAt: Date.now(),
    };
    activeStrokeRef.current = preview;
    setActiveStroke(preview);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pendingTap = pendingTapRef.current;
    if (pendingTap && pendingTap.pointerId === e.pointerId) {
      if (Math.hypot(e.clientX - pendingTap.startX, e.clientY - pendingTap.startY) > 8) {
        pendingTapRef.current = null;
      }
    }

    const ds = drawStateRef.current;
    if (!ds.kind || ds.pointerId !== e.pointerId) return;

    if (ds.kind === 'pan') {
      const vp = scrollViewportRef.current;
      if (vp) {
        vp.scrollLeft = ds.scrollStartLeft - (e.clientX - ds.panStartX);
        vp.scrollTop = ds.scrollStartTop - (e.clientY - ds.panStartY);
      }
      return;
    }

    const pt = pointerToCanonical(e.clientX, e.clientY);
    if (!pt) return;

    if (ds.kind === 'laser' && ds.laserId) {
      ds.rawPoints.push(pt);
      const pts = ds.rawPoints.slice(-40);
      setLaserTrails((prev) =>
        prev.map((t) => (t.id === ds.laserId ? { ...t, points: pts, opacity: 1 } : t))
      );
      return;
    }

    if (ds.kind === 'region' && ds.startPt) {
      const x = Math.min(ds.startPt.x, pt.x);
      const y = Math.min(ds.startPt.y, pt.y);
      const w = Math.max(0.002, Math.abs(pt.x - ds.startPt.x));
      const h = Math.max(0.002, Math.abs(pt.y - ds.startPt.y));
      const box = { x, y, w, h };
      eraserRegionRectRef.current = box;
      setEraserRegionRect(box);
      const preview = findRegionPreviewIds(
        pageDocRef.current.strokes,
        pageDocRef.current.textNotes,
        box,
        eraserFilter
      );
      ghostStrokeIdsRef.current = preview.strokeIds.size > 0 ? preview.strokeIds : null;
      ghostTextNoteIdsRef.current = preview.textNoteIds.size > 0 ? preview.textNoteIds : null;
      setGhostStrokeIds(ghostStrokeIdsRef.current);
      setGhostTextNoteIds(ghostTextNoteIdsRef.current);
      return;
    }

    if (ds.kind === 'eraser' && ds.lastPt) {
      const radius = eraserSize / 1000;
      const pageAspect =
        currentPageRotation === 90 || currentPageRotation === 270
          ? baseDims.height > 0
            ? baseDims.width / baseDims.height
            : 1 / 1.294
          : baseDims.width > 0
          ? baseDims.height / baseDims.width
          : 1.294;
      if (eraserMode === 'partial') {
        const res = eraseStrokesWithFilter(
          pageDocRef.current.strokes,
          'partial',
          ds.lastPt.x,
          ds.lastPt.y,
          pt.x,
          pt.y,
          radius,
          eraserFilter,
          pageAspect
        );
        if (res.changed) {
          commitPageDoc(
            (prev) => ({ ...prev, strokes: res.strokes }),
            !ds.eraserPushedHistory
          );
          ds.eraserPushedHistory = true;
        }
        if (eraserFilter.text) {
          const hitNote = findTextNoteAt(
            pageDocRef.current.textNotes,
            pt.x,
            pt.y,
            radius,
            pageAspect
          );
          if (hitNote) {
            commitPageDoc(
              (prev) => ({
                ...prev,
                textNotes: prev.textNotes.filter((n) => n.id !== hitNote.id),
              }),
              !ds.eraserPushedHistory
            );
            ds.eraserPushedHistory = true;
          }
        }
      } else {
        const hit = findEraserPreviewIds(
          pageDocRef.current.strokes,
          pageDocRef.current.textNotes,
          pt,
          radius,
          'stroke',
          eraserFilter,
          pageAspect
        );
        if (hit.strokeIds.size > 0) {
          const nextStrokes = new Set(ghostStrokeIdsRef.current || []);
          let changed = false;
          hit.strokeIds.forEach((id) => {
            if (!nextStrokes.has(id)) {
              nextStrokes.add(id);
              changed = true;
            }
          });
          if (changed) {
            ghostStrokeIdsRef.current = nextStrokes;
            setGhostStrokeIds(nextStrokes);
          }
        }
        if (hit.textNoteIds.size > 0) {
          const nextNotes = new Set(ghostTextNoteIdsRef.current || []);
          let changedNotes = false;
          hit.textNoteIds.forEach((id) => {
            if (!nextNotes.has(id)) {
              nextNotes.add(id);
              changedNotes = true;
            }
          });
          if (changedNotes) {
            ghostTextNoteIdsRef.current = nextNotes;
            setGhostTextNoteIds(nextNotes);
          }
        }
      }
      ds.lastPt = pt;
      return;
    }

    if (ds.kind === 'stroke' && ds.startPt) {
      const pressure = resolveStylusPressure(e.pointerType, e.pressure);
      const nextPt: Point2D = pressure !== undefined ? { ...pt, p: pressure } : pt;
      const isHl = tool === 'highlighter';
      const cur = activeStrokeRef.current;

      if (isHl && markupStyle === 'area') {
        const area = buildAreaHighlight(
          rotatePointNorm(ds.startPt, currentPageRotation),
          rotatePointNorm(nextPt, currentPageRotation),
          currentPageRotation
        );
        if (cur) {
          cur.rects = [area.rect];
          cur.points = area.points;
          scheduleActiveStrokeFlush();
        }
        ds.lastPt = nextPt;
        return;
      }

      if (!isHl && penShape !== 'free') {
        const pageAspect =
          currentPageRotation === 90 || currentPageRotation === 270
            ? baseDims.height > 0
              ? baseDims.width / baseDims.height
              : 1 / 1.294
            : baseDims.width > 0
            ? baseDims.height / baseDims.width
            : 1.294;
        const shapePts = buildShapePoints(penShape, ds.startPt, nextPt, e.shiftKey, pageAspect);
        if (cur) {
          cur.points = shapePts;
          scheduleActiveStrokeFlush();
        }
        ds.lastPt = nextPt;
        return;
      }

      ds.rawPoints.push(nextPt);
      if (cur) {
        cur.points = ds.rawPoints;
        scheduleActiveStrokeFlush();
      }
      ds.lastPt = nextPt;
    }
  };

  const handleStagePointerCancel = () => {
    pendingTapRef.current = null;
    cancelPreviewRaf();
    activeStrokeRef.current = null;
    setActiveStroke(null);
    eraserRegionRectRef.current = null;
    ghostStrokeIdsRef.current = null;
    ghostTextNoteIdsRef.current = null;
    setEraserRegionRect(null);
    setGhostStrokeIds(null);
    setGhostTextNoteIds(null);
    drawStateRef.current = {
      kind: null,
      pointerId: -1,
      rawPoints: [],
      startPt: null,
      lastPt: null,
      panStartX: 0,
      panStartY: 0,
      scrollStartLeft: 0,
      scrollStartTop: 0,
      eraserPushedHistory: false,
      laserId: null,
    };
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pendingTap = pendingTapRef.current;
    if (pendingTap && pendingTap.pointerId === e.pointerId) {
      pendingTapRef.current = null;
      const isTap = isCleanSingleTap({
        startX: pendingTap.startX,
        startY: pendingTap.startY,
        endX: e.clientX,
        endY: e.clientY,
        multiTouchOccurred: pendingTap.multiTouchOccurred || activeTouchCountRef.current >= 2,
        now: Date.now(),
        pinchCooldownUntil: pinchCooldownUntilRef.current,
      });
      if (pendingTap.kind === 'callout') {
        if (isTap) {
          placeCalloutAt(pendingTap.pt, pendingTap.displayX);
        }
        return;
      }
      if (pendingTap.kind === 'sticky') {
        if (isTap) {
          placeStickyAt(pendingTap.pt);
        }
        return;
      }
      if (pendingTap.kind === 'text') {
        if (isTap) {
          if (pendingTap.hadSelectedNote) {
            finishEditingPdfNote({ showHint: true });
            return;
          }
          const note = createRichTextNote(
            pendingTap.pt.x,
            pendingTap.pt.y,
            textStyle,
            getNextNoteZIndex(pageDocRef.current.textNotes)
          );
          commitPageDoc((prev) => ({
            ...prev,
            textNotes: [...prev.textNotes, note],
          }));
          setShowNextNoteHint(false);
          setNewlyCreatedNoteId(note.id);
          setSelectedNoteId(note.id);
        }
        return;
      }
      if (pendingTap.kind === 'pan' && isTap) {
        if (pendingTap.hitHighlightId) {
          const hitHl = pageDocRef.current.strokes.find((s) => s.id === pendingTap.hitHighlightId);
          const el = stageContainerRef.current;
          if (hitHl && el) {
            const r = el.getBoundingClientRect();
            const bounds = getHighlightDisplayBounds(hitHl, currentPageRotation);
            setSelectedHighlight({
              strokeId: hitHl.id,
              rect: {
                left: r.left + bounds.x * r.width,
                top: r.top + bounds.y * r.height,
                bottom: r.top + (bounds.y + bounds.h) * r.height,
                width: bounds.w * r.width,
              },
            });
          } else {
            setSelectedHighlight(null);
          }
        } else {
          setSelectedHighlight(null);
          setSelectedNoteId(null);
        }
      }
    }

    const ds = drawStateRef.current;
    if (!ds.kind || ds.pointerId !== e.pointerId) return;

    const kind = ds.kind;
    const rawPoints = ds.rawPoints;
    const startPt = ds.startPt;
    const lastPt = ds.lastPt;

    drawStateRef.current = {
      kind: null,
      pointerId: -1,
      rawPoints: [],
      startPt: null,
      lastPt: null,
      panStartX: 0,
      panStartY: 0,
      scrollStartLeft: 0,
      scrollStartTop: 0,
      eraserPushedHistory: false,
      laserId: null,
    };

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (kind === 'pan' || kind === 'laser') return;

    if (kind === 'region') {
      const box = eraserRegionRectRef.current;
      eraserRegionRectRef.current = null;
      ghostStrokeIdsRef.current = null;
      ghostTextNoteIdsRef.current = null;
      setEraserRegionRect(null);
      setGhostStrokeIds(null);
      setGhostTextNoteIds(null);
      if (box) {
        const res = eraseInRegion(
          pageDocRef.current.strokes,
          pageDocRef.current.textNotes,
          box,
          eraserFilter
        );
        if (res.changed) {
          commitPageDoc((prev) => ({
            ...prev,
            strokes: res.strokes,
            textNotes: res.textNotes,
          }));
        }
      }
      if (eraserAutoReturn) selectTool(prevDrawTool);
      return;
    }

    if (kind === 'eraser') {
      const removeStrokeIds = ghostStrokeIdsRef.current;
      const removeNoteIds = ghostTextNoteIdsRef.current;
      ghostStrokeIdsRef.current = null;
      ghostTextNoteIdsRef.current = null;
      setGhostStrokeIds(null);
      setGhostTextNoteIds(null);
      if (
        eraserMode === 'stroke' &&
        ((removeStrokeIds && removeStrokeIds.size > 0) || (removeNoteIds && removeNoteIds.size > 0))
      ) {
        commitPageDoc((prev) => ({
          ...prev,
          strokes:
            removeStrokeIds && removeStrokeIds.size > 0
              ? prev.strokes.filter((s) => !removeStrokeIds.has(s.id))
              : prev.strokes,
          textNotes:
            removeNoteIds && removeNoteIds.size > 0
              ? prev.textNotes.filter((n) => !removeNoteIds.has(n.id))
              : prev.textNotes,
        }));
      }
      if (eraserAutoReturn) selectTool(prevDrawTool);
      return;
    }

    if (kind === 'stroke' && startPt && lastPt) {
      const isHl = tool === 'highlighter';
      cancelPreviewRaf();
      activeStrokeRef.current = null;
      setActiveStroke(null);

      if (isHl && markupStyle === 'area') {
        const area = buildAreaHighlight(
          rotatePointNorm(startPt, currentPageRotation),
          rotatePointNorm(lastPt, currentPageRotation),
          currentPageRotation
        );
        if (area.rect.w < 0.004 && area.rect.h < 0.004) return;
        const created: StrokeAnnotation = {
          id: generateId('hl'),
          tool: 'highlighter',
          color: highlightColor,
          width: highlightWidth,
          opacity: highlightOpacity,
          points: area.points,
          rects: [area.rect],
          markupStyle: 'area',
          ...(highlightTag ? { highlightTag } : {}),
          createdAt: Date.now(),
        };
        commitPageDoc((prev) => ({ ...prev, strokes: [...prev.strokes, created] }));
        return;
      }

      if (isHl && highlightSnap && activePageTextSpansRef.current.length > 0) {
        const displaySpans =
          currentPageRotation === 0
            ? activePageTextSpansRef.current
            : activePageTextSpansRef.current.map((sp) => ({
                ...rotateRectNorm(sp, currentPageRotation),
                str: sp.str,
              }));
        const pageAspect = baseDims.width > 0 ? baseDims.height / baseDims.width : 1.294;
        const snapped = snapMultiLineHighlights(
          rotatePointNorm(startPt, currentPageRotation),
          rotatePointNorm(lastPt, currentPageRotation),
          displaySpans,
          currentPageRotation,
          baseDims.width || 1000,
          pageAspect
        );
        if (snapped && snapped.rects.length > 0) {
          const created: StrokeAnnotation = {
            id: generateId('hl'),
            tool: 'highlighter',
            color: highlightColor,
            width: snapped.width || highlightWidth,
            opacity: isLineMarkupStyle(markupStyle)
              ? Math.max(0.75, highlightOpacity)
              : highlightOpacity,
            points: snapped.points,
            rects: snapped.rects,
            quote: snapped.quote,
            markupStyle,
            ...(highlightTag ? { highlightTag } : {}),
            createdAt: Date.now(),
          };
          commitPageDoc((prev) => ({ ...prev, strokes: [...prev.strokes, created] }));
          return;
        }
      }

      const pageAspect =
        currentPageRotation === 90 || currentPageRotation === 270
          ? baseDims.height > 0
            ? baseDims.width / baseDims.height
            : 1 / 1.294
          : baseDims.width > 0
          ? baseDims.height / baseDims.width
          : 1.294;
      const finalPoints =
        !isHl && penShape !== 'free'
          ? buildShapePoints(penShape, startPt, lastPt, e.shiftKey, pageAspect)
          : !isHl
          ? simplifyStrokePoints(smoothPoints(rawPoints, penSmoothing), 0.0012, pageAspect)
          : simplifyStrokePoints(rawPoints, 0.0016, pageAspect);

      if (finalPoints.length === 0) return;

      const autoLine =
        !isHl &&
        penShape === 'free' &&
        finalPoints.length >= 6 &&
        isStrokeStraightLineCandidate(finalPoints, pageAspect);

      const created: StrokeAnnotation = {
        id: generateId(isHl ? 'hl' : 'stk'),
        tool: isHl ? 'highlighter' : 'pen',
        color: isHl ? highlightColor : penColor,
        width: isHl ? highlightWidth : penWidth,
        opacity: isHl ? highlightOpacity : penOpacity,
        points: autoLine ? [finalPoints[0], finalPoints[finalPoints.length - 1]] : finalPoints,
        ...(!isHl && penStyle !== 'laser' ? { penStyle } : {}),
        ...(!isHl && penShape !== 'free' ? { shape: penShape } : autoLine ? { shape: 'line' as const } : {}),
        ...(isHl ? { markupStyle } : {}),
        ...(isHl && highlightTag ? { highlightTag } : {}),
        createdAt: Date.now(),
      };
      commitPageDoc((prev) => ({ ...prev, strokes: [...prev.strokes, created] }));
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      if (isTyping) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (fullPageSheetId || (splitOpen && lastInteractedPaneRef.current === 'split')) return;
        e.preventDefault();
        jumpToPage(stepPageByMode(pageNumberRef.current, pageCount, 'next', viewMode, coverOffset));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (fullPageSheetId || (splitOpen && lastInteractedPaneRef.current === 'split')) return;
        e.preventDefault();
        jumpToPage(stepPageByMode(pageNumberRef.current, pageCount, 'prev', viewMode, coverOffset));
      } else if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        setSelectedHighlight(null);
        setSelectedNoteId(null);
        setNewlyCreatedNoteId(null);
        setShowNextNoteHint(false);
        clearPlacementModes();
        if (drawerOpen) {
          setDrawerOpen(false);
          requestAnimationFrame(() => drawerToggleRef.current?.focus());
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') selectTool('pan');
        else if (k === 'p') selectTool('pen');
        else if (k === 'h') selectTool('highlighter');
        else if (k === 'e') selectTool('eraser');
        else if (k === 't') selectTool('text');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearPlacementModes, coverOffset, drawerOpen, fullPageSheetId, handleRedo, handleUndo, jumpToPage, pageCount, selectTool, splitOpen, viewMode]);

  // Tablet two-finger pinch-to-zoom, Safari gesture guard, and trackpad Ctrl+wheel zoom.
  // Scales the PDF reader itself while keeping the header and annotation tools fixed and crisp.
  useEffect(() => {
    const root = readerRootRef.current;
    const viewport = scrollViewportRef.current;
    if (!root || !viewport) return;

    const preventNativeGesture = (e: Event) => {
      e.preventDefault();
    };

    const clearPinchPreview = () => {
      const layer = zoomLayerRef.current;
      if (layer) {
        layer.style.transform = '';
        layer.style.transformOrigin = '';
        layer.style.willChange = '';
      }
      setPinchZoomPct(null);
    };

    const beginPinch = (touches: TouchList) => {
      const a = { x: touches[0].clientX, y: touches[0].clientY };
      const b = { x: touches[1].clientX, y: touches[1].clientY };
      const dist = computeTouchDistance(a, b);
      if (dist < 8) return;

      // Dismiss any open highlight popover/note editor & pending taps immediately on pinch
      dismissFloatingEditors();
      cancelBlankSheetGestureRef.current?.();

      // Cancel any in-progress single-finger pen/eraser/region stroke when a second finger touches down
      cancelPreviewRaf();
      activeStrokeRef.current = null;
      setActiveStroke(null);
      eraserRegionRectRef.current = null;
      ghostStrokeIdsRef.current = null;
      ghostTextNoteIdsRef.current = null;
      setEraserRegionRect(null);
      setGhostStrokeIds(null);
      setGhostTextNoteIds(null);
      if (drawStateRef.current.kind) {
        drawStateRef.current = {
          kind: null,
          pointerId: -1,
          rawPoints: [],
          startPt: null,
          lastPt: null,
          panStartX: 0,
          panStartY: 0,
          scrollStartLeft: 0,
          scrollStartTop: 0,
          eraserPushedHistory: false,
          laserId: null,
        };
      }

      clearPinchPreview();
      const vpRect = viewport.getBoundingClientRect();
      const mid = computeTouchMidpoint(a, b);
      const layer = zoomLayerRef.current;
      const layerRect = layer?.getBoundingClientRect();
      const originX = layerRect ? mid.x - layerRect.left : mid.x - vpRect.left;
      const originY = layerRect ? mid.y - layerRect.top : mid.y - vpRect.top;
      const startZoom = zoomRef.current;
      const uX = startZoom > 0 ? originX / startZoom : originX;
      const uY = startZoom > 0 ? originY / startZoom : originY;

      pinchStateRef.current = {
        active: true,
        startDist: dist,
        startZoom,
        lastZoom: startZoom,
        startMid: mid,
        lastMid: mid,
        uX,
        uY,
        originX,
        originY,
      };
      setPinchZoomPct(Math.round(startZoom * 100));
    };

    const onTouchStart = (e: TouchEvent) => {
      activeTouchCountRef.current = e.touches.length;
      if (e.touches.length >= 2) {
        pendingTapRef.current = null;
        e.preventDefault();
        beginPinch(e.touches);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      activeTouchCountRef.current = e.touches.length;
      if (e.touches.length < 2) return;
      e.preventDefault();

      if (!pinchStateRef.current?.active) {
        beginPinch(e.touches);
      }
      const p = pinchStateRef.current;
      if (!p) return;

      const a = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      const b = { x: e.touches[1].clientX, y: e.touches[1].clientY };
      const dist = computeTouchDistance(a, b);
      const curMid = computeTouchMidpoint(a, b);
      const nextZoom = computePinchTargetZoom(p.startZoom, p.startDist, dist);
      p.lastZoom = nextZoom;
      p.lastMid = curMid;

      const layer = zoomLayerRef.current;
      if (layer && p.startZoom > 0) {
        const preview = computePinchPreviewTransform({
          startMidX: p.startMid.x,
          startMidY: p.startMid.y,
          curMidX: curMid.x,
          curMidY: curMid.y,
          startZoom: p.startZoom,
          nextZoom,
        });
        layer.style.willChange = 'transform';
        layer.style.transformOrigin = `${p.originX}px ${p.originY}px`;
        layer.style.transform = `translate3d(${preview.panDx.toFixed(1)}px, ${preview.panDy.toFixed(1)}px, 0) scale(${preview.scale.toFixed(4)})`;
      }
      const pct = Math.round(nextZoom * 100);
      setPinchZoomPct((prev) => (prev === pct ? prev : pct));
    };

    const finishPinch = (e: TouchEvent) => {
      activeTouchCountRef.current = e.touches.length;
      const p = pinchStateRef.current;
      if (!p?.active || e.touches.length >= 2) return;
      pinchStateRef.current = null;
      pinchCooldownUntilRef.current = Date.now() + 250;
      clearPinchPreview();

      const vpRect = viewport.getBoundingClientRect();
      const finalAnchorX = p.lastMid.x - vpRect.left;
      const finalAnchorY = p.lastMid.y - vpRect.top;

      if (Math.abs(p.lastZoom - p.startZoom) >= 0.01) {
        scheduleAnchoredZoom(p.lastZoom, finalAnchorX, finalAnchorY, {
          uX: p.uX,
          uY: p.uY,
        });
      } else if (Math.hypot(p.lastMid.x - p.startMid.x, p.lastMid.y - p.startMid.y) >= 2) {
        const layer = zoomLayerRef.current;
        if (layer) {
          const layerRect = layer.getBoundingClientRect();
          const nextScroll = computeContentZoomAnchorScroll({
            contentOriginX: layerRect.left - vpRect.left + viewport.scrollLeft,
            contentOriginY: layerRect.top - vpRect.top + viewport.scrollTop,
            unscaledPointX: p.uX,
            unscaledPointY: p.uY,
            nextZoom: p.startZoom,
            anchorX: finalAnchorX,
            anchorY: finalAnchorY,
            maxScrollLeft: Math.max(0, viewport.scrollWidth - viewport.clientWidth),
            maxScrollTop: Math.max(0, viewport.scrollHeight - viewport.clientHeight),
          });
          viewport.scrollLeft = nextScroll.scrollLeft;
          viewport.scrollTop = nextScroll.scrollTop;
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const nextZoom = computeWheelZoomDelta(prevZoom, e.deltaY);
      if (Math.abs(nextZoom - prevZoom) < 0.005) return;
      dismissFloatingEditors();

      const vpRect = viewport.getBoundingClientRect();
      scheduleAnchoredZoom(nextZoom, e.clientX - vpRect.left, e.clientY - vpRect.top);
    };

    root.addEventListener('gesturestart', preventNativeGesture, { passive: false });
    root.addEventListener('gesturechange', preventNativeGesture, { passive: false });
    root.addEventListener('gestureend', preventNativeGesture, { passive: false });
    viewport.addEventListener('touchstart', onTouchStart, { passive: false });
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', finishPinch, { passive: true });
    viewport.addEventListener('touchcancel', finishPinch, { passive: true });
    viewport.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      clearPinchPreview();
      root.removeEventListener('gesturestart', preventNativeGesture);
      root.removeEventListener('gesturechange', preventNativeGesture);
      root.removeEventListener('gestureend', preventNativeGesture);
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', finishPinch);
      viewport.removeEventListener('touchcancel', finishPinch);
      viewport.removeEventListener('wheel', onWheel);
    };
  }, [cancelPreviewRaf, dismissFloatingEditors, scheduleAnchoredZoom]);

  // Reconnect missing local PDF blob
  const handleReconnectPdf = async (file: File) => {
    setReconnecting(true);
    try {
      const fp = await computePdfFingerprint(file);
      await putLocalPdfBlob(book.id, file);
      onLocalPdfRestored?.(book.id, file.size || 0);
      patchBook({
        fileName: file.name,
        fileSize: file.size,
        pdfFingerprint: fp,
      });
      setMissingPdf(false);
      setPdfTick((t) => t + 1);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to load PDF file.');
    } finally {
      setReconnecting(false);
    }
  };

  const handleRestoreFromDrive = useCallback(
    async (automatic = false) => {
      if (!canAttemptCloudSync()) {
        setDriveRestoreError(
          'You are offline. Reconnect to the internet to download this PDF from Google Drive, or choose the file from your device.'
        );
        return;
      }
      setDriveRestoreError(null);
      setReconnecting(true);
      setDriveRestorePct(0);
      try {
        let token = driveAccessToken;
        if (!token && !automatic) {
          token = await connectGoogleDrive();
        }
        if (!token) {
          if (!automatic) {
            setDriveRestoreError('Connect Google Drive to download this PDF.');
          }
          return;
        }
        let fileId = bookRef.current.driveFileId;
        if (fileId) {
          const check = await verifyDriveFileExists(token, fileId);
          if (!check.exists) {
            fileId = undefined;
          }
        }
        if (!fileId) {
          const folders = await ensureLibraryFolders(token);
          const found = await findDriveBookByAppProperty(token, book.id, folders.booksId);
          if (!found) {
            setDriveRestoreError(
              'The backup copy of this PDF could not be found in Google Drive (it may have been moved or deleted). Choose the PDF file from your device below.'
            );
            return;
          }
          fileId = found.id;
        }
        const blob = await downloadPdfFromDrive({
          token,
          fileId,
          expectedSize: bookRef.current.fileSize || 0,
          onProgress: (fraction) => {
            setDriveRestorePct(Math.round(fraction * 100));
          },
        });
        await putLocalPdfBlob(book.id, blob);
        onLocalPdfRestored?.(book.id, blob.size || 0);
        patchBook({
          driveFileId: fileId,
          driveSyncedAt: bookRef.current.driveSyncedAt || Date.now(),
          fileSize: blob.size || bookRef.current.fileSize,
        });
        setMissingPdf(false);
        setPdfTick((t) => t + 1);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveUnauthorized();
          setDriveRestoreError('Your Google Drive session expired. Click the button again to reconnect.');
        } else if (err instanceof DriveApiError && (err.status === 404 || err.status === 410)) {
          setDriveRestoreError(
            'The backup copy of this PDF could not be found in Google Drive. Choose the PDF file from your device below.'
          );
        } else {
          setDriveRestoreError(
            err instanceof Error ? err.message : 'Could not download PDF from Google Drive.'
          );
        }
      } finally {
        setDriveRestorePct(null);
        setReconnecting(false);
      }
    },
    [book.id, connectGoogleDrive, driveAccessToken, handleDriveUnauthorized, onLocalPdfRestored, patchBook]
  );

  // Automatically pull offloaded PDF back from Google Drive on open when online and connected
  useEffect(() => {
    if (!missingPdf) {
      if (autoRestoreAttemptedRef.current === book.id) {
        autoRestoreAttemptedRef.current = null;
      }
      return;
    }
    if (autoRestoreAttemptedRef.current === book.id) return;
    const decision = decideAutoRestoreOnOpen({
      hasDriveBackup: Boolean(book.driveFileId),
      hasDriveToken: Boolean(driveAccessToken),
      isOnline: isOnline && canAttemptCloudSync(),
    });
    if (decision === 'auto-download') {
      autoRestoreAttemptedRef.current = book.id;
      queueMicrotask(() => {
        void handleRestoreFromDrive(true);
      });
    }
  }, [book.driveFileId, book.id, driveAccessToken, handleRestoreFromDrive, isOnline, missingPdf]);

  // ActiveToolConfig shared with margins, stickies, scratchpad, and unified solving sheets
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
      textStyle,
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
      textStyle,
      tool,
    ]
  );

  // Favorite preset helpers
  const savePenFavorite = () => {
    if (penStyle === 'laser') return;
    const preset: PenFavoritePreset = {
      id: generateId('pf'),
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
  };

  const saveHlFavorite = () => {
    const preset: HighlightFavoritePreset = {
      id: generateId('hf'),
      color: highlightColor,
      width: highlightWidth,
      opacity: highlightOpacity,
      markupStyle,
      ...(highlightTag ? { highlightTag } : {}),
    };
    setHlFavorites((prev) => {
      const next = [...prev.slice(-7), preset];
      writeLocalJson('the_library_hl_favs_v1', next);
      return next;
    });
  };

  // Clear layer handler — strictly scoped to whichever surface is visible (blank sheet vs PDF page)
  const handleClearLayer = (layer: 'pen' | 'highlighter' | 'text' | 'all') => {
    if (selectedUnifiedSheet) {
      handleUpdateUnifiedSheet({
        ...selectedUnifiedSheet,
        strokes:
          layer === 'all'
            ? []
            : layer === 'pen'
            ? selectedUnifiedSheet.strokes.filter((s) => s.tool !== 'pen')
            : layer === 'highlighter'
            ? selectedUnifiedSheet.strokes.filter((s) => s.tool !== 'highlighter')
            : selectedUnifiedSheet.strokes,
        textNotes: layer === 'all' || layer === 'text' ? [] : selectedUnifiedSheet.textNotes,
      });
      return;
    }
    commitPageDoc((prev) => ({
      ...prev,
      strokes:
        layer === 'all'
          ? []
          : layer === 'pen'
          ? prev.strokes.filter((s) => s.tool !== 'pen')
          : layer === 'highlighter'
          ? prev.strokes.filter((s) => s.tool !== 'highlighter')
          : prev.strokes,
      textNotes: layer === 'all' || layer === 'text' ? [] : prev.textNotes,
    }));
  };

  const activeSurfaceStrokes = selectedUnifiedSheet
    ? selectedUnifiedSheet.strokes
    : pageDoc.strokes;
  const activeSurfaceTextCount = selectedUnifiedSheet
    ? selectedUnifiedSheet.textNotes.length
    : pageDoc.textNotes.length;
  const penCount = activeSurfaceStrokes.filter((s) => s.tool === 'pen').length;
  const highlightCount = activeSurfaceStrokes.filter((s) => s.tool === 'highlighter').length;
  const selectedHighlightStroke = selectedHighlight
    ? pageDoc.strokes.find((s) => s.id === selectedHighlight.strokeId) || null
    : null;

  const tintFilter = getTintFilter(tint);
  const blankSheetDims = selectedUnifiedSheet
    ? computeBlankSheetDimensions(
        baseDims.width,
        selectedUnifiedSheet.heightScale || 1.5,
        zoom
      )
    : null;
  const progressPct = computeReadingProgress(pageNumber, pageCount);
  const spreadPages = viewMode === 'spread' ? getSpreadPages(pageNumber, pageCount, coverOffset) : [pageNumber];
  const unrotatedFallbackDims = useMemo<UnrotatedPageSize>(() => {
    const firstCached = pageSizeCache[1];
    if (firstCached) return firstCached;
    const isQuarterTurn = currentPageRotation === 90 || currentPageRotation === 270;
    return isQuarterTurn
      ? { width: baseDims.height, height: baseDims.width }
      : { width: baseDims.width, height: baseDims.height };
  }, [baseDims.height, baseDims.width, currentPageRotation, pageSizeCache]);

  const continuousLayout = useMemo(() => {
    if (viewMode !== 'continuous') return null;
    return buildContinuousLayout({
      pageCount,
      zoom,
      defaultWidth: unrotatedFallbackDims.width,
      defaultHeight: unrotatedFallbackDims.height,
      pageSizes: pageSizeCache,
      getRotation: getPageRotation,
      gapPx: 24,
    });
  }, [getPageRotation, pageCount, pageSizeCache, unrotatedFallbackDims.height, unrotatedFallbackDims.width, viewMode, zoom]);

  const visibleContinuousRange = useMemo(() => {
    if (!continuousLayout) return { startPage: pageNumber, endPage: pageNumber, pages: [] as number[] };
    return computeVisibleContinuousRange({
      layout: continuousLayout,
      scrollTop: contScrollTop,
      viewportHeight: contViewportHeight,
      overscanPx: Math.max(640, contViewportHeight * 1.4),
      maxMountedPages: 12,
    });
  }, [contScrollTop, contViewportHeight, continuousLayout, pageNumber]);

  const continuousLayoutRef = useRef(continuousLayout);
  useEffect(() => {
    continuousLayoutRef.current = continuousLayout;
  }, [continuousLayout]);

  const isUnifiedSheetOpen = Boolean(selectedUnifiedSheet);

  // Enter continuous mode, open directly in continuous mode on page > 1, or return from a full-page sheet
  useEffect(() => {
    const prevMode = prevViewModeRef.current;
    prevViewModeRef.current = viewMode;
    const prevSheetOpen = prevSelectedSheetOpenRef.current;
    prevSelectedSheetOpenRef.current = isUnifiedSheetOpen;

    if (viewMode !== 'continuous') {
      initializedContinuousScrollRef.current = false;
      return;
    }
    if (isUnifiedSheetOpen) return;

    const switchedIntoContinuous = prevMode !== 'continuous';
    const returnedFromSheet = prevSheetOpen && !isUnifiedSheetOpen;
    const needsInitialAlign = !initializedContinuousScrollRef.current;
    initializedContinuousScrollRef.current = true;

    if (switchedIntoContinuous || returnedFromSheet || (needsInitialAlign && pageNumberRef.current > 1)) {
      pendingContinuousScrollToPageRef.current = pageNumberRef.current;
    }
  }, [isUnifiedSheetOpen, viewMode]);

  // Scroll viewport to target page in continuous mode when requested (Jump / Prev / Next / Mode switch / Sheet return)
  useLayoutEffect(() => {
    if (viewMode !== 'continuous' || isUnifiedSheetOpen || !continuousLayout) return;
    const vp = scrollViewportRef.current;
    if (!vp) return;

    const target = pendingContinuousScrollToPageRef.current;
    if (target !== null) {
      pendingContinuousScrollToPageRef.current = null;
      suppressNextContScrollRef.current = false;
      const padTop = parseFloat(window.getComputedStyle(vp).paddingTop) || 0;
      const nextTop = resolveContinuousScrollTarget({
        layout: continuousLayout,
        targetPage: target,
        paddingTopPx: padTop,
      });
      vp.scrollTop = nextTop;
      const relTop = Math.max(0, nextTop - padTop);
      queueMicrotask(() => {
        setContScrollTop(relTop);
        setContViewportHeight(vp.clientHeight || 800);
      });
      return;
    }

    if (suppressNextContScrollRef.current) {
      suppressNextContScrollRef.current = false;
    }
  }, [continuousLayout, isUnifiedSheetOpen, pageNumber, viewMode]);

  // Track continuous scroll offset + update active page indicator via debounced scroll-spy
  useEffect(() => {
    if (viewMode !== 'continuous' || isUnifiedSheetOpen) return;
    const vp = scrollViewportRef.current;
    if (!vp) return;

    const syncViewportMetrics = () => {
      const padTop = parseFloat(window.getComputedStyle(vp).paddingTop) || 0;
      const relTopNow = Math.max(0, vp.scrollTop - padTop);
      const nextH = vp.clientHeight || 800;
      setContScrollTop(relTopNow);
      setContViewportHeight(nextH);

      if (scrollSpyTimerRef.current !== null) {
        window.clearTimeout(scrollSpyTimerRef.current);
      }
      scrollSpyTimerRef.current = window.setTimeout(() => {
        scrollSpyTimerRef.current = null;
        if (drawStateRef.current.kind !== null) return;
        if (pendingContinuousScrollToPageRef.current !== null) return;
        const layout = continuousLayoutRef.current;
        if (!layout) return;
        const currentPadTop = parseFloat(window.getComputedStyle(vp).paddingTop) || 0;
        const relTop = Math.max(0, vp.scrollTop - currentPadTop);
        const nearBottom = vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 8;
        const detected = nearBottom
          ? layout.pageCount
          : findActiveContinuousPage(layout, relTop, vp.clientHeight || 800);
        if (detected !== pageNumberRef.current) {
          suppressNextContScrollRef.current = true;
          void flushPendingPageSave();
          void flushPendingSheetSaves();
          setPageNumber(detected);
          setPageInput(String(detected));
          scheduleLastPagePatch(detected);
        }
      }, 140);
    };

    const onScroll = () => {
      if (scrollSpyRafRef.current !== null) return;
      scrollSpyRafRef.current = requestAnimationFrame(() => {
        scrollSpyRafRef.current = null;
        syncViewportMetrics();
      });
    };

    syncViewportMetrics();
    vp.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      vp.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (scrollSpyRafRef.current !== null) {
        cancelAnimationFrame(scrollSpyRafRef.current);
        scrollSpyRafRef.current = null;
      }
      if (scrollSpyTimerRef.current !== null) {
        window.clearTimeout(scrollSpyTimerRef.current);
        scrollSpyTimerRef.current = null;
      }
    };
  }, [flushPendingPageSave, flushPendingSheetSaves, isUnifiedSheetOpen, scheduleLastPagePatch, splitAreaSize.height, viewMode]);

  const handleToggleSplitPin = useCallback(() => {
    if (splitPinnedRef.current) {
      setSplitPinned(false);
      setPinnedSheetRecord(null);
      pinnedSheetRef.current = null;
      return;
    }
    const target =
      (activeSplitSheetId
        ? splitSheetsForDrawer.find((s) => s.id === activeSplitSheetId)
        : null) || activeUnifiedSheets[0] || null;
    if (!target) return;
    pinnedSheetRef.current = target;
    setPinnedSheetRecord(target);
    setSplitPinned(true);
  }, [activeSplitSheetId, activeUnifiedSheets, splitSheetsForDrawer]);

  const continuousActivePageMounted =
    viewMode === 'continuous' && visibleContinuousRange.pages.includes(pageNumber);

  const leftMargin = pageDoc.margins?.left || createEmptyMargin();
  const rightMargin = pageDoc.margins?.right || createEmptyMargin();
  const scratchpadData = pageDoc.scratchpad || createEmptyScratchpad();
  const continuousLayerWidth = continuousLayout
    ? computeContinuousLayerWidth({
        layoutMaxWidth: continuousLayout.maxWidth,
        activePageWidth: canvasDims.width,
        leftMarginWidth: leftMargin.enabled ? leftMargin.width || 320 : 0,
        rightMarginWidth: rightMargin.enabled ? rightMargin.width || 320 : 0,
        rowGapPx: 16,
      })
    : canvasDims.width;

  return (
    <div
      ref={readerRootRef}
      style={{ touchAction: 'pan-x pan-y' }}
      className="flex h-dvh w-full flex-col overflow-hidden bg-[#ECE7DC] text-[#262320] dark:bg-[#11100E] dark:text-[#F2EFE7]"
    >
      {/* 1. Primary Reader Header Bar */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[#DDD6C9] bg-[#F7F4EE]/95 px-2.5 py-1.5 backdrop-blur-md sm:px-3.5 dark:border-[#28241F] dark:bg-[#191714]/95">
        <div className="flex min-w-[140px] flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              flushPendingLastPagePatch();
              void flushPendingPageSave();
              void flushPendingSheetSaves();
              onBack();
            }}
            aria-label="Back to library"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] text-[#3B3631] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#D9D2C7]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1 lg:max-w-[240px]">
            <p className="truncate font-serif text-sm font-medium leading-tight text-[#221F1C] dark:text-[#F2EFE7]">
              {book.title}
            </p>
            <p className="truncate text-[10px] text-[#7A7268] dark:text-[#A39B8F]">
              {breadcrumb} · {saveLabel}
            </p>
          </div>
        </div>

        {/* Center Page Navigation & View Controls */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
          {/* Page Jumper */}
          <div className="inline-flex h-8 shrink-0 items-center rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-1 dark:border-[#2E2A24] dark:bg-[#131210]">
            <button
              type="button"
              aria-label="Previous page"
              disabled={pageNumber <= 1}
              onClick={() =>
                jumpToPage(stepPageByMode(pageNumber, pageCount, 'prev', viewMode, coverOffset))
              }
              className="rounded-lg p-1 text-[#4A443C] hover:bg-[#EFEBE2] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#24211C]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Page number"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => {
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed >= 1) jumpToPage(parsed);
                else setPageInput(String(pageNumber));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = Number(pageInput);
                  if (Number.isFinite(parsed) && parsed >= 1) jumpToPage(parsed);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="w-10 bg-transparent text-center font-mono text-xs tabular-nums focus:outline-none"
            />
            <span className="pr-1 font-mono text-[10.5px] text-[#8A8276] tabular-nums">
              / {pageCount}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={pageNumber >= pageCount}
              onClick={() =>
                jumpToPage(stepPageByMode(pageNumber, pageCount, 'next', viewMode, coverOffset))
              }
              className="rounded-lg p-1 text-[#4A443C] hover:bg-[#EFEBE2] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#24211C]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Zoom Controls (center-anchored + / - / Fit) */}
          <div className="inline-flex h-8 shrink-0 items-center rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-0.5 dark:border-[#2E2A24] dark:bg-[#131210]">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => handleStepZoom('out')}
              className="rounded-lg p-1 text-[#4A443C] hover:bg-[#EFEBE2] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Fit page width"
              onClick={handleFitWidth}
              className="min-w-[38px] px-1 font-mono text-[11px] tabular-nums text-[#262320] hover:text-[#1F3F36] dark:text-[#E7E1D7] dark:hover:text-[#C9A96E]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => handleStepZoom('in')}
              className="rounded-lg p-1 text-[#4A443C] hover:bg-[#EFEBE2] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Fit whole page"
              title="Fit whole page"
              onClick={handleFitPage}
              className="rounded-lg p-1 text-[#736C62] hover:bg-[#EFEBE2] dark:text-[#A39B8F] dark:hover:bg-[#24211C]"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>

          {/* View Mode (accessible on tablets) */}
          <div className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] p-0.5 dark:border-[#2E2A24] dark:bg-[#131210]">
            {(
              [
                { id: 'single', label: 'Single page', icon: BookOpen },
                { id: 'spread', label: 'Two-page spread', icon: Columns2 },
                { id: 'continuous', label: 'Continuous scroll', icon: ScrollText },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => handleChangeViewMode(id)}
                className={`rounded-lg p-1.5 transition-colors ${
                  viewMode === id
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#6B645A] hover:bg-[#EFEBE2] dark:text-[#AEA69A] dark:hover:bg-[#24211C]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          {/* Reading Tint (icon-only below xl, label on xl+) */}
          <button
            type="button"
            aria-label={`Paper tint: ${tint}`}
            title={`Paper tint: ${tint} (click to cycle)`}
            onClick={() =>
              setTint((prev) => (prev === 'day' ? 'sepia' : prev === 'sepia' ? 'night' : 'day'))
            }
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-2 text-[11px] font-medium capitalize text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
          >
            {tint === 'night' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{tint}</span>
          </button>
        </div>

        {/* Right Controls: Rotate, Bookmark, Space, Drawer, Export, Tools, Theme */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
          {/* Rotate Whole PDF or Single Page Menu */}
          <button
            ref={rotationBtnRef}
            type="button"
            data-testid="reader-rotate-btn"
            aria-haspopup="dialog"
            aria-expanded={rotationMenuOpen}
            aria-controls={rotationMenuOpen ? rotationDialogId : undefined}
            aria-label="Rotate page or whole PDF"
            title="Rotate current page, a specific page, or the entire PDF"
            onClick={toggleRotationMenu}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
              rotationMenuOpen || globalRotation !== 0 || currentPageRotation !== 0 || customRotatedPages.length > 0
                ? 'border-[#1F3F36] bg-[#1F3F36]/12 text-[#1F3F36] dark:border-[#C9A96E] dark:bg-[#C9A96E]/15 dark:text-[#C9A96E]'
                : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#35312C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#DED7CC]'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Rotate</span>
            {currentPageRotation !== 0 && (
              <span className="font-mono text-[10px] tabular-nums">{currentPageRotation}°</span>
            )}
          </button>

          <StudySpaceMenu
            leftMarginEnabled={leftMargin.enabled}
            rightMarginEnabled={rightMargin.enabled}
            splitOpen={splitOpen}
            calloutMode={calloutMode}
            stickyPinMode={stickyPinMode}
            stickyCount={pageDoc.stickySheets?.length || 0}
            onToggleLeftMargin={() =>
              commitPageDoc((prev) => ({
                ...prev,
                margins: {
                  ...prev.margins,
                  left: {
                    ...(prev.margins?.left || createEmptyMargin()),
                    enabled: !(prev.margins?.left?.enabled),
                  },
                },
              }))
            }
            onToggleRightMargin={() =>
              commitPageDoc((prev) => ({
                ...prev,
                margins: {
                  ...prev.margins,
                  right: {
                    ...(prev.margins?.right || createEmptyMargin()),
                    enabled: !(prev.margins?.right?.enabled),
                  },
                },
              }))
            }
            onToggleSplit={handleToggleSplitView}
            onToggleCalloutMode={handleToggleCalloutPlacement}
            onToggleStickyPinMode={handleToggleStickyPlacement}
            onCreateSheet={(paperStyle, heightScale) =>
              handleCreateUnifiedSheet(paperStyle, heightScale, 'auto')
            }
          />

          <button
            type="button"
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            onClick={toggleBookmark}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              isBookmarked
                ? 'border-[#B4955F] bg-[#9A7B4F]/15 text-[#8E7043] dark:border-[#C9A96E] dark:text-[#C9A96E]'
                : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]'
            }`}
          >
            <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
          </button>

          <button
            ref={drawerToggleRef}
            type="button"
            aria-label="Toggle navigation drawer"
            aria-expanded={drawerOpen}
            aria-controls="reader-navigation-drawer"
            title="Notes, Highlights, Table of Contents & Page Thumbnails"
            onClick={() => setDrawerOpen((v) => !v)}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              drawerOpen
                ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]'
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            data-testid="reader-export-btn"
            onClick={() => setExportOpen(true)}
            title="Export annotated PDF & solving sheets"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-[#1F3F36]/25 bg-[#1F3F36] px-2.5 text-xs font-medium text-[#FAF8F4] transition-opacity hover:opacity-95 whitespace-nowrap dark:border-[#C9A96E]/35 dark:bg-[#C9A96E] dark:text-[#131210]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            aria-label={toolbarVisible ? 'Hide drawing toolbar' : 'Show drawing toolbar'}
            title={toolbarVisible ? 'Hide drawing toolbar' : 'Show drawing toolbar'}
            onClick={() => setToolbarVisible((v) => !v)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            title={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={onToggleDarkMode}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Thin Reading Progress Strip */}
      <div className="h-0.5 w-full shrink-0 bg-[#E4DDD0] dark:bg-[#23201B]">
        <div
          className="h-full bg-[#1F3F36] transition-all duration-150 dark:bg-[#C9A96E]"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* 2. Annotation Toolbar */}
      {toolbarVisible && (
        <div
          data-testid="annotation-tools-bar"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2DCD0] bg-[#FAF7F2]/95 px-2.5 py-1.5 sm:px-4 dark:border-[#26231E] dark:bg-[#171512]/95"
        >
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {/* Primary Tool Switcher */}
            <div
              role="group"
              aria-label="Annotation tools"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#DDD6C9] bg-[#F2EFE8] p-0.5 dark:border-[#2E2A24] dark:bg-[#131210]"
            >
              {(
                [
                  { id: 'pan', label: 'Pan', icon: Hand },
                  { id: 'pen', label: 'Pen', icon: PenTool },
                  { id: 'highlighter', label: 'Highlight', icon: Highlighter },
                  { id: 'eraser', label: 'Eraser', icon: Eraser },
                  { id: 'text', label: 'Text', icon: Type },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`tool-${id}`}
                  aria-pressed={tool === id}
                  onClick={() => selectTool(id)}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-all whitespace-nowrap ${
                    tool === id
                      ? 'bg-[#C9A96E] text-[#131210] shadow-xs dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'text-[#555048] hover:bg-[#E7E1D6] hover:text-[#262320] dark:text-[#B8B0A3] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            {/* Contextual Tool Options */}
            {tool === 'pen' && (
              <PenToolbarControls
                penColor={penColor}
                onChangeColor={(c) => {
                  setPenColor(c);
                  setPenRecentColors((prev) => [c, ...prev.filter((x) => x !== c)].slice(0, 6));
                }}
                recentColors={penRecentColors}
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
                onTogglePalmRejection={togglePalmRejection}
                favorites={penFavorites}
                onSaveFavorite={savePenFavorite}
                onApplyFavorite={(p) => {
                  setPenColor(p.color);
                  setPenWidth(p.width);
                  setPenOpacity(p.opacity);
                  setPenStyle(p.style);
                }}
                onRemoveFavorite={(id) => {
                  setPenFavorites((prev) => {
                    const next = prev.filter((x) => x.id !== id);
                    writeLocalJson('the_library_pen_favs_v1', next);
                    return next;
                  });
                }}
              />
            )}

            {tool === 'highlighter' && (
              <HighlighterToolbarControls
                highlightColor={highlightColor}
                onChangeColor={(c) => {
                  setHighlightColor(c);
                  setHlRecentColors((prev) => [c, ...prev.filter((x) => x !== c)].slice(0, 6));
                }}
                recentColors={hlRecentColors}
                highlightWidth={highlightWidth}
                onChangeWidth={setHighlightWidth}
                highlightOpacity={highlightOpacity}
                onChangeOpacity={setHighlightOpacity}
                highlightSnap={highlightSnap}
                onChangeSnap={setHighlightSnap}
                markupStyle={markupStyle}
                onChangeMarkupStyle={(style) => {
                  setMarkupStyle(style);
                  setHighlightOpacity(getHighlightDefaultOpacity(style));
                }}
                highlightTag={highlightTag}
                onChangeTag={setHighlightTag}
                favorites={hlFavorites}
                onSaveFavorite={saveHlFavorite}
                onApplyFavorite={(p) => {
                  setHighlightColor(p.color);
                  setHighlightWidth(p.width);
                  setHighlightOpacity(p.opacity);
                  setMarkupStyle(p.markupStyle);
                  setHighlightTag(p.highlightTag || null);
                }}
                onRemoveFavorite={(id) => {
                  setHlFavorites((prev) => {
                    const next = prev.filter((x) => x.id !== id);
                    writeLocalJson('the_library_hl_favs_v1', next);
                    return next;
                  });
                }}
              />
            )}

            {tool === 'eraser' && (
              <EraserToolbarControls
                eraserMode={eraserMode}
                onChangeMode={setEraserMode}
                eraserSize={eraserSize}
                onChangeSize={setEraserSize}
                eraserFilter={eraserFilter}
                onToggleFilter={(key) =>
                  setEraserFilter((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                autoReturn={eraserAutoReturn}
                onToggleAutoReturn={setEraserAutoReturn}
              />
            )}

            {tool === 'text' && (
              <TextToolbarControls
                style={textStyle}
                onChange={(patch) => setTextStyle((prev) => ({ ...prev, ...patch }))}
                stickyPinMode={stickyPinMode}
                onToggleStickyPinMode={handleToggleStickyPlacement}
              />
            )}
          </div>

          {/* Stylus-Only Toggle + Undo / Redo / Clear */}
          <div className="ml-auto flex max-w-full flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="stylus-only-toggle"
              aria-pressed={palmRejection}
              title={
                palmRejection
                  ? 'Stylus-only ON: Pen & mouse annotate; fingers scroll only without writing'
                  : 'Stylus-only OFF: Tap to ignore finger touches while writing with a pen'
              }
              onClick={() => togglePalmRejection(!palmRejection)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-all whitespace-nowrap ${
                palmRejection
                  ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] shadow-xs dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#555048] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#B8B0A3]'
              }`}
            >
              <PenTool className="h-3 w-3 shrink-0" />
              <span className="hidden sm:inline">{palmRejection ? 'Stylus only' : 'Touch + Pen'}</span>
            </button>
            <button
              type="button"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!canUndoActive}
              onClick={handleUndo}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] disabled:opacity-35 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!canRedoActive}
              onClick={handleRedo}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] disabled:opacity-35 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <ClearPageMenu
              penCount={penCount}
              highlightCount={highlightCount}
              textCount={activeSurfaceTextCount}
              onClearLayer={handleClearLayer}
            />
          </div>
        </div>
      )}

      {/* 3. Unified Solving Sheets Bar */}
      <SolvingSheetsBar
        pageNumber={pageNumber}
        sheets={activeUnifiedSheets}
        archivedSheets={archivedUnifiedSheets}
        activeSheetId={fullPageSheetId}
        splitSheetId={activeSplitSheetId}
        splitOpen={splitOpen}
        onSelectPdfPage={() => {
          setFullPageSheetId(null);
          setLastEditedSurface({ kind: 'pdf' });
        }}
        onSelectSheet={(id) => {
          clearPlacementModes();
          lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
          lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
          if (splitOpen) {
            if (splitPinnedRef.current && pinnedSheetRef.current?.id !== id) {
              setSplitPinned(false);
              setPinnedSheetRecord(null);
              pinnedSheetRef.current = null;
            }
            setSplitSheetId(id);
            setFullPageSheetId(null);
            lastInteractedPaneRef.current = 'split';
          } else {
            setFullPageSheetId(id);
          }
          setLastEditedSurface({ kind: 'sheet', sheetId: id });
        }}
        onCreateSheet={(paperStyle, heightScale) =>
          handleCreateUnifiedSheet(paperStyle, heightScale, 'auto')
        }
        onToggleSplit={handleToggleSplitView}
        onRestoreSheet={handleRestoreUnifiedSheet}
      />

      {/* Active Pin / Callout Placement Mode Banner */}
      {(calloutMode || stickyPinMode) && (
        <div
          data-testid="placement-mode-banner"
          className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-b border-[#D8C597] bg-[#FAF3DE] px-4 py-1.5 text-center text-xs text-[#4C3B17] dark:border-[#4D3F22] dark:bg-[#231E14] dark:text-[#E7D4A8]"
        >
          <span>
            {calloutMode
              ? 'Callout mode: Tap anywhere on the PDF page to place a margin callout dot.'
              : 'Sticky sheet mode: Tap anywhere on the PDF page to place a sticky sheet.'}
          </span>
          <button
            type="button"
            data-testid="cancel-placement-mode-btn"
            onClick={clearPlacementModes}
            className="rounded-md border border-[#B4955F] bg-[#FCFBF8] px-2 py-0.5 text-[11px] font-medium text-[#4C3B17] hover:bg-[#F2E9D2] dark:border-[#C9A96E]/60 dark:bg-[#191714] dark:text-[#E7D4A8]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Soft-archive Undo Toast */}
      {lastArchivedToast && (
        <div
          role="status"
          data-testid="sheet-archived-toast"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[#342F28] bg-[#1F1C18] px-4 py-2 text-xs text-[#F5F1E8] shadow-xl"
        >
          <span>Archived &ldquo;{lastArchivedToast.title}&rdquo;</span>
          <button
            type="button"
            onClick={() => handleRestoreUnifiedSheet(lastArchivedToast.id)}
            className="font-semibold text-[#C9A96E] hover:underline"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setLastArchivedToast(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Docked Full-Page Solving Sheet Header (stays stationary & viewport-fitted across all zoom levels) */}
      {selectedUnifiedSheet && blankSheetDims && (
        <div
          data-testid="unified-sheet-controls-bar"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C9] bg-[#FCFBF8]/95 px-2.5 py-2 backdrop-blur-xs sm:px-4 dark:border-[#2C2822] dark:bg-[#191714]/95"
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFullPageSheetId(null);
                setLastEditedSurface({ kind: 'pdf' });
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DDD6C9] px-2 py-1 text-[11px] font-medium text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:text-[#C4BCB0]"
            >
              <BookOpen className="h-3 w-3" />
              p. {pageNumber}
            </button>
            <input
              type="text"
              value={selectedUnifiedSheet.title}
              onChange={(e) =>
                handleUpdateUnifiedSheet(
                  {
                    ...selectedUnifiedSheet,
                    title: e.target.value,
                  },
                  { recordHistory: false }
                )
              }
              aria-label="Sheet title"
              className="min-w-[96px] max-w-[220px] rounded-md bg-transparent px-1.5 py-0.5 font-serif text-sm font-medium text-[#221F1C] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1F3F36] dark:text-[#F2EFE7] dark:focus:bg-[#131210]"
            />
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {PAPER_PRESETS.map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() =>
                    handleUpdateUnifiedSheet({
                      ...selectedUnifiedSheet,
                      paperStyle: style,
                    })
                  }
                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium capitalize ${
                    selectedUnifiedSheet.paperStyle === style
                      ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'text-[#6B645A] hover:bg-[#ECE7DD] dark:text-[#AEA69A]'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5">
              {SHEET_HEIGHT_PRESETS.map((mult) => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => {
                    const currentPreset = normalizeSheetHeightPreset(selectedUnifiedSheet.heightScale);
                    if (mult === currentPreset) return;
                    const analysis = analyzeSheetHeightShrink(
                      selectedUnifiedSheet.strokes,
                      selectedUnifiedSheet.textNotes,
                      selectedUnifiedSheet.heightScale,
                      mult
                    );
                    if (analysis.isShrink && analysis.affectedCount > 0) {
                      setPendingShrinkFullSheet({
                        sheetId: selectedUnifiedSheet.id,
                        nextMult: mult,
                        wouldClampCount: analysis.wouldClampCount,
                      });
                      return;
                    }
                    setPendingShrinkFullSheet(null);
                    handleUpdateUnifiedSheet(
                      rescaleUnifiedSheetHeight(selectedUnifiedSheet, mult)
                    );
                  }}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                    normalizeSheetHeightPreset(selectedUnifiedSheet.heightScale) === mult
                      ? 'bg-[#8C6D3F] text-white'
                      : 'text-[#6B645A] hover:bg-[#ECE7DD] dark:text-[#AEA69A]'
                  }`}
                >
                  {mult}×
                </button>
              ))}
            </div>
            {pendingShrinkFullSheet && pendingShrinkFullSheet.sheetId === selectedUnifiedSheet.id && (
              <div
                role="alert"
                data-testid="full-sheet-shrink-warning"
                className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#C99B58]/50 bg-[#FBF4E6] px-2 py-1 text-[10.5px] text-[#4E3A1A] dark:border-[#C9A96E]/35 dark:bg-[#241E14] dark:text-[#EAD8B4]"
              >
                <span>
                  Shrink to {pendingShrinkFullSheet.nextMult}×?{' '}
                  {pendingShrinkFullSheet.wouldClampCount > 0
                    ? `${pendingShrinkFullSheet.wouldClampCount} item(s) will flatten at bottom.`
                    : 'Lower notes will compress.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const targetMult = pendingShrinkFullSheet.nextMult;
                    setPendingShrinkFullSheet(null);
                    handleUpdateUnifiedSheet(
                      rescaleUnifiedSheetHeight(selectedUnifiedSheet, targetMult)
                    );
                  }}
                  className="rounded bg-[#8C6D3F] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#74582F]"
                >
                  Shrink anyway
                </button>
                <button
                  type="button"
                  onClick={() => setPendingShrinkFullSheet(null)}
                  className="rounded border border-[#D4C3A3] px-1.5 py-0.5 text-[10px] font-medium dark:border-[#5C4C30]"
                >
                  Keep
                </button>
              </div>
            )}
            {confirmClearFullSheetId === selectedUnifiedSheet.id ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#6E2B2A]/30 bg-[#FAF1F1] px-1.5 py-0.5 dark:border-[#E5A3A1]/30 dark:bg-[#241615]">
                <button
                  type="button"
                  onClick={() => {
                    handleUpdateUnifiedSheet({
                      ...selectedUnifiedSheet,
                      strokes: [],
                      textNotes: [],
                    });
                    setConfirmClearFullSheetId(null);
                  }}
                  className="rounded bg-[#6E2B2A] px-1.5 py-0.5 text-[10px] font-medium text-[#FAF8F4]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearFullSheetId(null)}
                  className="px-1 text-[10px] text-[#615A52] dark:text-[#AEA69A]"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={
                  selectedUnifiedSheet.strokes.length === 0 &&
                  selectedUnifiedSheet.textNotes.length === 0
                }
                onClick={() => setConfirmClearFullSheetId(selectedUnifiedSheet.id)}
                className="rounded-lg border border-[#DDD6C9] px-2 py-1 text-[10.5px] font-medium text-[#615A52] hover:border-[#6E2B2A] hover:text-[#6E2B2A] disabled:opacity-35 dark:border-[#2E2A24] dark:text-[#C4BCB0]"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => handleArchiveUnifiedSheet(selectedUnifiedSheet.id)}
              className="rounded-lg border border-[#D8C597] px-2 py-1 text-[10.5px] font-medium text-[#6E2B2A] hover:bg-[#6E2B2A]/10 dark:border-[#4D3F22] dark:text-[#E59D9C]"
            >
              Archive
            </button>
          </div>
        </div>
      )}

      {/* 4. Main Reading Stage */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Live Split Stage Container (measured independently of Navigation Drawer) */}
        <div
          ref={splitAreaRef}
          className={`relative flex min-h-0 min-w-0 flex-1 overflow-hidden ${
            splitOpen && effectiveSplitDirection === 'vertical' ? 'flex-col' : 'flex-row'
          }`}
        >
        {pinchZoomPct !== null && (
          <div
            data-testid="pinch-zoom-badge"
            className="pointer-events-none absolute top-3 left-1/2 z-40 -translate-x-1/2 rounded-full border border-[#342F28]/80 bg-[#1F1C18]/90 px-3 py-1 font-mono text-xs font-medium text-[#FAF8F4] tabular-nums shadow-lg backdrop-blur-xs"
          >
            {pinchZoomPct}%
          </div>
        )}
        <main
          ref={scrollViewportRef}
          onPointerDownCapture={() => {
            lastInteractedPaneRef.current = 'pdf';
          }}
          style={{ touchAction: 'pan-x pan-y' }}
          className="study-scroll relative min-h-0 min-w-0 flex-1 overflow-auto bg-[#E8E2D6] p-4 sm:p-6 dark:bg-[#0F0E0C]"
        >
          {/* Active Full-Page Unified Solving Sheet View */}
          {selectedUnifiedSheet && blankSheetDims ? (
            <div
              data-testid="unified-solving-sheet-stage"
              className="mx-auto w-fit pb-10"
            >
              <div
                ref={zoomLayerRef}
                data-testid="unified-sheet-zoom-layer"
                style={{
                  width: blankSheetDims.scaledWidth,
                  height: blankSheetDims.scaledHeight,
                }}
                className="overflow-hidden rounded-xl border border-[#D4CAB8] bg-[#FFFFFF] shadow-[0_14px_40px_rgba(38,35,32,0.12)]"
              >
                <StudyCanvasSurface
                  key={selectedUnifiedSheet.id}
                  testId="unified-sheet-canvas"
                  zoom={zoom}
                  paperTintFilter={tintFilter}
                  cancelGestureRef={cancelBlankSheetGestureRef}
                  canvasStyle={{
                    width: blankSheetDims.scaledWidth,
                    height: blankSheetDims.scaledHeight,
                  }}
                  strokes={selectedUnifiedSheet.strokes}
                  textNotes={selectedUnifiedSheet.textNotes}
                  paperStyle={selectedUnifiedSheet.paperStyle}
                  darkMode={darkMode}
                  activeTool={activeToolConfig}
                  emptyHint={`${selectedUnifiedSheet.title} · ${selectedUnifiedSheet.paperStyle} solving sheet for page ${pageNumber}`}
                  onRequestPanTool={() => selectTool('pan')}
                  onFlushLocal={() => flushLocalSheetSaveOnly(selectedUnifiedSheet.id)}
                  onResetTextHistory={() => {
                    lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                  }}
                  onChange={({ strokes, textNotes }) =>
                    handleUpdateUnifiedSheet({
                      ...selectedUnifiedSheet,
                      strokes,
                      textNotes,
                    })
                  }
                />
              </div>
            </div>
          ) : missingPdf ? (
            (() => {
              const missingDecision = decideAutoRestoreOnOpen({
                hasDriveBackup: Boolean(book.driveFileId),
                hasDriveToken: Boolean(driveAccessToken),
                isOnline: isOnline && canAttemptCloudSync(),
              });
              const heading =
                missingDecision === 'offline-unavailable'
                  ? 'PDF not stored on this device'
                  : driveRestorePct !== null
                  ? 'Downloading from Google Drive…'
                  : missingDecision === 'connect-drive'
                  ? 'Ready in Google Drive'
                  : book.driveFileId
                  ? 'Restore PDF from Google Drive'
                  : 'Reconnect PDF file';
              const description =
                missingDecision === 'offline-unavailable'
                  ? `You're offline and "${book.fileName || book.title}" isn't currently saved on this device. All of your notes, highlights, and solving sheets are safe — reconnect to the internet to pull it back from Drive, or select the PDF file locally.`
                  : book.driveFileId
                  ? `All of your notes and highlights are safely saved. "${book.fileName || book.title}" will download from Google Drive for offline reading.`
                  : `Your notes and highlights are safely stored in your account. Restore "${book.fileName || book.title}" from Google Drive, or choose the original PDF file on this device.`;

              return (
                <div className="flex min-h-full w-full items-center justify-center">
                  <div className="flex max-w-md flex-col items-center rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-8 text-center shadow-lg dark:border-[#2E2A24] dark:bg-[#191714]">
                    <CloudDownload className="h-9 w-9 text-[#1F3F36] dark:text-[#C9A96E]" />
                    <h2 className="mt-3 font-serif text-lg font-medium text-[#262320] dark:text-[#F2EFE7]">
                      {heading}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#6B645A] dark:text-[#AEA69A]">
                      {description}
                    </p>
                    {driveLinkedEmail && (
                      <p
                        data-testid="reader-drive-account-hint"
                        className="mt-2 rounded-lg border border-[#E2DCD0] bg-[#F5F2EB] px-2.5 py-1.5 text-[11px] text-[#4A443C] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C4BCB0]"
                      >
                        {driveAccessToken
                          ? `Google Drive connected as ${driveLinkedEmail}.`
                          : drivePreviouslyLinked
                          ? `Previously linked to Google Drive (${driveLinkedEmail}). Reconnect to restore this PDF.`
                          : `Linked Drive account: ${driveLinkedEmail}.`}
                      </p>
                    )}

                    <div className="mt-4 flex w-full flex-col gap-2">
                      {missingDecision !== 'offline-unavailable' && (
                        <button
                          type="button"
                          disabled={reconnecting}
                          data-testid="reader-restore-drive-btn"
                          onClick={() => void handleRestoreFromDrive(false)}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F3F36] px-4 py-2.5 text-xs font-medium text-[#FAF8F4] transition-opacity hover:opacity-95 disabled:opacity-60 dark:bg-[#C9A96E] dark:text-[#131210]"
                        >
                          <CloudDownload className="h-4 w-4" />
                          {driveRestorePct !== null
                            ? `Downloading from Drive… ${driveRestorePct}%`
                            : driveAccessToken
                            ? 'Download from Google Drive'
                            : 'Reconnect Drive & Download PDF'}
                        </button>
                      )}

                      {driveRestorePct !== null && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE7DD] dark:bg-[#24201B]">
                          <div
                            className="h-full rounded-full bg-[#1F3F36] transition-all dark:bg-[#C9A96E]"
                            style={{ width: `${Math.max(4, driveRestorePct)}%` }}
                          />
                        </div>
                      )}

                      <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#262320] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F2EFE7]">
                        <FileUp className="h-4 w-4" />
                        {reconnecting && driveRestorePct === null ? 'Loading PDF…' : 'Choose PDF from device'}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleReconnectPdf(file);
                          }}
                        />
                      </label>
                    </div>

                    {driveRestoreError && (
                      <p className="mt-3 rounded-lg border border-[#6E2B2A]/25 bg-[#6E2B2A]/5 px-3 py-2 text-[11px] text-[#6E2B2A] dark:border-[#E5A3A1]/25 dark:text-[#F0C2C1]">
                        {driveRestoreError}
                      </p>
                    )}
                  </div>
                </div>
              );
            })()
          ) : pdfError ? (
            <div className="flex min-h-full w-full items-center justify-center">
              <div className="max-w-md rounded-2xl border border-[#6E2B2A]/30 bg-[#FCFBF8] p-6 text-center dark:bg-[#191714]">
                <p className="font-serif text-base font-medium text-[#6E2B2A]">Unable to open PDF</p>
                <p className="mt-1.5 text-xs text-[#6B645A] dark:text-[#AEA69A]">{pdfError}</p>
              </div>
            </div>
          ) : pdfLoading ? (
            <div className="flex min-h-full w-full items-center justify-center">
              <div className="flex flex-col items-center gap-2 text-xs text-[#6B645A] dark:text-[#AEA69A]">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#C9A96E] border-t-transparent" />
                <span>Opening folio…</span>
              </div>
            </div>
          ) : (
            <div
              ref={zoomLayerRef}
              style={
                viewMode === 'continuous' && continuousLayout
                  ? {
                      position: 'relative',
                      width: continuousLayerWidth,
                      height: continuousLayout.totalHeight + 32,
                    }
                  : undefined
              }
              className={
                viewMode === 'continuous' && continuousLayout
                  ? 'mx-auto shrink-0'
                  : 'mx-auto flex w-fit flex-col items-center gap-6 pb-8'
              }
            >
              {/* Virtualized Whole-Book Continuous Neighbor Pages (1..pageCount) */}
              {viewMode === 'continuous' &&
                pdfDoc &&
                continuousLayout &&
                visibleContinuousRange.pages
                  .filter((p) => p !== pageNumber)
                  .map((p) => {
                    const topOffset = continuousLayout.offsets[p - 1] ?? 0;
                    const pageW = continuousLayout.widths[p - 1] ?? Math.round(baseDims.width * zoom);
                    const pageH = continuousLayout.heights[p - 1] ?? Math.round(baseDims.height * zoom);
                    return (
                      <div
                        key={`cont-virt-${p}`}
                        data-continuous-page={p}
                        style={{
                          position: 'absolute',
                          top: topOffset,
                          left: '50%',
                          transform: 'translateX(-50%)',
                        }}
                      >
                        <PdfPageSurface
                          pdfDoc={pdfDoc}
                          bookId={book.id}
                          pageNumber={p}
                          zoom={zoom}
                          rotation={getPageRotation(p)}
                          tint={tint}
                          fallbackWidth={pageW}
                          fallbackHeight={pageH}
                          onSelect={(num) => jumpToPage(num, { preserveScroll: true })}
                          annotationTick={annotationTick}
                          eager
                          showPageBadge
                          onMeasurePageSize={handleMeasurePageSize}
                        />
                      </div>
                    );
                  })}

              {/* Active Row: Optional Left Margin + PDF Page (+ Spread Mate) + Optional Right Margin */}
              <div
                style={
                  viewMode === 'continuous' && continuousLayout
                    ? {
                        position: 'absolute',
                        top: continuousLayout.offsets[pageNumber - 1] ?? 0,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        opacity: continuousActivePageMounted ? 1 : 0,
                        pointerEvents: continuousActivePageMounted ? 'auto' : 'none',
                      }
                    : undefined
                }
                className="flex items-start justify-center gap-4"
              >
                {leftMargin.enabled && (
                  <MarginSheetPanel
                    side="left"
                    data={leftMargin}
                    heightPx={canvasDims.height}
                    darkMode={darkMode}
                    activeTool={activeToolConfig}
                    onRequestPanTool={() => selectTool('pan')}
                    onFlushLocal={flushLocalPageSaveOnly}
                    onResetTextHistory={() => {
                      lastMarginTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                    }}
                    onChange={(next) => {
                      const now = Date.now();
                      const prevDoc = pageDocRef.current;
                      const prevMargin = prevDoc.margins?.left || createEmptyMargin();
                      const metaSame = sameRecordOutsideKeys(
                        prevMargin as unknown as Record<string, unknown>,
                        next as unknown as Record<string, unknown>,
                        ['strokes', 'textNotes']
                      );
                      let pushHist = true;
                      if (metaSame) {
                        const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
                          sheetId: 'margin:left',
                          prevStrokes: prevMargin.strokes,
                          nextStrokes: next.strokes,
                          prevNotes: prevMargin.textNotes,
                          nextNotes: next.textNotes,
                          last: lastMarginTextHistoryRef.current,
                          now,
                        });
                        lastMarginTextHistoryRef.current = nextLast;
                        pushHist = !coalesce;
                      } else {
                        lastMarginTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                      }
                      commitPageDoc(
                        (prev) => ({
                          ...prev,
                          margins: { ...prev.margins, left: next },
                        }),
                        pushHist,
                        { preserveTextHistory: 'margin' }
                      );
                    }}
                    onClose={() =>
                      commitPageDoc((prev) => ({
                        ...prev,
                        margins: {
                          ...prev.margins,
                          left: { ...(prev.margins?.left || createEmptyMargin()), enabled: false },
                        },
                      }))
                    }
                  />
                )}

                {viewMode === 'spread' &&
                  pdfDoc &&
                  spreadPages[0] < pageNumber && (
                    <PdfPageSurface
                      pdfDoc={pdfDoc}
                      bookId={book.id}
                      pageNumber={spreadPages[0]}
                      zoom={zoom}
                      rotation={getPageRotation(spreadPages[0])}
                      tint={tint}
                      fallbackWidth={canvasDims.width}
                      fallbackHeight={canvasDims.height}
                      onSelect={jumpToPage}
                      annotationTick={annotationTick}
                    />
                  )}

                {/* Active Interactive PDF Page Stage */}
                <div
                  ref={stageContainerRef}
                  data-testid="active-pdf-stage"
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={handleStagePointerUp}
                  onPointerCancel={handleStagePointerCancel}
                  style={{
                    width: canvasDims.width,
                    height: canvasDims.height,
                    touchAction: tool === 'pan' ? 'pan-x pan-y' : 'none',
                  }}
                  className={`relative shrink-0 overflow-hidden rounded-lg border border-[#CFC7B9] bg-white shadow-[0_14px_40px_rgba(38,35,32,0.14)] select-none dark:border-[#2E2A24] ${
                    calloutMode || stickyPinMode
                      ? 'cursor-crosshair'
                      : tool === 'pan'
                      ? 'cursor-grab active:cursor-grabbing'
                      : tool === 'text'
                      ? 'cursor-text'
                      : 'cursor-crosshair'
                  }`}
                >
                  <canvas
                    ref={canvasRef}
                    style={{ filter: tintFilter === 'none' ? undefined : tintFilter }}
                    className="pointer-events-none block h-full w-full"
                  />

                  <StrokeLayer
                    strokes={pageDoc.strokes}
                    activeStroke={activeStroke}
                    selectedStrokeId={selectedHighlight?.strokeId || null}
                    ghostStrokeIds={ghostStrokeIds}
                    eraserRegionRect={eraserRegionRect}
                    laserTrails={laserTrails}
                    width={canvasDims.width}
                    height={canvasDims.height}
                    rotation={currentPageRotation}
                  />

                  {/* Callout Connector Pins */}
                  {(pageDoc.callouts || []).map((c) => {
                    const display = rotatePointNorm({ x: c.x, y: c.y }, currentPageRotation);
                    const confirming = confirmDeleteCalloutId === c.id;
                    return (
                      <div
                        key={c.id}
                        data-callout-pin="true"
                        style={{
                          left: `${display.x * 100}%`,
                          top: `${display.y * 100}%`,
                        }}
                        className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
                      >
                        {confirming ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 rounded-full border border-[#6E2B2A]/40 bg-[#FAF1F1] px-2 py-0.5 text-[10px] shadow-md dark:border-[#E5A3A1]/40 dark:bg-[#241615]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                commitPageDoc((prev) => ({
                                  ...prev,
                                  callouts: (prev.callouts || []).filter((item) => item.id !== c.id),
                                }));
                                setConfirmDeleteCalloutId(null);
                              }}
                              className="font-semibold text-[#6E2B2A] dark:text-[#F0C2C1]"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCalloutId(null)}
                              className="text-[#615A52] dark:text-[#AEA69A]"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            style={{ backgroundColor: c.color || '#8C6D3F' }}
                            title={`Callout ${c.label} (${c.side} margin) — tap to manage`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteCalloutId(c.id);
                            }}
                            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-2 border-white font-mono text-[10px] font-bold text-white shadow-md hover:scale-110"
                          >
                            {c.label}
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {/* Rich Text Note Cards */}
                  {pageDoc.textNotes.map((note) => {
                    const display = rotatePointNorm(
                      { x: note.x, y: note.y },
                      currentPageRotation
                    );
                    return (
                      <RichTextNoteCard
                        key={note.id}
                        note={note}
                        displayX={display.x}
                        displayY={display.y}
                        stageWidth={canvasDims.width}
                        stageHeight={canvasDims.height}
                        isSelected={selectedNoteId === note.id}
                        autoFocus={newlyCreatedNoteId === note.id}
                        isGhost={Boolean(ghostTextNoteIds?.has(note.id))}
                        eraserDeletesOnDown={
                          tool === 'eraser' && eraserMode === 'stroke' && eraserFilter.text
                        }
                        onSelect={() => {
                          setShowNextNoteHint(false);
                          if (newlyCreatedNoteId && newlyCreatedNoteId !== note.id) {
                            setNewlyCreatedNoteId(null);
                          }
                          setSelectedNoteId(note.id);
                        }}
                        onDone={() => finishEditingPdfNote({ exitToPan: true })}
                        onBlur={() => {
                          lastPageTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                          flushLocalPageSaveOnly();
                        }}
                        onUpdate={(patch) => {
                          const mappedPatch = { ...patch };
                          if (patch.x !== undefined || patch.y !== undefined) {
                            const nextCanonical = unrotatePointNorm(
                              {
                                x: patch.x ?? display.x,
                                y: patch.y ?? display.y,
                              },
                              currentPageRotation
                            );
                            mappedPatch.x = Math.max(0, Math.min(0.95, nextCanonical.x));
                            mappedPatch.y = Math.max(0, Math.min(0.95, nextCanonical.y));
                          }
                          const now = Date.now();
                          const prevDoc = pageDocRef.current;
                          const nextNotes = prevDoc.textNotes.map((n) =>
                            n.id === note.id ? { ...n, ...mappedPatch, updatedAt: now } : n
                          );
                          const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
                            sheetId: `page:${pageNumberRef.current}`,
                            prevStrokes: prevDoc.strokes,
                            nextStrokes: prevDoc.strokes,
                            prevNotes: prevDoc.textNotes,
                            nextNotes,
                            last: lastPageTextHistoryRef.current,
                            now,
                          });
                          lastPageTextHistoryRef.current = nextLast;
                          commitPageDoc(
                            (prev) => ({
                              ...prev,
                              textNotes: prev.textNotes.map((n) =>
                                n.id === note.id ? { ...n, ...mappedPatch, updatedAt: now } : n
                              ),
                            }),
                            !coalesce,
                            { preserveTextHistory: 'page' }
                          );
                        }}
                        onDelete={() => {
                          commitPageDoc((prev) => ({
                            ...prev,
                            textNotes: prev.textNotes.filter((n) => n.id !== note.id),
                          }));
                          if (selectedNoteId === note.id) setSelectedNoteId(null);
                          if (newlyCreatedNoteId === note.id) setNewlyCreatedNoteId(null);
                        }}
                        onDuplicate={() => {
                          const copy = duplicateTextNote(
                            note,
                            getNextNoteZIndex(pageDocRef.current.textNotes)
                          );
                          commitPageDoc((prev) => ({
                            ...prev,
                            textNotes: [...prev.textNotes, copy],
                          }));
                          setShowNextNoteHint(false);
                          setNewlyCreatedNoteId(copy.id);
                          setSelectedNoteId(copy.id);
                        }}
                        onBringFront={() =>
                          commitPageDoc((prev) => ({
                            ...prev,
                            textNotes: prev.textNotes.map((n) =>
                              n.id === note.id
                                ? { ...n, zIndex: getNextNoteZIndex(prev.textNotes) }
                                : n
                            ),
                          }))
                        }
                        onSendBack={() =>
                          commitPageDoc((prev) => ({
                            ...prev,
                            textNotes: prev.textNotes.map((n) =>
                              n.id === note.id ? { ...n, zIndex: 1 } : n
                            ),
                          }))
                        }
                      />
                    );
                  })}

                  {/* Sticky Pin Sheets */}
                  {(pageDoc.stickySheets || []).map((sheet, idx) => {
                    const disp = rotatePointNorm({ x: sheet.x, y: sheet.y }, currentPageRotation);
                    return (
                      <StickyPinSheet
                        key={sheet.id}
                        sheet={{ ...sheet, x: disp.x, y: disp.y }}
                        indexNumber={idx + 1}
                        stageWidth={canvasDims.width}
                        stageHeight={canvasDims.height}
                        darkMode={darkMode}
                        activeTool={activeToolConfig}
                        onRequestPanTool={() => selectTool('pan')}
                        onFlushLocal={flushLocalPageSaveOnly}
                        onResetTextHistory={() => {
                          lastStickyTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                        }}
                        onChange={(next) => {
                          const canon = unrotatePointNorm(
                            { x: next.x, y: next.y },
                            currentPageRotation
                          );
                          const now = Date.now();
                          const prevDoc = pageDocRef.current;
                          const prevSheet = (prevDoc.stickySheets || []).find(
                            (s) => s.id === sheet.id
                          );
                          const nextCanonical: StickySheetAnnotation = {
                            ...next,
                            x: canon.x,
                            y: canon.y,
                            updatedAt: now,
                          };
                          let pushHist = true;
                          if (prevSheet) {
                            const metaSame = sameRecordOutsideKeys(
                              prevSheet as unknown as Record<string, unknown>,
                              nextCanonical as unknown as Record<string, unknown>,
                              ['strokes', 'textNotes', 'updatedAt']
                            );
                            if (metaSame) {
                              const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
                                sheetId: `sticky:${sheet.id}`,
                                prevStrokes: prevSheet.strokes,
                                nextStrokes: nextCanonical.strokes,
                                prevNotes: prevSheet.textNotes,
                                nextNotes: nextCanonical.textNotes,
                                last: lastStickyTextHistoryRef.current,
                                now,
                              });
                              lastStickyTextHistoryRef.current = nextLast;
                              pushHist = !coalesce;
                            } else {
                              lastStickyTextHistoryRef.current = {
                                sheetId: '',
                                noteId: null,
                                at: 0,
                              };
                            }
                          }
                          commitPageDoc(
                            (prev) => ({
                              ...prev,
                              stickySheets: (prev.stickySheets || []).map((s) =>
                                s.id === sheet.id ? nextCanonical : s
                              ),
                            }),
                            pushHist,
                            { preserveTextHistory: 'sticky' }
                          );
                        }}
                        onDelete={() =>
                          commitPageDoc((prev) => ({
                            ...prev,
                            stickySheets: (prev.stickySheets || []).filter((s) => s.id !== sheet.id),
                          }))
                        }
                      />
                    );
                  })}

                  {tool === 'text' && !selectedNoteId && showNextNoteHint && (
                    <div
                      data-testid="next-note-hint"
                      role="status"
                      aria-live="polite"
                      className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#1F3F36]/20 bg-[#FAF8F4]/95 px-3 py-1 text-[11px] font-medium text-[#1F3F36] shadow-sm backdrop-blur dark:border-[#C9A96E]/30 dark:bg-[#191714]/95 dark:text-[#C9A96E]"
                    >
                      Text tool active — click anywhere to add a new note
                    </div>
                  )}
                </div>

                {viewMode === 'spread' &&
                  pdfDoc &&
                  spreadPages[spreadPages.length - 1] > pageNumber && (
                    <PdfPageSurface
                      pdfDoc={pdfDoc}
                      bookId={book.id}
                      pageNumber={spreadPages[spreadPages.length - 1]}
                      zoom={zoom}
                      rotation={getPageRotation(spreadPages[spreadPages.length - 1])}
                      tint={tint}
                      fallbackWidth={canvasDims.width}
                      fallbackHeight={canvasDims.height}
                      onSelect={jumpToPage}
                      annotationTick={annotationTick}
                    />
                  )}

                {rightMargin.enabled && (
                  <MarginSheetPanel
                    side="right"
                    data={rightMargin}
                    heightPx={canvasDims.height}
                    darkMode={darkMode}
                    activeTool={activeToolConfig}
                    onRequestPanTool={() => selectTool('pan')}
                    onFlushLocal={flushLocalPageSaveOnly}
                    onResetTextHistory={() => {
                      lastMarginTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                    }}
                    onChange={(next) => {
                      const now = Date.now();
                      const prevDoc = pageDocRef.current;
                      const prevMargin = prevDoc.margins?.right || createEmptyMargin();
                      const metaSame = sameRecordOutsideKeys(
                        prevMargin as unknown as Record<string, unknown>,
                        next as unknown as Record<string, unknown>,
                        ['strokes', 'textNotes']
                      );
                      let pushHist = true;
                      if (metaSame) {
                        const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
                          sheetId: 'margin:right',
                          prevStrokes: prevMargin.strokes,
                          nextStrokes: next.strokes,
                          prevNotes: prevMargin.textNotes,
                          nextNotes: next.textNotes,
                          last: lastMarginTextHistoryRef.current,
                          now,
                        });
                        lastMarginTextHistoryRef.current = nextLast;
                        pushHist = !coalesce;
                      } else {
                        lastMarginTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                      }
                      commitPageDoc(
                        (prev) => ({
                          ...prev,
                          margins: { ...prev.margins, right: next },
                        }),
                        pushHist,
                        { preserveTextHistory: 'margin' }
                      );
                    }}
                    onClose={() =>
                      commitPageDoc((prev) => ({
                        ...prev,
                        margins: {
                          ...prev.margins,
                          right: { ...(prev.margins?.right || createEmptyMargin()), enabled: false },
                        },
                      }))
                    }
                  />
                )}
              </div>
            </div>
          )}
        </main>

        {/* Split Scratchpad Drawer (Unified Solving Sheets — orientation-aware, pinned-capable, canonical geometry) */}
        <SplitScratchpadDrawer
          open={splitOpen}
          pageNumber={pageNumber}
          sheetPageNumber={pinnedSheetRecord?.pageNumber}
          isPinned={splitPinned && Boolean(pinnedSheetRecord)}
          onTogglePin={handleToggleSplitPin}
          direction={effectiveSplitDirection}
          layoutMode={splitLayoutMode}
          onChangeLayoutMode={handleChangeSplitLayoutMode}
          ratio={splitRatio}
          onChangeRatio={handleChangeSplitRatio}
          containerWidth={splitAreaSize.width}
          containerHeight={splitAreaSize.height}
          pdfBaseWidth={baseDims.width}
          data={scratchpadData}
          darkMode={darkMode}
          activeTool={activeToolConfig}
          unifiedSheets={splitSheetsForDrawer}
          activeUnifiedSheetId={activeSplitSheetId}
          canUndoSheet={Boolean(
            activeSplitSheetId && (sheetHistoryCounts[activeSplitSheetId]?.undo || 0) > 0
          )}
          canRedoSheet={Boolean(
            activeSplitSheetId && (sheetHistoryCounts[activeSplitSheetId]?.redo || 0) > 0
          )}
          onUndoSheet={handleUndoSheet}
          onRedoSheet={handleRedoSheet}
          onSelectUnifiedSheet={(id) => {
            clearPlacementModes();
            lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
            lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
            lastInteractedPaneRef.current = 'split';
            if (splitPinnedRef.current && pinnedSheetRef.current?.id !== id) {
              setSplitPinned(false);
              setPinnedSheetRecord(null);
              pinnedSheetRef.current = null;
            }
            setSplitSheetId(id);
            setLastEditedSurface({ kind: 'sheet', sheetId: id });
          }}
          onCreateUnifiedSheet={(paperStyle, heightScale, initialPatch) =>
            handleCreateUnifiedSheet(paperStyle, heightScale, 'split', initialPatch)
          }
          onUpdateUnifiedSheet={handleUpdateUnifiedSheet}
          onDuplicateUnifiedSheet={(source) => handleDuplicateUnifiedSheet(source, 'split')}
          onReorderUnifiedSheet={handleReorderUnifiedSheet}
          onArchiveUnifiedSheet={handleArchiveUnifiedSheet}
          onInteract={() => {
            lastInteractedPaneRef.current = 'split';
          }}
          onRequestPanTool={() => selectTool('pan')}
          onFlushLocal={() => {
            if (activeSplitSheetId) flushLocalSheetSaveOnly(activeSplitSheetId);
            else flushLocalPageSaveOnly();
          }}
          onResetTextHistory={() => {
            lastSheetTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
            lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
          }}
          onChange={(next) => {
            const now = Date.now();
            const prevPad = pageDocRef.current.scratchpad;
            let pushHist = true;
            if (
              prevPad &&
              prevPad.sheets &&
              next.sheets &&
              sameRecordOutsideKeys(
                prevPad as unknown as Record<string, unknown>,
                next as unknown as Record<string, unknown>,
                ['sheets']
              ) &&
              prevPad.sheets.length === next.sheets.length
            ) {
              const prevSheets = prevPad.sheets;
              const nextSheets = next.sheets;
              let changedIdx = -1;
              let multi = false;
              for (let i = 0; i < prevSheets.length; i++) {
                if (prevSheets[i] !== nextSheets[i]) {
                  if (changedIdx !== -1) {
                    multi = true;
                    break;
                  }
                  changedIdx = i;
                }
              }
              if (!multi && changedIdx >= 0) {
                const prevSheet = prevSheets[changedIdx];
                const nextSheet = nextSheets[changedIdx];
                if (
                  prevSheet.id === nextSheet.id &&
                  sameRecordOutsideKeys(
                    prevSheet as unknown as Record<string, unknown>,
                    nextSheet as unknown as Record<string, unknown>,
                    ['strokes', 'textNotes']
                  )
                ) {
                  const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
                    sheetId: `scratchpad:${nextSheet.id}`,
                    prevStrokes: prevSheet.strokes,
                    nextStrokes: nextSheet.strokes,
                    prevNotes: prevSheet.textNotes,
                    nextNotes: nextSheet.textNotes,
                    last: lastScratchpadTextHistoryRef.current,
                    now,
                  });
                  lastScratchpadTextHistoryRef.current = nextLast;
                  pushHist = !coalesce;
                } else {
                  lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
                }
              } else {
                lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
              }
            } else {
              lastScratchpadTextHistoryRef.current = { sheetId: '', noteId: null, at: 0 };
            }
            commitPageDoc((prev) => ({ ...prev, scratchpad: next }), pushHist, {
              preserveTextHistory: 'scratchpad',
            });
          }}
          onClose={() => {
            setSplitOpen(false);
            lastInteractedPaneRef.current = 'pdf';
          }}
        />
        </div>

        {/* Navigation Drawer */}
        <ReaderNavigationDrawer
          open={drawerOpen}
          drawerTab={drawerTab}
          onSelectTab={setDrawerTab}
          onClose={() => {
            setDrawerOpen(false);
            requestAnimationFrame(() => drawerToggleRef.current?.focus());
          }}
          pageNumber={pageNumber}
          pageCount={pageCount}
          pageNote={pageDoc.pageNote}
          saveLabel={saveLabel}
          onChangePageNote={(next) => {
            const now = Date.now();
            const histKey = 'pageNote';
            const pushHist =
              lastCoalescedHistoryRef.current.key !== histKey ||
              now - lastCoalescedHistoryRef.current.at > 900;
            if (pushHist) {
              lastCoalescedHistoryRef.current = { key: histKey, at: now };
            }
            commitPageDoc((prev) => ({ ...prev, pageNote: next }), pushHist);
          }}
          bookmarks={book.bookmarks}
          annotatedPages={annotatedPages}
          highlights={bookHighlights}
          outline={outline}
          outlineLoading={outlineLoading}
          pdfDoc={pdfDoc}
          rotation={globalRotation}
          pageRotations={pageRotations}
          onRotatePage={handleRotatePage}
          tint={tint}
          onJumpToPage={jumpToPage}
        />
      </div>

      {/* Portal: Rotate Whole PDF / Single Page Popover */}
      {rotationMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={rotationMenuRef}
            id={rotationDialogId}
            role="dialog"
            aria-label="Rotate PDF and pages"
            data-testid="reader-rotate-popover"
            style={{ top: rotationMenuPos.top, left: rotationMenuPos.left }}
            className="fixed z-50 w-[292px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3.5 shadow-[0_20px_50px_rgba(38,35,32,0.22)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[10.5px] font-semibold tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Rotate PDF & Pages
              </p>
              <button
                ref={rotationCloseBtnRef}
                type="button"
                aria-label="Close rotate menu"
                onClick={() => {
                  setRotationMenuOpen(false);
                  requestAnimationFrame(() => rotationBtnRef.current?.focus());
                }}
                className="rounded p-0.5 text-[#736C62] hover:bg-[#EFEBE2] dark:text-[#A39B8F] dark:hover:bg-[#2A2620]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Current Page */}
            <div className="mb-3 rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-2.5 dark:border-[#2C2822] dark:bg-[#131210]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                  This page (p. {pageNumber})
                </span>
                <span className="font-mono text-[10.5px] text-[#8E7043] tabular-nums dark:text-[#C9A96E]">
                  {currentPageRotation}°
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="rotate-page-left"
                  onClick={() => handleRotatePage(pageNumber, -90)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DDD6C9] bg-[#FAF8F4] px-2 py-1.5 text-[11px] font-medium text-[#35312C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#DED7CC] dark:hover:border-[#C9A96E]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Left
                </button>
                <button
                  type="button"
                  data-testid="rotate-page-right"
                  onClick={() => handleRotatePage(pageNumber, 90)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DDD6C9] bg-[#FAF8F4] px-2 py-1.5 text-[11px] font-medium text-[#35312C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#DED7CC] dark:hover:border-[#C9A96E]"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Right
                </button>
                <button
                  type="button"
                  data-testid="rotate-page-180"
                  onClick={() => handleRotatePage(pageNumber, 180)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DDD6C9] bg-[#FAF8F4] px-2 py-1.5 text-[11px] font-medium text-[#35312C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#DED7CC] dark:hover:border-[#C9A96E]"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  180°
                </button>
              </div>
              {pageRotations[pageNumber] !== undefined &&
                pageRotations[pageNumber] !== globalRotation && (
                  <button
                    type="button"
                    onClick={() => handleResetPageRotation(pageNumber)}
                    className="mt-1.5 w-full rounded-md py-0.5 text-[10.5px] font-medium text-[#8E7043] hover:bg-[#FAF3DE] dark:text-[#C9A96E] dark:hover:bg-[#282214]"
                  >
                    Match whole PDF ({globalRotation}°)
                  </button>
                )}
            </div>

            {/* Whole PDF */}
            <div className="mb-3 rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-2.5 dark:border-[#2C2822] dark:bg-[#131210]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                  Whole PDF ({pageCount} pages)
                </span>
                <span className="font-mono text-[10.5px] text-[#8E7043] tabular-nums dark:text-[#C9A96E]">
                  {globalRotation}°
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="rotate-all-left"
                  onClick={() => handleRotateAllPages(-90)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1F3F36] px-2 py-1.5 text-[11px] font-medium text-[#FAF8F4] hover:opacity-92 dark:bg-[#C9A96E] dark:text-[#131210]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Left
                </button>
                <button
                  type="button"
                  data-testid="rotate-all-right"
                  onClick={() => handleRotateAllPages(90)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1F3F36] px-2 py-1.5 text-[11px] font-medium text-[#FAF8F4] hover:opacity-92 dark:bg-[#C9A96E] dark:text-[#131210]"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Right
                </button>
                <button
                  type="button"
                  data-testid="rotate-all-180"
                  onClick={() => handleRotateAllPages(180)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1F3F36] px-2 py-1.5 text-[11px] font-medium text-[#FAF8F4] hover:opacity-92 dark:bg-[#C9A96E] dark:text-[#131210]"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  180°
                </button>
              </div>
            </div>

            {/* Specific Page Picker */}
            <div className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-2.5 dark:border-[#2C2822] dark:bg-[#131210]">
              <p className="mb-1.5 text-[11px] font-medium text-[#262320] dark:text-[#F2EFE7]">
                Rotate a specific page
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Target page number to rotate"
                  value={specificRotatePage}
                  onChange={(e) => setSpecificRotatePage(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder={`1–${pageCount}`}
                  className="w-16 rounded-lg border border-[#DDD6C9] bg-[#FAF8F4] px-2 py-1 text-center font-mono text-xs tabular-nums focus:border-[#1F3F36] focus:outline-none dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const p = clampPageNumber(Number(specificRotatePage) || pageNumber, pageCount);
                    handleRotatePage(p, -90);
                  }}
                  title="Rotate chosen page left"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#DDD6C9] px-2 py-1 text-[11px] font-medium hover:border-[#1F3F36] dark:border-[#2E2A24] dark:text-[#DED7CC]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Left
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = clampPageNumber(Number(specificRotatePage) || pageNumber, pageCount);
                    handleRotatePage(p, 90);
                  }}
                  title="Rotate chosen page right"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#DDD6C9] px-2 py-1 text-[11px] font-medium hover:border-[#1F3F36] dark:border-[#2E2A24] dark:text-[#DED7CC]"
                >
                  <RotateCw className="h-3 w-3" />
                  Right
                </button>
              </div>
              {customRotatedPages.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-[#ECE7DD] pt-2 dark:border-[#26231E]">
                  {customRotatedPages.slice(0, 12).map((entry) => (
                    <button
                      key={entry.page}
                      type="button"
                      onClick={() => jumpToPage(entry.page)}
                      className="rounded-md border border-[#D8C597] bg-[#FAF3DE] px-1.5 py-0.5 font-mono text-[9.5px] text-[#6C5123] hover:bg-[#F3E7C4] dark:border-[#4D3F22] dark:bg-[#282214] dark:text-[#DFC487]"
                    >
                      p.{entry.page}: {entry.rotation}°
                    </button>
                  ))}
                </div>
              )}
            </div>

            {(globalRotation !== 0 || customRotatedPages.length > 0) && (
              <button
                type="button"
                data-testid="rotate-reset-all"
                onClick={handleResetAllRotations}
                className="mt-2.5 w-full rounded-xl border border-[#DDD6C9] py-1.5 text-[11px] font-medium text-[#6E2B2A] hover:bg-[#6E2B2A]/8 dark:border-[#2E2A24] dark:text-[#E59D9C]"
              >
                Reset all pages to 0°
              </button>
            )}
          </div>,
          document.body
        )}

      {/* Selected Highlight Edit Popover */}
      {selectedHighlight && selectedHighlightStroke && (
        <HighlightEditPopover
          stroke={selectedHighlightStroke}
          anchorRect={selectedHighlight.rect}
          onUpdate={(patch) => {
            const isCommentOnly =
              Object.keys(patch).length > 0 &&
              Object.keys(patch).every((k) => k === 'comment');
            const now = Date.now();
            const histKey = `hl:${selectedHighlightStroke.id}`;
            const pushHist =
              !isCommentOnly ||
              lastCoalescedHistoryRef.current.key !== histKey ||
              now - lastCoalescedHistoryRef.current.at > 900;
            if (isCommentOnly && pushHist) {
              lastCoalescedHistoryRef.current = { key: histKey, at: now };
            }
            commitPageDoc(
              (prev) => ({
                ...prev,
                strokes: prev.strokes.map((s) =>
                  s.id === selectedHighlightStroke.id ? { ...s, ...patch } : s
                ),
              }),
              pushHist
            );
          }}
          onDelete={() => {
            commitPageDoc((prev) => ({
              ...prev,
              strokes: prev.strokes.filter((s) => s.id !== selectedHighlightStroke.id),
            }));
            setSelectedHighlight(null);
          }}
          onClose={() => setSelectedHighlight(null)}
        />
      )}

      {/* Export Studio Modal */}
      {exportOpen && (
        <ExportPdfModal
          book={book}
          onBeforeExport={async () => {
            await flushPendingPageSave();
            await flushPendingSheetSaves();
          }}
          onOpenVault={() => {
            setExportOpen(false);
            setVaultOpen(true);
          }}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* Saved Exports Vault Modal */}
      {vaultOpen && (
        <SavedExportsModal
          bookId={book.id}
          bookTitle={book.title}
          onClose={() => setVaultOpen(false)}
        />
      )}
    </div>
  );
}