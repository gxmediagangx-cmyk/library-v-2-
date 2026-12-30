import type { Point2D, StrokeAnnotation, TextAnnotation } from './types';

const MIN_REMAINING_LENGTH = 0.0025;

/**
 * Computes squared distance from point (px, py) to segment (ax, ay)-(bx, by)
 * in aspect-corrected page space where X is 0..1 and Y is 0..pageAspect.
 */
export function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

/**
 * Returns intervals [t0, t1] inside [0, 1] along segment A->B that lie OUTSIDE
 * the circle centered at (cx, cy) with radius r.
 * Uses exact quadratic line-circle intersection math so partial erasing splits
 * strokes cleanly right at the edge of the eraser circle.
 */
export function subtractCircleFromSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  r: number
): Array<[number, number]> {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;
  const a = dx * dx + dy * dy;
  const rSq = r * r;

  // Degenerate zero-length segment (single dot)
  if (a <= 1e-12) {
    return fx * fx + fy * fy <= rSq ? [] : [[0, 1]];
  }

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - rSq;
  const disc = b * b - 4 * a * c;

  // Entire segment misses the circle (or is tangent)
  if (disc <= 1e-12) {
    return [[0, 1]];
  }

  const sqrtDisc = Math.sqrt(disc);
  const tEnter = (-b - sqrtDisc) / (2 * a);
  const tExit = (-b + sqrtDisc) / (2 * a);

  // Segment completely outside
  if (tExit <= 0 || tEnter >= 1) {
    return [[0, 1]];
  }

  // Segment completely inside
  if (tEnter <= 0 && tExit >= 1) {
    return [];
  }

  const result: Array<[number, number]> = [];
  if (tEnter > 0.0001) {
    result.push([0, Math.min(1, tEnter)]);
  }
  if (tExit < 0.9999) {
    result.push([Math.max(0, tExit), 1]);
  }
  return result;
}

/**
 * Thins out tightly clustered points so saved vector JSON stays compact
 * even across hundreds of annotated textbook pages.
 */
export function simplifyStrokePoints(
  points: Point2D[],
  minDist = 0.0018,
  pageAspect = 1.294
): Point2D[] {
  if (points.length <= 2) return points;
  const out: Point2D[] = [points[0]];
  const minDistSq = minDist * minDist;

  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = (curr.y - prev.y) * pageAspect;
    if (dx * dx + dy * dy >= minDistSq) {
      out.push(curr);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function strokeEffectiveRadius(strokeWidth: number): number {
  // Stroke widths are defined against a 1000px reference width
  return Math.max(0.001, strokeWidth / 2000);
}

/**
 * Whole-Stroke Eraser:
 * If the eraser circle touches any part of a stroke, removes the entire stroke.
 */
export function eraseStrokesWhole(
  strokes: StrokeAnnotation[],
  cx: number,
  cy: number,
  eraserRadiusNormalized: number,
  pageAspect = 1.294
): { strokes: StrokeAnnotation[]; changed: boolean } {
  let changed = false;
  const scy = cy * pageAspect;

  const next = strokes.filter((stroke) => {
    const r = eraserRadiusNormalized + strokeEffectiveRadius(stroke.width);
    const rSq = r * r;
    const pts = stroke.points;
    if (pts.length === 0) {
      changed = true;
      return false;
    }
    if (pts.length === 1) {
      const dx = pts[0].x - cx;
      const dy = pts[0].y * pageAspect - scy;
      if (dx * dx + dy * dy <= rSq) {
        changed = true;
        return false;
      }
      return true;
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
      if (dSq <= rSq) {
        changed = true;
        return false;
      }
    }
    return true;
  });

  return { strokes: changed ? next : strokes, changed };
}

function polylineLength(points: Point2D[], pageAspect: number): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = (points[i + 1].y - points[i].y) * pageAspect;
    total += Math.sqrt(dx * dx + dy * dy);
  }
  return total;
}

function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function makeSplitId(baseId: string, index: number, seed: number): string {
  const cleanBase = baseId.replace(/_s\d+.*$/, '').slice(0, 48);
  return `${cleanBase}_s${seed}_${index}`;
}

/**
 * Partial / Precision Eraser:
 * Carves out ONLY the exact segment(s) touched by the eraser circle and splits
 * any remaining untouched portions into clean independent vector strokes.
 */
export function eraseStrokesPartial(
  strokes: StrokeAnnotation[],
  cx: number,
  cy: number,
  eraserRadiusNormalized: number,
  pageAspect = 1.294,
  idSeed = 1
): { strokes: StrokeAnnotation[]; changed: boolean } {
  let changed = false;
  const scy = cy * pageAspect;
  const r = Math.max(0.002, eraserRadiusNormalized);
  const next: StrokeAnnotation[] = [];

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) {
      changed = true;
      continue;
    }

    // Single dot stroke
    if (pts.length === 1) {
      const dx = pts[0].x - cx;
      const dy = pts[0].y * pageAspect - scy;
      const hitR = r + strokeEffectiveRadius(stroke.width);
      if (dx * dx + dy * dy <= hitR * hitR) {
        changed = true;
      } else {
        next.push(stroke);
      }
      continue;
    }

    const pieces: Point2D[][] = [];
    let currentPiece: Point2D[] = [];
    let strokeModified = false;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const keptIntervals = subtractCircleFromSegment(
        a.x,
        a.y * pageAspect,
        b.x,
        b.y * pageAspect,
        cx,
        scy,
        r
      );

      if (keptIntervals.length === 1 && keptIntervals[0][0] === 0 && keptIntervals[0][1] === 1) {
        if (currentPiece.length === 0) {
          currentPiece.push({ x: a.x, y: a.y, ...(a.p !== undefined ? { p: a.p } : {}) });
        }
        currentPiece.push({ x: b.x, y: b.y, ...(b.p !== undefined ? { p: b.p } : {}) });
        continue;
      }

      strokeModified = true;

      for (const [t0, t1] of keptIntervals) {
        const hasP = a.p !== undefined || b.p !== undefined;
        const pA = a.p ?? b.p ?? 0.5;
        const pB = b.p ?? a.p ?? 0.5;
        const startPt: Point2D = {
          x: roundCoord(a.x + (b.x - a.x) * t0),
          y: roundCoord(a.y + (b.y - a.y) * t0),
          ...(hasP ? { p: Math.round((pA + (pB - pA) * t0) * 100) / 100 } : {}),
        };
        const endPt: Point2D = {
          x: roundCoord(a.x + (b.x - a.x) * t1),
          y: roundCoord(a.y + (b.y - a.y) * t1),
          ...(hasP ? { p: Math.round((pA + (pB - pA) * t1) * 100) / 100 } : {}),
        };

        if (t0 === 0 && currentPiece.length > 0) {
          currentPiece.push(endPt);
        } else {
          if (currentPiece.length >= 2) {
            pieces.push(currentPiece);
          }
          currentPiece = [startPt, endPt];
        }

        if (t1 < 1) {
          if (currentPiece.length >= 2) {
            pieces.push(currentPiece);
          }
          currentPiece = [];
        }
      }

      if (keptIntervals.length === 0 && currentPiece.length > 0) {
        if (currentPiece.length >= 2) {
          pieces.push(currentPiece);
        }
        currentPiece = [];
      }
    }

    if (currentPiece.length >= 2) {
      pieces.push(currentPiece);
    }

    if (!strokeModified) {
      next.push(stroke);
    } else {
      changed = true;
      let pieceIndex = 0;
      for (const piece of pieces) {
        if (polylineLength(piece, pageAspect) >= MIN_REMAINING_LENGTH) {
          next.push({
            ...stroke,
            id: pieceIndex === 0 && pieces.length === 1
              ? stroke.id
              : makeSplitId(stroke.id, pieceIndex, idSeed),
            points: piece,
          });
          pieceIndex += 1;
        }
      }
    }
  }

  return { strokes: changed ? next : strokes, changed };
}

/**
 * Allows erasing along a dragged eraser path without skipping over thin strokes
 * when moving a mouse/stylus quickly.
 */
export function applyEraserAlongSegment(
  strokes: StrokeAnnotation[],
  mode: 'stroke' | 'partial',
  ax: number,
  ay: number,
  bx: number,
  by: number,
  eraserRadiusNormalized: number,
  pageAspect = 1.294,
  idSeed = 1
): { strokes: StrokeAnnotation[]; changed: boolean } {
  const dx = bx - ax;
  const dy = (by - ay) * pageAspect;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const step = Math.max(0.004, eraserRadiusNormalized * 0.45);
  const steps = Math.max(1, Math.min(40, Math.ceil(dist / step)));

  let current = strokes;
  let anyChanged = false;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    const res =
      mode === 'stroke'
        ? eraseStrokesWhole(current, x, y, eraserRadiusNormalized, pageAspect)
        : eraseStrokesPartial(current, x, y, eraserRadiusNormalized, pageAspect, idSeed + i);
    if (res.changed) {
      anyChanged = true;
      current = res.strokes;
    }
  }

  return { strokes: current, changed: anyChanged };
}

/**
 * Hit-tests floating typed text notes so the eraser can also remove a text box
 * when in whole-stroke mode if directly touched.
 */
export function findTextNoteAt(
  notes: TextAnnotation[],
  cx: number,
  cy: number,
  radius: number,
  pageAspect = 1.294
): TextAnnotation | null {
  const safeAspect = Number.isFinite(pageAspect) && pageAspect > 0 ? pageAspect : 1.294;
  const radiusY = radius / safeAspect;
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i];
    const charsPerLine = Math.max(8, Math.floor((note.width * 1000) / Math.max(6, note.fontSize * 0.56)));
    const visualLines = note.text
      .split('\n')
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
    const computedH = (visualLines * note.fontSize * 1.45) / (1000 * safeAspect);
    const approxHeight =
      typeof note.height === 'number' && note.height > 0
        ? Math.max(note.height, computedH * 0.8)
        : Math.max(0.03, computedH);
    if (
      cx >= note.x - radius &&
      cx <= note.x + note.width + radius &&
      cy >= note.y - radiusY &&
      cy <= note.y + approxHeight + radiusY
    ) {
      return note;
    }
  }
  return null;
}

/**
 * Smooth quadratic SVG path builder for crisp vector rendering at any zoom level.
 */
export function buildStrokeSvgPath(
  points: Point2D[],
  width: number,
  height: number
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * width;
    const y = points[0].y * height;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.1).toFixed(1)} ${y.toFixed(1)}`;
  }
  let d = `M ${(points[0].x * width).toFixed(1)} ${(points[0].y * height).toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const currX = points[i].x * width;
    const currY = points[i].y * height;
    const nextX = points[i + 1].x * width;
    const nextY = points[i + 1].y * height;
    const midX = (currX + nextX) / 2;
    const midY = (currY + nextY) / 2;
    d += ` Q ${currX.toFixed(1)} ${currY.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${(last.x * width).toFixed(1)} ${(last.y * height).toFixed(1)}`;
  return d;
}

/**
 * Clamps normalized points strictly into [0, 1].
 */
export function clampPoint(p: Point2D): Point2D {
  return {
    x: roundCoord(Math.max(0, Math.min(1, p.x))),
    y: roundCoord(Math.max(0, Math.min(1, p.y))),
    ...(p.p !== undefined ? { p: Math.round(p.p * 100) / 100 } : {}),
  };
}

/**
 * Normalized PDF text span bounding box (all coordinates 0..1 relative to page).
 */
export interface TextBoxNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Optional Snap-to-Text highlighter helper.
 * When Snap-to-Text is enabled, snaps the user's horizontal drag cleanly onto the
 * baseline center and height of overlapping PDF text spans.
 * If the drag hits no text spans (e.g. blank margin or scanned image PDF), returns null
 * so the caller seamlessly preserves the exact freehand stroke.
 */
export function snapHighlighterToTextBounds(
  startPt: Point2D,
  endPt: Point2D,
  textBoxes: TextBoxNorm[],
  pageWidth = 1000,
  pageAspect = 1.294
): { points: Point2D[]; width: number } | null {
  if (textBoxes.length === 0) return null;

  const dragMinX = Math.min(startPt.x, endPt.x);
  const dragMaxX = Math.max(startPt.x, endPt.x);
  const anchorY = (startPt.y + endPt.y) / 2;

  // Match spans whose vertical band contains the highlight centerline
  const hitBoxes = textBoxes.filter((box) => {
    const padY = Math.max(0.006, box.h * 0.45);
    const inY = anchorY >= box.y - padY && anchorY <= box.y + box.h + padY;
    const inX = box.x + box.w >= dragMinX - 0.004 && box.x <= dragMaxX + 0.004;
    return inY && inX && box.h > 0.002;
  });

  if (hitBoxes.length === 0) return null;

  // Average vertical center and median/max height across hit spans on that line
  const avgCenterY =
    hitBoxes.reduce((sum, b) => sum + (b.y + b.h / 2), 0) / hitBoxes.length;
  const maxH = Math.max(...hitBoxes.map((b) => b.h));
  const minLineX = Math.min(...hitBoxes.map((b) => b.x));
  const maxLineX = Math.max(...hitBoxes.map((b) => b.x + b.w));

  const x0 = roundCoord(Math.max(minLineX, Math.min(dragMinX, maxLineX)));
  const x1 = roundCoord(Math.min(maxLineX, Math.max(dragMaxX, minLineX)));
  if (Math.abs(x1 - x0) < 0.003) return null;

  const safeAspect = Number.isFinite(pageAspect) && pageAspect > 0 ? pageAspect : 1.294;
  // Estimate stroke width in 1000px reference space using real page aspect
  const strokeWidth = Math.max(10, Math.min(44, Math.round(maxH * safeAspect * pageWidth * 1.08)));

  return {
    points: [
      { x: x0, y: roundCoord(avgCenterY) },
      { x: x1, y: roundCoord(avgCenterY) },
    ],
    width: strokeWidth,
  };
}
