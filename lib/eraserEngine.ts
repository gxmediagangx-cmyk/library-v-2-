import {
  applyEraserAlongSegment,
  distToSegmentSq,
  findTextNoteAt,
} from './annotationEngine';
import type {
  EraserFilter,
  HighlightRect,
  Point2D,
  StrokeAnnotation,
  TextAnnotation,
} from './types';

export const DEFAULT_ERASER_FILTER: EraserFilter = {
  pen: true,
  highlighter: true,
  text: true,
};

export function strokeMatchesFilter(stroke: StrokeAnnotation, filter: EraserFilter): boolean {
  if (stroke.tool === 'pen') return filter.pen;
  return filter.highlighter;
}

/**
 * Checks whether a circle centered at (cx, cy) with radius r intersects an axis-aligned rect
 * in aspect-corrected space (X in 0..1, Y in 0..pageAspect).
 */
export function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  rect: HighlightRect,
  pageAspect = 1.294
): boolean {
  const scy = cy * pageAspect;
  const rx0 = rect.x;
  const ry0 = rect.y * pageAspect;
  const rx1 = (rect.x + rect.w) * 1;
  const ry1 = (rect.y + rect.h) * pageAspect;
  const closestX = Math.max(rx0, Math.min(cx, rx1));
  const closestY = Math.max(ry0, Math.min(scy, ry1));
  const dx = cx - closestX;
  const dy = scy - closestY;
  return dx * dx + dy * dy <= r * r;
}

export function rectsIntersect(a: HighlightRect, b: HighlightRect): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

function pointInRect(pt: Point2D, r: HighlightRect): boolean {
  return pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
}

function segmentsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const orient = (p: Point2D, q: Point2D, r: Point2D) =>
    (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function segmentIntersectsRect(a: Point2D, b: Point2D, rect: HighlightRect): boolean {
  if (pointInRect(a, rect) || pointInRect(b, rect)) return true;
  const tl = { x: rect.x, y: rect.y };
  const tr = { x: rect.x + rect.w, y: rect.y };
  const br = { x: rect.x + rect.w, y: rect.y + rect.h };
  const bl = { x: rect.x, y: rect.y + rect.h };
  return (
    segmentsIntersect(a, b, tl, tr) ||
    segmentsIntersect(a, b, tr, br) ||
    segmentsIntersect(a, b, br, bl) ||
    segmentsIntersect(a, b, bl, tl)
  );
}

export function strokeIntersectsRegion(stroke: StrokeAnnotation, box: HighlightRect): boolean {
  if (stroke.rects && stroke.rects.length > 0) {
    return stroke.rects.some((r) => rectsIntersect(r, box));
  }
  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) return pointInRect(pts[0], box);
  for (let i = 0; i < pts.length - 1; i++) {
    if (segmentIntersectsRect(pts[i], pts[i + 1], box)) return true;
  }
  return false;
}

export function textNoteBounds(note: TextAnnotation): HighlightRect {
  const approxHeight = Math.max(0.04, (note.text.split('\n').length * note.fontSize * 1.45) / 1000);
  return {
    x: note.x,
    y: note.y,
    w: note.width,
    h: approxHeight,
  };
}

function strokeHitByCircle(
  stroke: StrokeAnnotation,
  cx: number,
  cy: number,
  radiusNorm: number,
  pageAspect: number
): boolean {
  if (stroke.rects && stroke.rects.length > 0) {
    return stroke.rects.some((r) => circleIntersectsRect(cx, cy, radiusNorm, r, pageAspect));
  }
  const pts = stroke.points;
  if (pts.length === 0) return false;
  const r = radiusNorm + Math.max(0.001, stroke.width / 2000);
  const rSq = r * r;
  const scy = cy * pageAspect;
  if (pts.length === 1) {
    const dx = pts[0].x - cx;
    const dy = pts[0].y * pageAspect - scy;
    return dx * dx + dy * dy <= rSq;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const dSq = distToSegmentSq(
      cx,
      scy,
      pts[i].x,
      pts[i].y * pageAspect,
      pts[i + 1].x,
      pts[i + 1].y * pageAspect
    );
    if (dSq <= rSq) return true;
  }
  return false;
}

/**
 * Rebuild fallback centerline polyline points after partially deleting one or more rects
 * from a multi-line snapped highlight so hit-testing and legacy views remain exact.
 */
function rebuildPointsFromRects(rects: HighlightRect[]): Point2D[] {
  const pts: Point2D[] = [];
  for (const r of rects) {
    const cy = Math.round((r.y + r.h / 2) * 10000) / 10000;
    pts.push({ x: r.x, y: cy });
    pts.push({ x: Math.round((r.x + r.w) * 10000) / 10000, y: cy });
  }
  return pts;
}

/**
 * Layer-filtered eraser handling:
 * - Respects Pen / Highlighter / Text layer filters
 * - For multi-line snapped highlights in Partial mode, deletes ONLY the touched line rect(s)
 *   instead of leaving phantom rects or wiping untouched lines
 * - For freehand ink/highlighters, splits or removes cleanly using annotationEngine
 */
export function eraseStrokesWithFilter(
  strokes: StrokeAnnotation[],
  mode: 'partial' | 'stroke',
  ax: number,
  ay: number,
  bx: number,
  by: number,
  eraserRadiusNorm: number,
  filter: EraserFilter,
  pageAspect = 1.294,
  idSeed = 1
): { strokes: StrokeAnnotation[]; changed: boolean } {
  if (!filter.pen && !filter.highlighter) {
    return { strokes, changed: false };
  }

  let anyChanged = false;
  const next: StrokeAnnotation[] = [];
  const dx = bx - ax;
  const dy = (by - ay) * pageAspect;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(0.004, eraserRadiusNorm * 0.45);
  const steps = Math.max(1, Math.min(40, Math.ceil(dist / step)));

  for (const stroke of strokes) {
    if (!strokeMatchesFilter(stroke, filter)) {
      next.push(stroke);
      continue;
    }

    // Handle rect-based snapped highlights & area boxes directly (no phantom rects!)
    if (stroke.rects && stroke.rects.length > 0) {
      if (mode === 'stroke' || stroke.markupStyle === 'area' || stroke.rects.length === 1) {
        let hit = false;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          if (stroke.rects.some((r) => circleIntersectsRect(px, py, eraserRadiusNorm, r, pageAspect))) {
            hit = true;
            break;
          }
        }
        if (hit) {
          anyChanged = true;
        } else {
          next.push(stroke);
        }
        continue;
      }

      // Multi-line highlight in Partial mode: remove ONLY touched line rects
      const keptRects = stroke.rects.filter((r) => {
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          if (circleIntersectsRect(px, py, eraserRadiusNorm, r, pageAspect)) {
            return false;
          }
        }
        return true;
      });
      if (keptRects.length !== stroke.rects.length) {
        anyChanged = true;
        if (keptRects.length > 0) {
          next.push({
            ...stroke,
            rects: keptRects,
            points: rebuildPointsFromRects(keptRects),
          });
        }
      } else {
        next.push(stroke);
      }
      continue;
    }

    // Freehand / shape vector stroke
    const res = applyEraserAlongSegment(
      [stroke],
      mode,
      ax,
      ay,
      bx,
      by,
      eraserRadiusNorm,
      pageAspect,
      idSeed
    );
    if (res.changed) {
      anyChanged = true;
      next.push(...res.strokes);
    } else {
      next.push(stroke);
    }
  }

  return { strokes: anyChanged ? next : strokes, changed: anyChanged };
}

/**
 * Erases every stroke and text note matching the active filter inside a dragged region box.
 */
export function eraseInRegion(
  strokes: StrokeAnnotation[],
  textNotes: TextAnnotation[],
  box: HighlightRect,
  filter: EraserFilter
): { strokes: StrokeAnnotation[]; textNotes: TextAnnotation[]; changed: boolean } {
  let changed = false;

  const nextStrokes = strokes.filter((s) => {
    if (!strokeMatchesFilter(s, filter)) return true;
    if (strokeIntersectsRegion(s, box)) {
      changed = true;
      return false;
    }
    return true;
  });

  const nextTextNotes = filter.text
    ? textNotes.filter((n) => {
        if (rectsIntersect(textNoteBounds(n), box)) {
          changed = true;
          return false;
        }
        return true;
      })
    : textNotes;

  return {
    strokes: changed ? nextStrokes : strokes,
    textNotes: changed ? nextTextNotes : textNotes,
    changed,
  };
}

/**
 * Returns IDs of strokes & text notes under the eraser hover cursor for the live Ghost Preview.
 */
export function findEraserPreviewIds(
  strokes: StrokeAnnotation[],
  textNotes: TextAnnotation[],
  pt: Point2D,
  radiusNorm: number,
  mode: 'partial' | 'stroke',
  filter: EraserFilter,
  pageAspect = 1.294
): { strokeIds: Set<string>; textNoteIds: Set<string> } {
  const strokeIds = new Set<string>();
  const textNoteIds = new Set<string>();

  for (const s of strokes) {
    if (!strokeMatchesFilter(s, filter)) continue;
    if (strokeHitByCircle(s, pt.x, pt.y, radiusNorm, pageAspect)) {
      strokeIds.add(s.id);
    }
  }

  if (filter.text && mode === 'stroke') {
    const hitNote = findTextNoteAt(textNotes, pt.x, pt.y, radiusNorm);
    if (hitNote) textNoteIds.add(hitNote.id);
  }

  return { strokeIds, textNoteIds };
}

/**
 * Returns IDs of strokes & text notes inside a dragged Region Eraser box for live preview.
 */
export function findRegionPreviewIds(
  strokes: StrokeAnnotation[],
  textNotes: TextAnnotation[],
  box: HighlightRect,
  filter: EraserFilter
): { strokeIds: Set<string>; textNoteIds: Set<string> } {
  const strokeIds = new Set<string>();
  const textNoteIds = new Set<string>();

  for (const s of strokes) {
    if (!strokeMatchesFilter(s, filter)) continue;
    if (strokeIntersectsRegion(s, box)) strokeIds.add(s.id);
  }

  if (filter.text) {
    for (const n of textNotes) {
      if (rectsIntersect(textNoteBounds(n), box)) textNoteIds.add(n.id);
    }
  }

  return { strokeIds, textNoteIds };
}
