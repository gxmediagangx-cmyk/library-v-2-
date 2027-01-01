'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  GripHorizontal,
  GripVertical,
  Maximize2,
  Minimize2,
  Minus,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Rows2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { PaperStyle, ScratchpadData, ScratchpadSheet, SolvingSheetRecord } from '@/lib/types';
import {
  clampSplitRatio,
  clampZoom,
  computeBlankSheetDimensions,
  computeContentZoomAnchorScroll,
  computePinchPreviewTransform,
  computePinchTargetZoom,
  computeSplitDragRatio,
  computeSplitFitZoom,
  computeTouchDistance,
  computeTouchMidpoint,
  computeWheelZoomDelta,
  DEFAULT_SPLIT_RATIO,
  EXPANDED_SPLIT_RATIO,
  getSplitMinBounds,
  stepZoom as stepReaderZoom,
  type SplitLayoutDirection,
  type SplitLayoutMode,
} from '@/lib/readerView';
import {
  analyzeSheetHeightShrink,
  createScratchpadSheet,
  normalizeScratchpadSheets,
  PAPER_STYLE_OPTIONS,
  rescaleScratchpadSheetHeight,
} from '@/lib/studySpaceEngine';
import {
  normalizeSheetHeightPreset,
  rescaleUnifiedSheetHeight,
  SHEET_HEIGHT_PRESETS,
} from '@/lib/unifiedSheets';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';

interface SplitScratchpadDrawerProps {
  open: boolean;
  pageNumber: number;
  sheetPageNumber?: number;
  isPinned?: boolean;
  onTogglePin?: () => void;
  direction?: SplitLayoutDirection;
  layoutMode?: SplitLayoutMode;
  onChangeLayoutMode?: (mode: SplitLayoutMode) => void;
  ratio?: number;
  onChangeRatio?: (nextRatio: number) => void;
  containerWidth?: number;
  containerHeight?: number;
  pdfBaseWidth?: number;
  data: ScratchpadData;
  darkMode?: boolean;
  activeTool: ActiveToolConfig;
  unifiedSheets?: SolvingSheetRecord[];
  activeUnifiedSheetId?: string | null;
  canUndoSheet?: boolean;
  canRedoSheet?: boolean;
  onUndoSheet?: (sheetId: string) => void;
  onRedoSheet?: (sheetId: string) => void;
  onSelectUnifiedSheet?: (id: string) => void;
  onCreateUnifiedSheet?: (
    paperStyle: PaperStyle,
    heightScale: number,
    initialPatch?: Partial<Pick<SolvingSheetRecord, 'title' | 'strokes' | 'textNotes'>>
  ) => void;
  onUpdateUnifiedSheet?: (sheet: SolvingSheetRecord, options?: { recordHistory?: boolean }) => void;
  onDuplicateUnifiedSheet?: (sheet: SolvingSheetRecord) => void;
  onReorderUnifiedSheet?: (sheetId: string, dir: -1 | 1) => void;
  onArchiveUnifiedSheet?: (sheetId: string) => void;
  onInteract?: () => void;
  onRequestPanTool?: () => void;
  onFlushLocal?: () => void;
  onResetTextHistory?: () => void;
  onChange: (next: ScratchpadData) => void;
  onClose: () => void;
}

const DIVIDER_THICKNESS_PX = 12;

export function SplitScratchpadDrawer({
  open,
  pageNumber,
  sheetPageNumber,
  isPinned = false,
  onTogglePin,
  direction = 'horizontal',
  layoutMode = 'auto',
  onChangeLayoutMode,
  ratio = DEFAULT_SPLIT_RATIO,
  onChangeRatio,
  containerWidth = 1280,
  containerHeight = 760,
  pdfBaseWidth = 612,
  data,
  darkMode = false,
  activeTool,
  unifiedSheets,
  activeUnifiedSheetId,
  canUndoSheet = false,
  canRedoSheet = false,
  onUndoSheet,
  onRedoSheet,
  onSelectUnifiedSheet,
  onCreateUnifiedSheet,
  onUpdateUnifiedSheet,
  onDuplicateUnifiedSheet,
  onReorderUnifiedSheet,
  onArchiveUnifiedSheet,
  onInteract,
  onRequestPanTool,
  onFlushLocal,
  onResetTextHistory,
  onChange,
  onClose,
}: SplitScratchpadDrawerProps) {
  const [internalRatio, setInternalRatio] = useState(ratio);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pinchZoomPct, setPinchZoomPct] = useState<number | null>(null);
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [confirmClearSheetId, setConfirmClearSheetId] = useState<string | null>(null);
  const [confirmArchiveSheetId, setConfirmArchiveSheetId] = useState<string | null>(null);
  const [pendingShrink, setPendingShrink] = useState<{
    sheetId: string;
    nextMult: number;
    wouldClampCount: number;
  } | null>(null);

  const asideRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const innerPaperRef = useRef<HTMLDivElement | null>(null);
  const cancelSheetGestureRef = useRef<(() => void) | null>(null);
  const zoomRef = useRef(zoom);
  const hasAutoFitRef = useRef(false);
  const prevDirectionRef = useRef(direction);
  const onChangeRatioRef = useRef(onChangeRatio);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingRatioRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<{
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

  const activeRatioProp = onChangeRatio ? ratio : internalRatio;

  useEffect(() => {
    onChangeRatioRef.current = onChangeRatio;
  }, [onChangeRatio]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const containerSize = direction === 'vertical' ? containerHeight : containerWidth;
  const minBounds = getSplitMinBounds(direction, containerSize);
  const effectiveRatio = clampSplitRatio(
    isExpanded ? EXPANDED_SPLIT_RATIO : activeRatioProp,
    containerSize,
    minBounds.minPrimaryPx,
    minBounds.minSecondaryPx,
    DIVIDER_THICKNESS_PX
  );

  const usableExtent = Math.max(1, containerSize - DIVIDER_THICKNESS_PX);
  const renderedPaneExtent = Math.round(usableExtent * effectiveRatio);
  const paneWidthForFit = direction === 'horizontal' ? renderedPaneExtent : containerWidth;

  const setRatioSafe = useCallback((next: number) => {
    if (onChangeRatioRef.current) {
      onChangeRatioRef.current(next);
    } else {
      setInternalRatio(next);
    }
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = direction === 'vertical' ? 'row-resize' : 'col-resize';
    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [direction, isDragging]);

  useEffect(() => {
    if (open) return;
    dragCleanupRef.current?.();
    hasAutoFitRef.current = false;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setIsDragging(false);
      setIsExpanded(false);
      setConfirmArchiveSheetId(null);
      setConfirmClearSheetId(null);
      setPendingShrink(null);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current;
    if (!pending) return;
    pendingAnchorRef.current = null;
    const vp = viewportRef.current;
    const paper = innerPaperRef.current;
    if (!vp || !paper) return;
    const vpRect = vp.getBoundingClientRect();
    const paperRect = paper.getBoundingClientRect();
    const nextScroll = computeContentZoomAnchorScroll({
      contentOriginX: paperRect.left - vpRect.left + vp.scrollLeft,
      contentOriginY: paperRect.top - vpRect.top + vp.scrollTop,
      unscaledPointX: pending.uX,
      unscaledPointY: pending.uY,
      nextZoom: zoom,
      anchorX: pending.anchorX,
      anchorY: pending.anchorY,
      maxScrollLeft: Math.max(0, vp.scrollWidth - vp.clientWidth),
      maxScrollTop: Math.max(0, vp.scrollHeight - vp.clientHeight),
    });
    vp.scrollLeft = nextScroll.scrollLeft;
    vp.scrollTop = nextScroll.scrollTop;
  }, [zoom, open]);

  const scheduleAnchoredZoom = useCallback(
    (
      nextZoom: number,
      anchorX: number,
      anchorY: number,
      preComputedPoint?: { uX: number; uY: number }
    ) => {
      const clamped = clampZoom(nextZoom);
      const vp = viewportRef.current;
      const paper = innerPaperRef.current;
      const prevZoom = zoomRef.current;
      if (vp && paper && prevZoom > 0) {
        if (preComputedPoint) {
          pendingAnchorRef.current = {
            uX: preComputedPoint.uX,
            uY: preComputedPoint.uY,
            anchorX,
            anchorY,
          };
        } else if (pendingAnchorRef.current) {
          pendingAnchorRef.current = {
            uX: pendingAnchorRef.current.uX,
            uY: pendingAnchorRef.current.uY,
            anchorX,
            anchorY,
          };
        } else {
          const vpRect = vp.getBoundingClientRect();
          const paperRect = paper.getBoundingClientRect();
          pendingAnchorRef.current = {
            uX: (vpRect.left + anchorX - paperRect.left) / prevZoom,
            uY: (vpRect.top + anchorY - paperRect.top) / prevZoom,
            anchorX,
            anchorY,
          };
        }
      }
      zoomRef.current = clamped;
      setZoom(clamped);
    },
    []
  );

  const fitSheetToWidth = useCallback(
    (resetScroll = false) => {
      const vp = viewportRef.current;
      const liveW = vp && vp.clientWidth > 120 ? vp.clientWidth : paneWidthForFit;
      const targetZoom = computeSplitFitZoom(liveW, pdfBaseWidth, 28);
      if (resetScroll && vp) {
        pendingAnchorRef.current = null;
        zoomRef.current = targetZoom;
        setZoom(targetZoom);
        vp.scrollLeft = 0;
        vp.scrollTop = 0;
      } else if (vp) {
        scheduleAnchoredZoom(targetZoom, vp.clientWidth / 2, vp.clientHeight / 2);
      } else {
        zoomRef.current = targetZoom;
        setZoom(targetZoom);
      }
    },
    [paneWidthForFit, pdfBaseWidth, scheduleAnchoredZoom]
  );

  useEffect(() => {
    if (!open) return;
    if (!hasAutoFitRef.current || prevDirectionRef.current !== direction) {
      hasAutoFitRef.current = true;
      prevDirectionRef.current = direction;
      const raf = requestAnimationFrame(() => {
        fitSheetToWidth(true);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [open, direction, fitSheetToWidth]);

  useEffect(() => {
    if (!open) return;
    const aside = asideRef.current;
    const vp = viewportRef.current;
    if (!aside || !vp) return;

    const preventNativeGesture = (e: Event) => {
      e.preventDefault();
    };

    const clearPinchPreview = () => {
      const paper = innerPaperRef.current;
      if (paper) {
        paper.style.transform = '';
        paper.style.transformOrigin = '';
        paper.style.willChange = '';
      }
      setPinchZoomPct(null);
    };

    const beginPinch = (touches: TouchList) => {
      if (touches.length < 2) return;
      const a = { x: touches[0].clientX, y: touches[0].clientY };
      const b = { x: touches[1].clientX, y: touches[1].clientY };
      const dist = computeTouchDistance(a, b);
      if (dist < 10) return;

      cancelSheetGestureRef.current?.();
      clearPinchPreview();

      const vpRect = vp.getBoundingClientRect();
      const mid = computeTouchMidpoint(a, b);
      const paper = innerPaperRef.current;
      const paperRect = paper?.getBoundingClientRect();
      const originX = paperRect ? mid.x - paperRect.left : mid.x - vpRect.left;
      const originY = paperRect ? mid.y - paperRect.top : mid.y - vpRect.top;
      const startZoom = zoomRef.current;

      pinchStateRef.current = {
        active: true,
        startDist: dist,
        startZoom,
        lastZoom: startZoom,
        startMid: mid,
        lastMid: mid,
        uX: startZoom > 0 ? originX / startZoom : originX,
        uY: startZoom > 0 ? originY / startZoom : originY,
        originX,
        originY,
      };
      setPinchZoomPct(Math.round(startZoom * 100));
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        beginPinch(e.touches);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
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

      const paper = innerPaperRef.current;
      if (paper && p.startZoom > 0) {
        const preview = computePinchPreviewTransform({
          startMidX: p.startMid.x,
          startMidY: p.startMid.y,
          curMidX: curMid.x,
          curMidY: curMid.y,
          startZoom: p.startZoom,
          nextZoom,
        });
        paper.style.willChange = 'transform';
        paper.style.transformOrigin = `${p.originX}px ${p.originY}px`;
        paper.style.transform = `translate3d(${preview.panDx.toFixed(1)}px, ${preview.panDy.toFixed(1)}px, 0) scale(${preview.scale.toFixed(4)})`;
      }
      const pct = Math.round(nextZoom * 100);
      setPinchZoomPct((prev) => (prev === pct ? prev : pct));
    };

    const finishPinch = (e: TouchEvent) => {
      const p = pinchStateRef.current;
      if (!p?.active || e.touches.length >= 2) return;
      pinchStateRef.current = null;
      clearPinchPreview();

      const vpRect = vp.getBoundingClientRect();
      const finalAnchorX = p.lastMid.x - vpRect.left;
      const finalAnchorY = p.lastMid.y - vpRect.top;

      if (Math.abs(p.lastZoom - p.startZoom) >= 0.01) {
        scheduleAnchoredZoom(p.lastZoom, finalAnchorX, finalAnchorY, {
          uX: p.uX,
          uY: p.uY,
        });
      } else if (Math.hypot(p.lastMid.x - p.startMid.x, p.lastMid.y - p.startMid.y) >= 2) {
        const paper = innerPaperRef.current;
        if (paper) {
          const paperRect = paper.getBoundingClientRect();
          const nextScroll = computeContentZoomAnchorScroll({
            contentOriginX: paperRect.left - vpRect.left + vp.scrollLeft,
            contentOriginY: paperRect.top - vpRect.top + vp.scrollTop,
            unscaledPointX: p.uX,
            unscaledPointY: p.uY,
            nextZoom: p.startZoom,
            anchorX: finalAnchorX,
            anchorY: finalAnchorY,
            maxScrollLeft: Math.max(0, vp.scrollWidth - vp.clientWidth),
            maxScrollTop: Math.max(0, vp.scrollHeight - vp.clientHeight),
          });
          vp.scrollLeft = nextScroll.scrollLeft;
          vp.scrollTop = nextScroll.scrollTop;
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      onInteract?.();
      const prevZoom = zoomRef.current;
      const nextZoom = computeWheelZoomDelta(prevZoom, e.deltaY);
      if (Math.abs(nextZoom - prevZoom) < 0.005) return;
      const vpRect = vp.getBoundingClientRect();
      scheduleAnchoredZoom(nextZoom, e.clientX - vpRect.left, e.clientY - vpRect.top);
    };

    aside.addEventListener('gesturestart', preventNativeGesture, { passive: false });
    aside.addEventListener('gesturechange', preventNativeGesture, { passive: false });
    aside.addEventListener('gestureend', preventNativeGesture, { passive: false });
    vp.addEventListener('touchstart', onTouchStart, { passive: false });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', finishPinch, { passive: true });
    vp.addEventListener('touchcancel', finishPinch, { passive: true });
    vp.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      clearPinchPreview();
      aside.removeEventListener('gesturestart', preventNativeGesture);
      aside.removeEventListener('gesturechange', preventNativeGesture);
      aside.removeEventListener('gestureend', preventNativeGesture);
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', finishPinch);
      vp.removeEventListener('touchcancel', finishPinch);
      vp.removeEventListener('wheel', onWheel);
    };
  }, [open, onInteract, scheduleAnchoredZoom]);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    onInteract?.();

    const asideEl = asideRef.current;
    const handleEl = e.currentTarget;
    if (!asideEl) return;

    dragCleanupRef.current?.();

    const isVert = direction === 'vertical';
    const rect = asideEl.getBoundingClientRect();
    const startSheetPx = isVert ? rect.height : rect.width;
    const startClientPos = isVert ? e.clientY : e.clientX;
    const pointerId = e.pointerId;

    const initialRatio = clampSplitRatio(
      startSheetPx / Math.max(1, containerSize - DIVIDER_THICKNESS_PX),
      containerSize,
      minBounds.minPrimaryPx,
      minBounds.minSecondaryPx,
      DIVIDER_THICKNESS_PX
    );
    if (isExpanded) {
      setRatioSafe(initialRatio);
      setIsExpanded(false);
    }

    setIsDragging(true);

    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic pointers
    }

    const flushRatio = () => {
      dragRafRef.current = null;
      if (pendingRatioRef.current !== null) {
        setRatioSafe(pendingRatioRef.current);
        pendingRatioRef.current = null;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const curPos = isVert ? ev.clientY : ev.clientX;
      const nextRatio = computeSplitDragRatio({
        startClientPos,
        curClientPos: curPos,
        startSheetPx,
        containerSize,
        minPrimaryPx: minBounds.minPrimaryPx,
        minSecondaryPx: minBounds.minSecondaryPx,
        dividerPx: DIVIDER_THICKNESS_PX,
      });
      pendingRatioRef.current = nextRatio;
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(flushRatio);
      }
    };

    const stop = () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        flushRatio();
      }
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onUp);
      handleEl.removeEventListener('pointercancel', onUp);
      handleEl.removeEventListener('lostpointercapture', onUp);
      window.removeEventListener('blur', onUp);
      setIsDragging(false);
      dragCleanupRef.current = null;
    };

    const onUp = (ev: Event) => {
      if ('pointerId' in ev && (ev as PointerEvent).pointerId !== pointerId) return;
      stop();
    };

    dragCleanupRef.current = stop;
    handleEl.addEventListener('pointermove', onMove);
    handleEl.addEventListener('pointerup', onUp);
    handleEl.addEventListener('pointercancel', onUp);
    handleEl.addEventListener('lostpointercapture', onUp);
    window.addEventListener('blur', onUp);
  };

  const handleDividerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isVert = direction === 'vertical';
    const step = e.shiftKey ? 0.08 : 0.03;
    const growKey = isVert ? 'ArrowUp' : 'ArrowLeft';
    const shrinkKey = isVert ? 'ArrowDown' : 'ArrowRight';
    if (e.key === growKey || e.key === shrinkKey) {
      e.preventDefault();
      setIsExpanded(false);
      const delta = e.key === growKey ? step : -step;
      const next = clampSplitRatio(
        effectiveRatio + delta,
        containerSize,
        minBounds.minPrimaryPx,
        minBounds.minSecondaryPx,
        DIVIDER_THICKNESS_PX
      );
      setRatioSafe(next);
    } else if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault();
      setIsExpanded(false);
      setRatioSafe(
        clampSplitRatio(
          0.5,
          containerSize,
          minBounds.minPrimaryPx,
          minBounds.minSecondaryPx,
          DIVIDER_THICKNESS_PX
        )
      );
    }
  };

  if (!open) return null;

  const isUnifiedMode = Array.isArray(unifiedSheets) && Boolean(onUpdateUnifiedSheet);
  const legacySheets = normalizeScratchpadSheets(data);
  const sheets: Array<ScratchpadSheet | SolvingSheetRecord> = isUnifiedMode
    ? unifiedSheets
    : legacySheets;
  const activeUnifiedRecord =
    isUnifiedMode && unifiedSheets.length > 0
      ? unifiedSheets.find((s) => s.id === activeUnifiedSheetId) || unifiedSheets[0]
      : null;
  const activeLegacySheet: ScratchpadSheet =
    legacySheets.find((s) => s.id === data.activeSheetId) || legacySheets[0];
  const activeSheet: ScratchpadSheet | SolvingSheetRecord = isUnifiedMode
    ? activeUnifiedRecord || {
        id: 'empty_unified_placeholder',
        title: 'Sheet 1',
        paperStyle: 'lined',
        heightScale: 1.5,
        strokes: [],
        textNotes: [],
        createdAt: 0,
        updatedAt: 0,
      }
    : activeLegacySheet;
  const activeIndex = sheets.findIndex((s) => s.id === activeSheet.id);
  const heightScale = Math.max(
    1,
    Math.min(4, activeSheet.heightScale || data.heightScale || 1.5)
  );
  const heightPreset = normalizeSheetHeightPreset(heightScale);
  const hasAnyContent = activeSheet.strokes.length > 0 || activeSheet.textNotes.length > 0;
  const isConfirmingClear = confirmClearSheetId === activeSheet.id;
  const isConfirmingArchive = confirmArchiveSheetId === activeSheet.id;
  const labelPage = isPinned && sheetPageNumber ? sheetPageNumber : pageNumber;

  const commitSheets = (nextSheets: ScratchpadSheet[], nextActiveId: string) => {
    const active = nextSheets.find((s) => s.id === nextActiveId) || nextSheets[0];
    onChange({
      paperStyle: active.paperStyle,
      strokes: active.strokes,
      textNotes: active.textNotes,
      sheets: nextSheets,
      activeSheetId: active.id,
      heightScale: active.heightScale || 1.5,
      updatedAt: Date.now(),
    });
  };

  const updateActiveSheet = (patch: Partial<ScratchpadSheet>) => {
    onInteract?.();
    if (isUnifiedMode) {
      if (activeUnifiedRecord && onUpdateUnifiedSheet) {
        onUpdateUnifiedSheet({
          ...activeUnifiedRecord,
          ...patch,
          updatedAt: Date.now(),
        });
      } else if (onCreateUnifiedSheet) {
        onCreateUnifiedSheet(patch.paperStyle || 'lined', patch.heightScale || 1.5, {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.strokes !== undefined ? { strokes: patch.strokes } : {}),
          ...(patch.textNotes !== undefined ? { textNotes: patch.textNotes } : {}),
        });
      }
      return;
    }
    const nextSheets = legacySheets.map((s) =>
      s.id === activeLegacySheet.id ? { ...s, ...patch, updatedAt: Date.now() } : s
    );
    commitSheets(nextSheets, activeLegacySheet.id);
  };

  const handleAddSheet = () => {
    onInteract?.();
    if (isUnifiedMode && onCreateUnifiedSheet) {
      onCreateUnifiedSheet(activeSheet.paperStyle, heightPreset);
      return;
    }
    const next = createScratchpadSheet(
      legacySheets.length + 1,
      activeLegacySheet.paperStyle,
      heightPreset
    );
    commitSheets([...legacySheets, next], next.id);
  };

  const handleDeleteSheet = (sheetId: string) => {
    setConfirmArchiveSheetId(null);
    if (isUnifiedMode && onArchiveUnifiedSheet) {
      onArchiveUnifiedSheet(sheetId);
      return;
    }
    if (legacySheets.length <= 1) {
      updateActiveSheet({ strokes: [], textNotes: [] });
      return;
    }
    const nextSheets = legacySheets.filter((s) => s.id !== sheetId);
    const nextActiveId =
      sheetId === activeLegacySheet.id
        ? nextSheets[Math.max(0, nextSheets.length - 1)].id
        : activeLegacySheet.id;
    commitSheets(nextSheets, nextActiveId);
  };

  const commitZoomCenter = (nextZoom: number) => {
    onInteract?.();
    const vp = viewportRef.current;
    if (!vp) {
      const clamped = clampZoom(nextZoom);
      zoomRef.current = clamped;
      setZoom(clamped);
      return;
    }
    scheduleAnchoredZoom(nextZoom, vp.clientWidth / 2, vp.clientHeight / 2);
  };

  const handleStepZoom = (dir: -1 | 1) => {
    commitZoomCenter(stepReaderZoom(zoomRef.current, dir === 1 ? 'in' : 'out'));
  };

  const sheetDims = computeBlankSheetDimensions(pdfBaseWidth, heightScale, zoom);

  const isVertical = direction === 'vertical';
  const asideStyle: React.CSSProperties = isVertical
    ? {
        height: renderedPaneExtent,
        minHeight: minBounds.minSecondaryPx,
      }
    : {
        width: renderedPaneExtent,
        minWidth: minBounds.minSecondaryPx,
      };

  const nextToggleDirection: SplitLayoutDirection = isVertical ? 'horizontal' : 'vertical';

  return (
    <aside
      ref={asideRef}
      data-testid="split-scratchpad-drawer"
      data-split-direction={direction}
      data-split-ratio={effectiveRatio.toFixed(3)}
      style={asideStyle}
      onPointerDownCapture={() => onInteract?.()}
      onFocusCapture={() => onInteract?.()}
      className={`relative z-10 flex shrink-0 flex-col bg-[#F6F2EA] dark:bg-[#1A1815] ${
        isVertical
          ? 'w-full border-t border-[#DDD6C9] dark:border-[#2C2822]'
          : 'h-full border-l border-[#DDD6C9] dark:border-[#2C2822]'
      }`}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-orientation={isVertical ? 'horizontal' : 'vertical'}
        aria-label={isVertical ? 'Resize solving sheet height' : 'Resize solving sheet width'}
        aria-valuenow={Math.round(effectiveRatio * 100)}
        aria-valuemin={Math.round((minBounds.minSecondaryPx / usableExtent) * 100)}
        aria-valuemax={Math.round((1 - minBounds.minPrimaryPx / usableExtent) * 100)}
        data-testid="scratchpad-resize-handle"
        style={{ touchAction: 'none' }}
        onPointerDown={handleResizePointerDown}
        onKeyDown={handleDividerKeyDown}
        onDoubleClick={() => {
          setIsExpanded(false);
          setRatioSafe(
            clampSplitRatio(
              0.5,
              containerSize,
              minBounds.minPrimaryPx,
              minBounds.minSecondaryPx,
              DIVIDER_THICKNESS_PX
            )
          );
        }}
        title="Drag to resize · Double-click to reset 50/50"
        className={`group absolute z-30 flex items-center justify-center select-none focus:outline-none ${
          isVertical
            ? 'inset-x-0 -top-2 h-4 cursor-row-resize'
            : 'inset-y-0 -left-2 w-4 cursor-col-resize'
        }`}
      >
        <div
          className={`flex items-center justify-center rounded-full border shadow-sm transition-colors ${
            isDragging
              ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
              : 'border-[#D4CAB8] bg-[#FCFBF8] text-[#7A7268] opacity-90 group-hover:border-[#1F3F36] group-hover:opacity-100 group-focus-visible:ring-2 group-focus-visible:ring-[#1F3F36] dark:border-[#3A352E] dark:bg-[#23201B] dark:text-[#C4BCB0]'
          } ${isVertical ? 'h-3 w-14' : 'h-14 w-3'}`}
        >
          {isVertical ? <GripHorizontal className="h-3 w-3" /> : <GripVertical className="h-3 w-3" />}
        </div>
      </div>

      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-[#E5DFD4] bg-[#F5F1E9] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#201D19]">
        <div className="flex min-w-0 items-center gap-1.5">
          <NotebookPen className="h-3.5 w-3.5 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
          <div className="min-w-0">
            <p className="truncate font-serif text-xs font-semibold text-[#1F1C19] sm:text-sm dark:text-[#F0EAE0]">
              Sheet · p. {labelPage}
              {isPinned && (
                <span className="ml-1.5 rounded bg-[#8C6D3F]/15 px-1 py-0.5 font-sans text-[9px] font-semibold uppercase tracking-wide text-[#755829] dark:bg-[#C9A96E]/20 dark:text-[#DFC487]">
                  Pinned
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <div className="inline-flex items-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] p-0.5 dark:border-[#342F28] dark:bg-[#161411]">
            <button
              type="button"
              data-testid="scratchpad-zoom-out"
              aria-label="Zoom out solving sheet"
              onClick={() => handleStepZoom(-1)}
              className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              data-testid="scratchpad-zoom-reset"
              title="Reset solving sheet zoom to Fit Width"
              onClick={() => fitSheetToWidth(false)}
              className="min-w-[38px] px-1 font-mono text-[10px] font-medium text-[#2A2622] tabular-nums hover:text-[#1F3F36] dark:text-[#E7E1D7] dark:hover:text-[#C9A96E]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              data-testid="scratchpad-zoom-in"
              aria-label="Zoom in solving sheet"
              onClick={() => handleStepZoom(1)}
              className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="scratchpad-zoom-fit"
            aria-label="Fit solving sheet to split pane width"
            title="Fit solving sheet to pane width"
            onClick={() => fitSheetToWidth(false)}
            className="rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] px-1.5 py-1 text-[10px] font-medium text-[#4A443C] hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#161411] dark:text-[#C4BCB0]"
          >
            Fit
          </button>

          {onTogglePin && (
            <button
              type="button"
              data-testid="scratchpad-pin-btn"
              aria-pressed={isPinned}
              aria-label={isPinned ? 'Unpin solving sheet to follow current page' : 'Pin solving sheet while browsing pages'}
              title={
                isPinned
                  ? `Pinned to p. ${labelPage} — tap to follow current page`
                  : 'Pin this sheet while scrolling or flipping pages'
              }
              onClick={onTogglePin}
              className={`rounded-lg border p-1 transition-colors ${
                isPinned
                  ? 'border-[#8C6D3F] bg-[#FAF3DE] text-[#6C5123] dark:border-[#C9A96E] dark:bg-[#282214] dark:text-[#DFC487]'
                  : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#161411] dark:text-[#C4BCB0]'
              }`}
            >
              {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          )}

          {onChangeLayoutMode && (
            <button
              type="button"
              data-testid="scratchpad-layout-toggle"
              aria-label={
                nextToggleDirection === 'vertical'
                  ? 'Switch split view to top and bottom'
                  : 'Switch split view to side by side'
              }
              title={
                nextToggleDirection === 'vertical'
                  ? `Switch to stacked top/bottom${layoutMode === 'auto' ? ' (Auto)' : ''}`
                  : `Switch to side-by-side${layoutMode === 'auto' ? ' (Auto)' : ''}`
              }
              onClick={() => {
                setIsExpanded(false);
                onChangeLayoutMode(nextToggleDirection);
              }}
              className="rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] p-1 text-[#4A443C] hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#161411] dark:text-[#C4BCB0]"
            >
              {isVertical ? <Columns2 className="h-3.5 w-3.5" /> : <Rows2 className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            data-testid="scratchpad-expand-btn"
            aria-label={isExpanded ? 'Restore split size' : 'Expand solving sheet'}
            title={isExpanded ? 'Restore split size' : 'Expand solving sheet'}
            onClick={() => setIsExpanded((v) => !v)}
            className={`rounded-lg border p-1 transition-colors ${
              isExpanded
                ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#161411] dark:text-[#C4BCB0]'
            }`}
          >
            {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {isUnifiedMode && activeUnifiedRecord && onReorderUnifiedSheet && sheets.length > 1 && (
            <div className="inline-flex items-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] p-0.5 dark:border-[#342F28] dark:bg-[#161411]">
              <button
                type="button"
                aria-label="Move sheet left"
                title="Move sheet earlier"
                disabled={activeIndex <= 0}
                onClick={() => onReorderUnifiedSheet(activeUnifiedRecord.id, -1)}
                className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="Move sheet right"
                title="Move sheet later"
                disabled={activeIndex < 0 || activeIndex >= sheets.length - 1}
                onClick={() => onReorderUnifiedSheet(activeUnifiedRecord.id, 1)}
                className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}

          {isUnifiedMode && activeUnifiedRecord && onDuplicateUnifiedSheet && (
            <button
              type="button"
              data-testid="scratchpad-duplicate-btn"
              aria-label="Duplicate current solving sheet"
              title="Duplicate current solving sheet"
              onClick={() => onDuplicateUnifiedSheet(activeUnifiedRecord)}
              className="rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] p-1 text-[#4A443C] hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#161411] dark:text-[#C4BCB0]"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}

          {isUnifiedMode && activeUnifiedRecord && (onUndoSheet || onRedoSheet) && (
            <div className="inline-flex items-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] p-0.5 dark:border-[#342F28] dark:bg-[#161411]">
              <button
                type="button"
                data-testid="scratchpad-undo-btn"
                aria-label="Undo sheet edit"
                title="Undo on this sheet (Ctrl+Z)"
                disabled={!canUndoSheet}
                onClick={() => onUndoSheet?.(activeUnifiedRecord.id)}
                className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid="scratchpad-redo-btn"
                aria-label="Redo sheet edit"
                title="Redo on this sheet (Ctrl+Shift+Z)"
                disabled={!canRedoSheet}
                onClick={() => onRedoSheet?.(activeUnifiedRecord.id)}
                className="rounded p-1 text-[#4A443C] hover:bg-[#ECE7DD] disabled:opacity-30 dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {isConfirmingClear && hasAnyContent ? (
            <div className="inline-flex items-center gap-1 rounded-lg border border-[#6E2B2A]/30 bg-[#FAF1F1] px-1.5 py-0.5 dark:border-[#E5A3A1]/30 dark:bg-[#241615]">
              <button
                type="button"
                data-testid="scratchpad-confirm-clear-btn"
                onClick={() => {
                  updateActiveSheet({ strokes: [], textNotes: [] });
                  setConfirmClearSheetId(null);
                }}
                className="rounded bg-[#6E2B2A] px-1.5 py-0.5 text-[10px] font-medium text-[#FAF8F4] hover:bg-[#57201F]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearSheetId(null)}
                className="px-1 text-[10px] text-[#615A52] hover:text-[#262320] dark:text-[#AEA69A]"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="scratchpad-clear-btn"
              aria-label="Clear current sheet"
              disabled={!hasAnyContent}
              title={hasAnyContent ? 'Clear current sheet (with Undo)' : 'Sheet is empty'}
              onClick={() => {
                setConfirmArchiveSheetId(null);
                setConfirmClearSheetId(activeSheet.id);
              }}
              className="rounded-lg p-1 text-[#6E2B2A] hover:bg-[#6E2B2A]/10 disabled:opacity-30"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {(isUnifiedMode && activeUnifiedRecord) || sheets.length > 1 ? (
            isConfirmingArchive ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#D8C597] bg-[#FAF3DE] px-1.5 py-0.5 dark:border-[#4D3F22] dark:bg-[#282214]">
                <button
                  type="button"
                  data-testid="scratchpad-confirm-archive-btn"
                  onClick={() => handleDeleteSheet(activeSheet.id)}
                  className="rounded bg-[#6E2B2A] px-1.5 py-0.5 text-[10px] font-medium text-[#FAF8F4]"
                >
                  Archive
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmArchiveSheetId(null)}
                  className="px-1 text-[10px] text-[#615A52] dark:text-[#AEA69A]"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="scratchpad-archive-btn"
                aria-label={`Archive ${activeSheet.title}`}
                title="Archive sheet (recoverable)"
                onClick={() => {
                  setConfirmClearSheetId(null);
                  setConfirmArchiveSheetId(activeSheet.id);
                }}
                className="rounded-lg p-1 text-[#7A6238] hover:bg-[#8C6D3F]/12 dark:text-[#DFC487]"
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
            )
          ) : null}

          <button
            type="button"
            aria-label="Close split view"
            title="Close Split View"
            onClick={onClose}
            className="rounded-lg p-1 text-[#615A52] hover:bg-[#E7E0D4] dark:text-[#AEA69A] dark:hover:bg-[#2C2822]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Multi-Sheet Question Tabs */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#E5DFD4] bg-[#EFEAE0] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#171512]">
        {sheets.map((sheet) => {
          const isActive = sheet.id === activeSheet.id;
          return (
            <div
              key={sheet.id}
              className={`flex shrink-0 items-center rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'border-[#DCD4C6] bg-[#FCFBF8] text-[#555048] hover:bg-white dark:border-[#302B24] dark:bg-[#221F1A] dark:text-[#C4BCB0]'
              }`}
            >
              {editingSheetId === sheet.id ? (
                <input
                  type="text"
                  autoFocus
                  value={sheet.title}
                  onChange={(e) => {
                    if (isUnifiedMode && onUpdateUnifiedSheet) {
                      onUpdateUnifiedSheet(
                        {
                          ...(sheet as SolvingSheetRecord),
                          title: e.target.value,
                          updatedAt: Date.now(),
                        },
                        { recordHistory: false }
                      );
                      return;
                    }
                    const nextSheets = legacySheets.map((s) =>
                      s.id === sheet.id ? { ...s, title: e.target.value, updatedAt: Date.now() } : s
                    );
                    commitSheets(nextSheets, activeLegacySheet.id);
                  }}
                  onBlur={() => setEditingSheetId(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') setEditingSheetId(null);
                  }}
                  className="w-20 bg-transparent text-[11px] outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onInteract?.();
                    setConfirmArchiveSheetId(null);
                    setConfirmClearSheetId(null);
                    if (isUnifiedMode && onSelectUnifiedSheet) {
                      onSelectUnifiedSheet(sheet.id);
                      return;
                    }
                    commitSheets(legacySheets, sheet.id);
                  }}
                  onDoubleClick={() => setEditingSheetId(sheet.id)}
                  title="Click to switch, double-click to rename"
                  className="whitespace-nowrap"
                >
                  {sheet.title}
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          data-testid="scratchpad-add-sheet-btn"
          onClick={handleAddSheet}
          title="Add a new solving sheet in Split View"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-[#B8AE9E] px-2 py-1 text-[11px] font-medium text-[#4A443C] hover:border-[#1F3F36] hover:bg-white/80 dark:border-[#4A443C] dark:text-[#C4BCB0] dark:hover:bg-[#25221C]"
        >
          <Plus className="h-3 w-3" />
          Sheet
        </button>
      </div>

      {/* Paper Style + Tall Sheet Height Controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-[#EDE7DC] bg-[#FAF7F1] px-2.5 py-1.5 dark:border-[#26231E] dark:bg-[#1C1A16]">
        <div className="flex items-center gap-0.5">
          {PAPER_STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateActiveSheet({ paperStyle: opt.id as PaperStyle })}
              className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                activeSheet.paperStyle === opt.id
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#6B645A] hover:bg-[#EAE4D9] dark:text-[#AEA69A]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 text-[10px]">
            <span className="mr-0.5 text-[#8A8276]">Length</span>
            {SHEET_HEIGHT_PRESETS.map((mult) => (
              <button
                key={mult}
                type="button"
                data-testid={`scratchpad-length-${mult}x`}
                onClick={() => {
                  if (mult === heightPreset) return;
                  const analysis = analyzeSheetHeightShrink(
                    activeSheet.strokes,
                    activeSheet.textNotes,
                    heightScale,
                    mult
                  );
                  if (analysis.isShrink && analysis.affectedCount > 0) {
                    setPendingShrink({
                      sheetId: activeSheet.id,
                      nextMult: mult,
                      wouldClampCount: analysis.wouldClampCount,
                    });
                    return;
                  }
                  setPendingShrink(null);
                  if (isUnifiedMode && activeUnifiedRecord && onUpdateUnifiedSheet) {
                    onUpdateUnifiedSheet(
                      rescaleUnifiedSheetHeight({ ...activeUnifiedRecord, heightScale }, mult)
                    );
                    return;
                  }
                  const rescaled = rescaleScratchpadSheetHeight(
                    { ...activeLegacySheet, heightScale },
                    mult
                  );
                  commitSheets(
                    legacySheets.map((s) => (s.id === activeLegacySheet.id ? rescaled : s)),
                    activeLegacySheet.id
                  );
                }}
                className={`rounded px-1.5 py-0.5 font-mono font-medium transition-colors ${
                  heightPreset === mult
                    ? 'bg-[#8C6D3F] text-white'
                    : 'text-[#6B645A] hover:bg-[#EAE4D9] dark:text-[#AEA69A]'
                }`}
              >
                {mult}×
              </button>
            ))}
          </div>
          <span className="hidden font-mono text-[10px] text-[#8F877B] sm:inline">
            {activeSheet.strokes.length} ink · {activeSheet.textNotes.length} text
          </span>
        </div>
      </div>

      {pendingShrink && pendingShrink.sheetId === activeSheet.id && (
        <div
          role="alert"
          data-testid="scratchpad-shrink-warning"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#C99B58]/40 bg-[#FBF4E6] px-3 py-2 text-[11px] text-[#4E3A1A] dark:border-[#C9A96E]/35 dark:bg-[#241E14] dark:text-[#EAD8B4]"
        >
          <span>
            Shrinking to <strong>{pendingShrink.nextMult}×</strong> will compress{' '}
            {pendingShrink.wouldClampCount > 0
              ? `and flatten ${pendingShrink.wouldClampCount} item${pendingShrink.wouldClampCount === 1 ? '' : 's'} into the bottom edge.`
              : 'lower notes closer together.'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const targetMult = pendingShrink.nextMult;
                setPendingShrink(null);
                if (isUnifiedMode && activeUnifiedRecord && onUpdateUnifiedSheet) {
                  onUpdateUnifiedSheet(
                    rescaleUnifiedSheetHeight({ ...activeUnifiedRecord, heightScale }, targetMult)
                  );
                  return;
                }
                const rescaled = rescaleScratchpadSheetHeight(
                  { ...activeLegacySheet, heightScale },
                  targetMult
                );
                commitSheets(
                  legacySheets.map((s) => (s.id === activeLegacySheet.id ? rescaled : s)),
                  activeLegacySheet.id
                );
              }}
              className="rounded-md bg-[#8C6D3F] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#74582F]"
            >
              Shrink anyway
            </button>
            <button
              type="button"
              onClick={() => setPendingShrink(null)}
              className="rounded-md border border-[#D4C3A3] px-2 py-0.5 text-[10.5px] font-medium hover:bg-black/5 dark:border-[#5C4C30]"
            >
              Keep height
            </button>
          </div>
        </div>
      )}

      {/* Scrollable + Pinch-Zoomable Canonical Crisp White Paper Viewport */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {pinchZoomPct !== null && (
          <div
            data-testid="scratchpad-pinch-badge"
            className="pointer-events-none absolute top-2.5 left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#342F28]/80 bg-[#1F1C18]/90 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#FAF8F4] tabular-nums shadow-lg"
          >
            {pinchZoomPct}%
          </div>
        )}
        <div
          ref={viewportRef}
          data-testid="scratchpad-viewport"
          style={{ touchAction: 'pan-x pan-y' }}
          className="study-scroll h-full w-full overflow-auto bg-[#E8E2D7] p-3 dark:bg-[#100F0D]"
        >
          {isUnifiedMode && sheets.length === 0 ? (
            <div className="mx-auto flex min-h-[150px] max-w-sm flex-col items-center justify-center rounded-xl border border-dashed border-[#C7BCAE] bg-[#FCFBF8] p-4 text-center sm:min-h-[240px] sm:p-6 dark:border-[#3A352E] dark:bg-[#1B1916]">
              <NotebookPen className="mb-2 h-6 w-6 text-[#8C6D3F] dark:text-[#C9A96E]" />
              <p className="font-serif text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                No solving sheets on page {labelPage} yet
              </p>
              <p className="mt-1 hidden text-xs text-[#736C62] sm:block dark:text-[#A39B8F]">
                Add a blank, lined, dotted, or grid sheet — ink stays crisp and never stretches when resizing.
              </p>
              <button
                type="button"
                onClick={handleAddSheet}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#1F3F36] px-3 py-1.5 text-xs font-medium text-[#FAF8F4] hover:opacity-95 sm:mt-3 dark:bg-[#C9A96E] dark:text-[#131210]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Sheet 1
              </button>
            </div>
          ) : (
            <div className="mx-auto w-fit pb-6">
              <div
                ref={innerPaperRef}
                data-testid="scratchpad-paper-box"
                style={{
                  width: sheetDims.scaledWidth,
                  height: sheetDims.scaledHeight,
                }}
                className="overflow-hidden rounded-xl border border-[#D4CAB8] bg-[#FFFFFF] shadow-[0_10px_30px_rgba(38,35,32,0.14)]"
              >
                <StudyCanvasSurface
                  key={activeSheet.id}
                  testId="scratchpad-canvas"
                  zoom={zoom}
                  cancelGestureRef={cancelSheetGestureRef}
                  canvasStyle={{
                    width: sheetDims.scaledWidth,
                    height: sheetDims.scaledHeight,
                  }}
                  strokes={activeSheet.strokes}
                  textNotes={activeSheet.textNotes}
                  paperStyle={activeSheet.paperStyle}
                  darkMode={darkMode}
                  activeTool={activeTool}
                  emptyHint={`White ${activeSheet.paperStyle} sheet (${activeSheet.title}) · Pen, Highlight, Eraser & Text ready`}
                  onRequestPanTool={onRequestPanTool}
                  onFlushLocal={onFlushLocal}
                  onResetTextHistory={onResetTextHistory}
                  onChange={({ strokes, textNotes }) => updateActiveSheet({ strokes, textNotes })}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
