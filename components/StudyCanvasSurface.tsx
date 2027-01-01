'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnnotationTool,
  EraserFilter,
  EraserMode,
  HighlightRect,
  MarkupStyle,
  PaperStyle,
  PenShape,
  PenStyle,
  Point2D,
  SavedPenStyle,
  StrokeAnnotation,
  TextAnnotation,
} from '@/lib/types';
import { clampPoint, findTextNoteAt, simplifyStrokePoints } from '@/lib/annotationEngine';
import {
  eraseInRegion,
  eraseStrokesWithFilter,
  findEraserPreviewIds,
  findRegionPreviewIds,
} from '@/lib/eraserEngine';
import { buildAreaHighlight } from '@/lib/highlighterEngine';
import { buildShapePoints, isStrokeStraightLineCandidate, smoothPoints } from '@/lib/inkEngine';
import {
  createRichTextNote,
  duplicateTextNote,
  getNextNoteZIndex,
  getPaperBackgroundStyle,
  type TextStyleDefaults,
} from '@/lib/studySpaceEngine';
import { generateId } from '@/lib/format';
import { isCleanSingleTap } from '@/lib/readerView';
import { resolveStylusPressure, shouldAllowAnnotationPointer } from '@/lib/stylusInput';
import { StrokeLayer } from './StrokeLayer';
import { RichTextNoteCard } from './RichTextNoteCard';

export interface ActiveToolConfig {
  tool: AnnotationTool;
  penColor: string;
  penWidth: number;
  penOpacity: number;
  penStyle: PenStyle;
  penShape: PenShape;
  penSmoothing: 0 | 1 | 2;
  highlightColor: string;
  highlightWidth: number;
  highlightOpacity: number;
  markupStyle: MarkupStyle;
  eraserMode: EraserMode;
  eraserSize: number;
  eraserFilter: EraserFilter;
  textStyle: TextStyleDefaults;
  stylusOnly?: boolean;
}

interface StudyCanvasSurfaceProps {
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  paperStyle: PaperStyle;
  darkMode?: boolean;
  zoom?: number;
  paperTintFilter?: string;
  cancelGestureRef?: React.MutableRefObject<(() => void) | null>;
  activeTool: ActiveToolConfig;
  className?: string;
  canvasStyle?: React.CSSProperties;
  customBackgroundStyle?: React.CSSProperties;
  testId?: string;
  emptyHint?: string;
  onRequestPanTool?: () => void;
  onFlushLocal?: () => void;
  onResetTextHistory?: () => void;
  onChange: (next: { strokes: StrokeAnnotation[]; textNotes: TextAnnotation[] }) => void;
}

function getTimestamp(): number {
  return Date.now();
}

/**
 * Reusable interactive study sheet surface (Pen, Highlighter, Eraser, Rich Text)
 * shared by Sticky Pins, Expandable Side Margins, Split Scratchpad, and Virtual Inserted Study Pages.
 */
export function StudyCanvasSurface({
  strokes,
  textNotes,
  paperStyle,
  darkMode = false,
  zoom = 1,
  paperTintFilter,
  cancelGestureRef,
  activeTool,
  className = '',
  canvasStyle,
  customBackgroundStyle,
  testId,
  emptyHint,
  onRequestPanTool,
  onFlushLocal,
  onResetTextHistory,
  onChange,
}: StudyCanvasSurfaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 340, height: 300 });
  const [activeStroke, setActiveStroke] = useState<StrokeAnnotation | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const selectedTextIdRef = useRef<string | null>(null);
  const [newlyCreatedNoteId, setNewlyCreatedNoteId] = useState<string | null>(null);
  const [showNextNoteHint, setShowNextNoteHint] = useState(false);
  const [ghostIds, setGhostIds] = useState<{
    strokeIds: Set<string>;
    textNoteIds: Set<string>;
  } | null>(null);
  const [regionRect, setRegionRect] = useState<HighlightRect | null>(null);
  const [laserTrails, setLaserTrails] = useState<
    Array<{ id: string; points: Point2D[]; opacity: number; width: number }>
  >([]);

  const strokesRef = useRef(strokes);
  const textNotesRef = useRef(textNotes);
  const activeStrokeRef = useRef<StrokeAnnotation | null>(null);
  const regionRectRef = useRef<HighlightRect | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const seedRef = useRef(1);
  const activeTouchCountRef = useRef(0);
  const pinchCooldownUntilRef = useRef(0);
  const pendingTouchTextRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    pt: Point2D;
    hadSelectedNote: boolean;
    multiTouchOccurred: boolean;
  } | null>(null);
  const drawingRef = useRef<{
    active: boolean;
    pointerId: number | null;
    points: Point2D[];
    lastErasePt: Point2D | null;
    regionStart: Point2D | null;
    eraseSeed: number;
    laserId: string | null;
    deferredTouchErase?: boolean;
    multiTouchOccurred?: boolean;
  }>({
    active: false,
    pointerId: null,
    points: [],
    lastErasePt: null,
    regionStart: null,
    eraseSeed: 1,
    laserId: null,
    deferredTouchErase: false,
    multiTouchOccurred: false,
  });

  const cancelPreviewRaf = useCallback(() => {
    if (previewRafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
  }, []);

  const cancelActiveGesture = useCallback(() => {
    cancelPreviewRaf();
    activeStrokeRef.current = null;
    regionRectRef.current = null;
    pendingTouchTextRef.current = null;
    drawingRef.current = {
      active: false,
      pointerId: null,
      points: [],
      lastErasePt: null,
      regionStart: null,
      eraseSeed: drawingRef.current.eraseSeed,
      laserId: null,
      deferredTouchErase: false,
      multiTouchOccurred: true,
    };
    setActiveStroke(null);
    setRegionRect(null);
    setGhostIds(null);
  }, [cancelPreviewRaf]);

  useEffect(() => {
    if (!cancelGestureRef) return;
    cancelGestureRef.current = cancelActiveGesture;
    return () => {
      if (cancelGestureRef.current === cancelActiveGesture) {
        cancelGestureRef.current = null;
      }
    };
  }, [cancelActiveGesture, cancelGestureRef]);

  const scheduleActiveStrokeFlush = () => {
    if (previewRafRef.current !== null) return;
    if (typeof requestAnimationFrame === 'undefined') {
      const curr = activeStrokeRef.current;
      if (curr) setActiveStroke({ ...curr, points: [...drawingRef.current.points] });
      return;
    }
    previewRafRef.current = requestAnimationFrame(() => {
      previewRafRef.current = null;
      const curr = activeStrokeRef.current;
      if (curr) {
        setActiveStroke({ ...curr, points: drawingRef.current.points.slice() });
      }
    });
  };

  useEffect(() => {
    return () => cancelPreviewRaf();
  }, [cancelPreviewRaf]);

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

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);
  useEffect(() => {
    textNotesRef.current = textNotes;
  }, [textNotes]);
  useEffect(() => {
    selectedTextIdRef.current = selectedTextId;
  }, [selectedTextId]);
  useEffect(() => {
    if (activeTool.tool !== 'text' && showNextNoteHint) {
      queueMicrotask(() => setShowNextNoteHint(false));
    }
  }, [activeTool.tool, showNextNoteHint]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize({ width: Math.round(r.width), height: Math.round(r.height) });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const aspect = size.width > 0 ? size.height / size.width : 1.1;

  const getPt = (e: React.PointerEvent): Point2D | null => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return clampPoint({
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
      p: resolveStylusPressure(e.pointerType, e.pressure),
    });
  };

  const commit = (nextStrokes: StrokeAnnotation[], nextNotes: TextAnnotation[]) => {
    strokesRef.current = nextStrokes;
    textNotesRef.current = nextNotes;
    onChange({ strokes: nextStrokes, textNotes: nextNotes });
  };

  const commitTextNoteAt = (pt: Point2D) => {
    const isCompact = size.height < 360 || size.width < 380;
    const safeX = isCompact ? Math.min(pt.x, 0.22) : Math.min(pt.x, 0.72);
    const safeY = isCompact ? Math.min(pt.y, 0.34) : Math.min(pt.y, 0.78);
    const newNote = createRichTextNote(
      safeX,
      safeY,
      activeTool.textStyle,
      getNextNoteZIndex(textNotesRef.current)
    );
    if (isCompact) {
      newNote.width = Math.max(newNote.width, 0.72);
    }
    const nextNotes = [...textNotesRef.current, newNote];
    selectedTextIdRef.current = newNote.id;
    setSelectedTextId(newNote.id);
    setNewlyCreatedNoteId(newNote.id);
    setShowNextNoteHint(false);
    commit(strokesRef.current, nextNotes);
  };

  const finishEditingNote = useCallback(
    (options?: { exitToPan?: boolean; showHint?: boolean }) => {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLTextAreaElement) {
        if (containerRef.current?.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      }
      selectedTextIdRef.current = null;
      setSelectedTextId(null);
      setNewlyCreatedNoteId(null);
      onResetTextHistory?.();
      onFlushLocal?.();
      if (options?.exitToPan) {
        setShowNextNoteHint(false);
        onRequestPanTool?.();
      } else if (options?.showHint) {
        setShowNextNoteHint(true);
      }
    },
    [onFlushLocal, onRequestPanTool, onResetTextHistory]
  );

  const applyPointErase = (fromPt: Point2D, toPt: Point2D, seed: number) => {
    const radiusNorm = activeTool.eraserSize / 1000;
    const strokeOrPartial: 'stroke' | 'partial' =
      activeTool.eraserMode === 'partial' ? 'partial' : 'stroke';
    const res = eraseStrokesWithFilter(
      strokesRef.current,
      strokeOrPartial,
      fromPt.x,
      fromPt.y,
      toPt.x,
      toPt.y,
      radiusNorm,
      activeTool.eraserFilter,
      aspect,
      seed
    );
    let nextNotes = textNotesRef.current;
    let changedNotes = false;
    if (activeTool.eraserMode === 'stroke' && activeTool.eraserFilter.text) {
      const hitNote = findTextNoteAt(textNotesRef.current, toPt.x, toPt.y, radiusNorm, aspect);
      if (hitNote) {
        nextNotes = textNotesRef.current.filter((n) => n.id !== hitNote.id);
        changedNotes = true;
      }
    }
    if (res.changed || changedNotes) {
      commit(res.strokes, nextNotes);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activeTool.tool === 'pan') return;
    if (activeTouchCountRef.current >= 2 || getTimestamp() < pinchCooldownUntilRef.current) {
      cancelActiveGesture();
      return;
    }
    if (!shouldAllowAnnotationPointer(e.pointerType, activeTool.stylusOnly)) return;
    e.stopPropagation();

    const pt = getPt(e);
    if (!pt) return;

    if (activeTool.tool === 'text') {
      const hadSelectedNote = selectedTextIdRef.current !== null;
      // Defer touch text creation to clean single-finger pointerup so pinching never drops a stray note
      if (e.pointerType === 'touch') {
        pendingTouchTextRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          pt,
          hadSelectedNote,
          multiTouchOccurred: false,
        };
        return;
      }
      // Consume blank-canvas click while editing a note: finish & deselect instead of adding a second empty note
      if (hadSelectedNote) {
        e.preventDefault();
        finishEditingNote({ showHint: true });
        return;
      }
      commitTextNoteAt(pt);
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    selectedTextIdRef.current = null;
    setSelectedTextId(null);

    if (activeTool.tool === 'eraser') {
      seedRef.current = (seedRef.current + 1) % 100000;
      const deferErase = e.pointerType === 'touch' && activeTool.eraserMode !== 'region';
      drawingRef.current = {
        active: true,
        pointerId: e.pointerId,
        points: [pt],
        lastErasePt: pt,
        regionStart: activeTool.eraserMode === 'region' ? pt : null,
        eraseSeed: seedRef.current,
        laserId: null,
        deferredTouchErase: deferErase,
        multiTouchOccurred: false,
      };
      if (activeTool.eraserMode === 'region') {
        const startRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
        regionRectRef.current = startRect;
        setRegionRect(startRect);
        setGhostIds(null);
        return;
      }
      if (!deferErase) {
        applyPointErase(pt, pt, drawingRef.current.eraseSeed);
      }
      setGhostIds(null);
      return;
    }

    if (activeTool.tool === 'pen' && activeTool.penStyle === 'laser') {
      const lid = generateId('slas');
      drawingRef.current = {
        active: true,
        pointerId: e.pointerId,
        points: [pt],
        lastErasePt: null,
        regionStart: null,
        eraseSeed: 1,
        laserId: lid,
      };
      setLaserTrails((prev) => [
        ...prev,
        { id: lid, points: [pt], opacity: 1, width: activeTool.penWidth * 1.4 },
      ]);
      return;
    }

    const isHl = activeTool.tool === 'highlighter';
    const isAreaHl = isHl && activeTool.markupStyle === 'area';
    const savedPenStyle: SavedPenStyle | undefined =
      !isHl && activeTool.penStyle !== 'laser' ? activeTool.penStyle : undefined;
    const savedShape = !isHl && activeTool.penShape !== 'free' ? activeTool.penShape : undefined;

    drawingRef.current = {
      active: true,
      pointerId: e.pointerId,
      points: [pt],
      lastErasePt: null,
      regionStart: isAreaHl ? pt : null,
      eraseSeed: 1,
      laserId: null,
    };
    const initialStroke: StrokeAnnotation = {
      id: generateId('sstk'),
      tool: isHl ? 'highlighter' : 'pen',
      color: isHl ? activeTool.highlightColor : activeTool.penColor,
      width: isHl ? activeTool.highlightWidth : activeTool.penWidth,
      opacity: isHl ? activeTool.highlightOpacity : activeTool.penOpacity,
      points: [pt],
      ...(isAreaHl ? { rects: [{ x: pt.x, y: pt.y, w: 0, h: 0 }] } : {}),
      ...(savedPenStyle ? { penStyle: savedPenStyle } : {}),
      ...(savedShape ? { shape: savedShape } : {}),
      ...(isHl ? { markupStyle: activeTool.markupStyle } : {}),
      createdAt: getTimestamp(),
    };
    activeStrokeRef.current = initialStroke;
    setActiveStroke(initialStroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pendingText = pendingTouchTextRef.current;
    if (pendingText && pendingText.pointerId === e.pointerId) {
      if (Math.hypot(e.clientX - pendingText.startX, e.clientY - pendingText.startY) > 8) {
        pendingTouchTextRef.current = null;
      }
      return;
    }
    if (!drawingRef.current.active && !shouldAllowAnnotationPointer(e.pointerType, activeTool.stylusOnly)) {
      return;
    }
    const pt = getPt(e);
    if (!pt) return;

    if (!drawingRef.current.active || drawingRef.current.pointerId !== e.pointerId) {
      if (activeTool.tool === 'eraser' && activeTool.eraserMode !== 'region') {
        const ids = findEraserPreviewIds(
          strokesRef.current,
          textNotesRef.current,
          pt,
          activeTool.eraserSize / 1000,
          activeTool.eraserMode,
          activeTool.eraserFilter,
          aspect
        );
        setGhostIds(ids.strokeIds.size > 0 || ids.textNoteIds.size > 0 ? ids : null);
      } else if (ghostIds) {
        setGhostIds(null);
      }
      return;
    }

    e.stopPropagation();

    if (drawingRef.current.laserId) {
      const lid = drawingRef.current.laserId;
      drawingRef.current.points.push(pt);
      const pts = drawingRef.current.points.slice(-40);
      setLaserTrails((prev) =>
        prev.map((t) => (t.id === lid ? { ...t, points: pts, opacity: 1 } : t))
      );
      return;
    }

    if (activeTool.tool === 'eraser') {
      if (activeTool.eraserMode === 'region' && drawingRef.current.regionStart) {
        const start = drawingRef.current.regionStart;
        const rect: HighlightRect = {
          x: Math.min(start.x, pt.x),
          y: Math.min(start.y, pt.y),
          w: Math.abs(pt.x - start.x),
          h: Math.abs(pt.y - start.y),
        };
        regionRectRef.current = rect;
        setRegionRect(rect);
        const ids = findRegionPreviewIds(
          strokesRef.current,
          textNotesRef.current,
          rect,
          activeTool.eraserFilter
        );
        setGhostIds(ids.strokeIds.size > 0 || ids.textNoteIds.size > 0 ? ids : null);
        return;
      }

      const prev = drawingRef.current.lastErasePt || pt;
      drawingRef.current.lastErasePt = pt;
      drawingRef.current.deferredTouchErase = false;
      applyPointErase(prev, pt, drawingRef.current.eraseSeed);
      return;
    }

    const isHl = activeTool.tool === 'highlighter';
    if (isHl && activeTool.markupStyle === 'area' && drawingRef.current.regionStart) {
      const start = drawingRef.current.regionStart;
      const { rect, points } = buildAreaHighlight(start, pt, 0);
      drawingRef.current.points = points;
      if (activeStrokeRef.current) {
        activeStrokeRef.current = {
          ...activeStrokeRef.current,
          points,
          rects: [rect],
        };
      }
      scheduleActiveStrokeFlush();
      return;
    }

    if (!isHl && activeTool.penShape !== 'free') {
      const start = drawingRef.current.points[0];
      const shapePts = buildShapePoints(
        activeTool.penShape,
        start,
        pt,
        e.shiftKey,
        aspect
      );
      drawingRef.current.points = shapePts;
      scheduleActiveStrokeFlush();
      return;
    }

    drawingRef.current.points.push(pt);
    scheduleActiveStrokeFlush();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pendingText = pendingTouchTextRef.current;
    if (pendingText && pendingText.pointerId === e.pointerId) {
      pendingTouchTextRef.current = null;
      if (
        isCleanSingleTap({
          startX: pendingText.startX,
          startY: pendingText.startY,
          endX: e.clientX,
          endY: e.clientY,
          multiTouchOccurred: pendingText.multiTouchOccurred || activeTouchCountRef.current >= 2,
          now: getTimestamp(),
          pinchCooldownUntil: pinchCooldownUntilRef.current,
        })
      ) {
        if (pendingText.hadSelectedNote) {
          finishEditingNote({ showHint: true });
        } else {
          commitTextNoteAt(pendingText.pt);
        }
      }
      return;
    }

    if (!drawingRef.current.active || drawingRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    cancelPreviewRaf();

    const wasTool = activeTool.tool;
    const wasLaser = Boolean(drawingRef.current.laserId);
    const wasDeferredErase = Boolean(drawingRef.current.deferredTouchErase);
    const wasMultiTouch = Boolean(drawingRef.current.multiTouchOccurred);
    const erasePt = drawingRef.current.lastErasePt;
    const eraseSeed = drawingRef.current.eraseSeed;
    const rawPts = drawingRef.current.points;
    drawingRef.current.active = false;
    drawingRef.current.pointerId = null;
    drawingRef.current.laserId = null;
    drawingRef.current.deferredTouchErase = false;
    drawingRef.current.multiTouchOccurred = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }

    if (wasLaser) return;

    if (wasTool === 'eraser') {
      const box = regionRectRef.current;
      regionRectRef.current = null;
      if (activeTool.eraserMode === 'region' && box && (box.w > 0.005 || box.h > 0.005)) {
        const res = eraseInRegion(
          strokesRef.current,
          textNotesRef.current,
          box,
          activeTool.eraserFilter
        );
        if (res.changed) {
          commit(res.strokes, res.textNotes);
        }
      } else if (
        wasDeferredErase &&
        !wasMultiTouch &&
        erasePt &&
        getTimestamp() >= pinchCooldownUntilRef.current
      ) {
        applyPointErase(erasePt, erasePt, eraseSeed);
      }
      setRegionRect(null);
      setGhostIds(null);
      return;
    }

    const latestStroke = activeStrokeRef.current || activeStroke;
    const areaStart = drawingRef.current.regionStart;
    activeStrokeRef.current = null;
    drawingRef.current.regionStart = null;
    if (latestStroke && latestStroke.markupStyle === 'area') {
      const endPt = getPt(e);
      const canonical =
        areaStart && endPt
          ? buildAreaHighlight(areaStart, endPt, 0)
          : latestStroke.rects?.[0]
          ? { rect: latestStroke.rects[0], points: latestStroke.points }
          : null;
      setActiveStroke(null);
      if (canonical && (canonical.rect.w > 0.008 || canonical.rect.h > 0.008)) {
        commit(
          [
            ...strokesRef.current,
            { ...latestStroke, points: canonical.points, rects: [canonical.rect] },
          ],
          textNotesRef.current
        );
      }
      return;
    }
    if (latestStroke && rawPts.length > 0) {
      let finalPts = rawPts;
      let autoLine = false;
      if (activeTool.tool === 'pen' && activeTool.penShape === 'free') {
        if (isStrokeStraightLineCandidate(finalPts, aspect)) {
          finalPts = [finalPts[0], finalPts[finalPts.length - 1]];
          autoLine = true;
        } else {
          finalPts = smoothPoints(simplifyStrokePoints(finalPts, 0.0012, aspect), activeTool.penSmoothing);
        }
      }
      const finalized: StrokeAnnotation = {
        ...latestStroke,
        points: finalPts,
        ...(autoLine ? { shape: 'line' as const } : {}),
      };
      setActiveStroke(null);
      if (activeTool.penStyle !== 'laser' || activeTool.tool !== 'pen') {
        commit([...strokesRef.current, finalized], textNotesRef.current);
      }
    } else {
      setActiveStroke(null);
    }
  };

  const updateNote = (id: string, patch: Partial<TextAnnotation>) => {
    const nextNotes = textNotesRef.current.map((n) =>
      n.id === id ? { ...n, ...patch, updatedAt: getTimestamp() } : n
    );
    commit(strokesRef.current, nextNotes);
  };

  const deleteNote = (id: string) => {
    const nextNotes = textNotesRef.current.filter((n) => n.id !== id);
    if (selectedTextIdRef.current === id) {
      selectedTextIdRef.current = null;
      setSelectedTextId(null);
    }
    if (newlyCreatedNoteId === id) setNewlyCreatedNoteId(null);
    commit(strokesRef.current, nextNotes);
  };

  const duplicateNote = (note: TextAnnotation) => {
    const dup = duplicateTextNote(note, getNextNoteZIndex(textNotesRef.current));
    selectedTextIdRef.current = dup.id;
    setSelectedTextId(dup.id);
    setNewlyCreatedNoteId(dup.id);
    setShowNextNoteHint(false);
    commit(strokesRef.current, [...textNotesRef.current, dup]);
  };

  const isEmpty = strokes.length === 0 && textNotes.length === 0 && !activeStroke;
  const cursorClass =
    activeTool.tool === 'text'
      ? 'cursor-text'
      : activeTool.tool === 'eraser'
      ? 'cursor-crosshair'
      : activeTool.tool === 'pan'
      ? 'cursor-grab'
      : 'cursor-crosshair';

  const touchClass = activeTool.tool === 'pan' ? 'touch-pan-x touch-pan-y' : 'touch-none';

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className={`relative overflow-hidden select-none text-[#1B1917] ${touchClass} ${cursorClass} ${className}`}
      style={{
        ...(customBackgroundStyle ?? getPaperBackgroundStyle(paperStyle, darkMode, zoom)),
        ...(paperTintFilter && paperTintFilter !== 'none' ? { filter: paperTintFilter } : {}),
        ...canvasStyle,
      }}
      onTouchStart={(e) => {
        activeTouchCountRef.current = e.touches.length;
        if (e.touches.length >= 2) {
          pinchCooldownUntilRef.current = getTimestamp() + 250;
          cancelActiveGesture();
        }
      }}
      onTouchEnd={(e) => {
        activeTouchCountRef.current = e.touches.length;
      }}
      onTouchCancel={(e) => {
        activeTouchCountRef.current = e.touches.length;
        if (e.touches.length === 0) cancelActiveGesture();
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelActiveGesture}
      onPointerLeave={() => {
        if (!drawingRef.current.active && ghostIds) setGhostIds(null);
      }}
    >
      {isEmpty && emptyHint && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center">
          <p className="font-serif text-xs italic text-[#8A8175]">
            {emptyHint}
          </p>
        </div>
      )}

      <StrokeLayer
        strokes={strokes}
        activeStroke={activeStroke}
        width={size.width}
        height={size.height}
        rotation={0}
        ghostStrokeIds={ghostIds?.strokeIds}
        laserTrails={laserTrails}
      />

      {regionRect && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-[#6E2B2A] bg-[#6E2B2A]/10"
          style={{
            left: `${regionRect.x * 100}%`,
            top: `${regionRect.y * 100}%`,
            width: `${regionRect.w * 100}%`,
            height: `${regionRect.h * 100}%`,
          }}
        />
      )}

      {textNotes.map((note) => (
        <RichTextNoteCard
          key={note.id}
          note={note}
          displayX={note.x}
          displayY={note.y}
          stageWidth={size.width}
          stageHeight={size.height}
          isSelected={selectedTextId === note.id}
          autoFocus={newlyCreatedNoteId === note.id}
          isGhost={Boolean(ghostIds?.textNoteIds.has(note.id))}
          eraserDeletesOnDown={
            activeTool.tool === 'eraser' &&
            activeTool.eraserMode === 'stroke' &&
            activeTool.eraserFilter.text
          }
          onSelect={() => {
            selectedTextIdRef.current = note.id;
            setSelectedTextId(note.id);
            setShowNextNoteHint(false);
            if (newlyCreatedNoteId === note.id) setNewlyCreatedNoteId(null);
          }}
          onUpdate={(patch) => updateNote(note.id, patch)}
          onDelete={() => deleteNote(note.id)}
          onDuplicate={() => duplicateNote(note)}
          onBringFront={() => updateNote(note.id, { zIndex: getNextNoteZIndex(textNotesRef.current) })}
          onSendBack={() => updateNote(note.id, { zIndex: 0 })}
          onDone={() => finishEditingNote({ exitToPan: true })}
          onBlur={() => {
            onResetTextHistory?.();
            onFlushLocal?.();
          }}
        />
      ))}

      {showNextNoteHint && activeTool.tool === 'text' && !selectedTextId && (
        <div
          role="status"
          aria-live="polite"
          data-testid="next-note-hint"
          className="pointer-events-none absolute right-2 bottom-2 left-2 flex justify-center"
        >
          <span className="rounded-full border border-[#D4CCC0] bg-[#FCFBF8]/95 px-2.5 py-1 text-[10.5px] font-medium text-[#4A443C] shadow-sm dark:border-[#2E2A24] dark:bg-[#1B1916]/95 dark:text-[#D9D2C7]">
            Text tool active — click anywhere to add a new note
          </span>
        </div>
      )}
    </div>
  );
}
