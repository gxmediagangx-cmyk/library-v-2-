import type { Point2D, SavedPenShape, SavedPenStyle } from './types';

function roundCoord(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/**
 * Smooths raw freehand points using Laplacian averaging passes while keeping
 * exact start and end coordinates (and stylus pressure p) intact.
 * level: 0 = raw, 1 = balanced (1 pass), 2 = smooth (2 passes).
 */
export function smoothPoints(points: Point2D[], level: 0 | 1 | 2): Point2D[] {
  if (level === 0 || points.length <= 2) return points;
  let current = points;
  for (let pass = 0; pass < level; pass++) {
    const next: Point2D[] = [current[0]];
    for (let i = 1; i < current.length - 1; i++) {
      const prev = current[i - 1];
      const curr = current[i];
      const nxt = current[i + 1];
      const pVal =
        curr.p !== undefined
          ? Math.round(
              (((prev.p ?? curr.p) + curr.p * 2 + (nxt.p ?? curr.p)) / 4) * 100
            ) / 100
          : undefined;
      next.push({
        x: roundCoord((prev.x + curr.x * 2 + nxt.x) / 4),
        y: roundCoord((prev.y + curr.y * 2 + nxt.y) / 4),
        ...(pVal !== undefined ? { p: pVal } : {}),
      });
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

export function hasPressureVariation(points: Point2D[]): boolean {
  let min = Infinity;
  let max = -Infinity;
  for (const pt of points) {
    if (typeof pt.p === 'number' && pt.p > 0) {
      if (pt.p < min) min = pt.p;
      if (pt.p > max) max = pt.p;
      if (max - min >= 0.08) return true;
    }
  }
  return false;
}

/**
 * Generates a filled variable-width SVG ribbon path (`M ... L ... Z`) for
 * fountain/calligraphy pens and real stylus pressure strokes.
 * Falls back cleanly to a circle path for single-tap dots.
 */
export function buildPressureRibbonPath(
  points: Point2D[],
  width: number,
  height: number,
  baseStrokePx: number,
  applyFountainTaper = false
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * width;
    const y = points[0].y * height;
    const pFactor = points[0].p !== undefined ? 0.55 + points[0].p * 0.9 : 1;
    const r = Math.max(0.8, (baseStrokePx * pFactor) / 2);
    return `M ${(x - r).toFixed(1)} ${y.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(x + r).toFixed(1)} ${y.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(x - r).toFixed(1)} ${y.toFixed(1)} Z`;
  }

  const useRealPressure = hasPressureVariation(points);
  const leftSide: Array<{ x: number; y: number }> = [];
  const rightSide: Array<{ x: number; y: number }> = [];
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const curr = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];

    const tx = (next.x - prev.x) * width;
    const ty = (next.y - prev.y) * height;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    // Combine real stylus pressure with natural fountain pen tip tapering
    let radiusFactor = 1.0;
    if (useRealPressure) {
      const p = typeof curr.p === 'number' && curr.p > 0 ? curr.p : 0.5;
      radiusFactor = 0.35 + p * 1.15;
    } else if (applyFountainTaper) {
      const t = i / (n - 1);
      // Slight calligraphic speed/angle feel + gentle entry/exit taper
      const taper = Math.min(1, t * 6, (1 - t) * 6);
      const angleWeight = 0.72 + 0.42 * Math.abs(Math.sin(Math.atan2(ty, tx) - Math.PI / 4));
      radiusFactor = Math.max(0.28, (0.45 + taper * 0.55) * angleWeight);
    }

    const halfW = Math.max(0.55, (baseStrokePx * radiusFactor) / 2);
    const cx = curr.x * width;
    const cy = curr.y * height;

    leftSide.push({ x: cx + nx * halfW, y: cy + ny * halfW });
    rightSide.push({ x: cx - nx * halfW, y: cy - ny * halfW });
  }

  let d = `M ${leftSide[0].x.toFixed(1)} ${leftSide[0].y.toFixed(1)}`;
  for (let i = 1; i < leftSide.length; i++) {
    d += ` L ${leftSide[i].x.toFixed(1)} ${leftSide[i].y.toFixed(1)}`;
  }
  for (let i = rightSide.length - 1; i >= 0; i--) {
    d += ` L ${rightSide[i].x.toFixed(1)} ${rightSide[i].y.toFixed(1)}`;
  }
  d += ' Z';
  return d;
}

/**
 * Returns true when a hand-drawn stroke is close enough to a straight segment
 * to cleanly snap when the user holds still at the end.
 */
export function isStrokeStraightLineCandidate(
  points: Point2D[],
  pageAspect = 1.294,
  maxDeviationRatio = 0.065
): boolean {
  if (points.length < 3) return false;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = (end.y - start.y) * pageAspect;
  const chordLen = Math.hypot(dx, dy);
  if (chordLen < 0.03) return false;

  let maxDev = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const px = points[i].x - start.x;
    const py = (points[i].y - start.y) * pageAspect;
    const cross = Math.abs(px * dy - py * dx);
    const dist = cross / chordLen;
    if (dist > maxDev) maxDev = dist;
  }
  return maxDev <= chordLen * maxDeviationRatio;
}

/**
 * Locks a line endpoint to the nearest 45-degree increment when holding Shift.
 */
export function snapAnglePoint(
  start: Point2D,
  end: Point2D,
  pageAspect = 1.294
): Point2D {
  const dx = end.x - start.x;
  const dy = (end.y - start.y) * pageAspect;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-6) return end;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const nx = start.x + Math.cos(snapped) * len;
  const ny = start.y + (Math.sin(snapped) * len) / pageAspect;
  return {
    x: roundCoord(Math.max(0, Math.min(1, nx))),
    y: roundCoord(Math.max(0, Math.min(1, ny))),
  };
}

/**
 * Generates clean polyline points for any Pen shape tool so both rendering AND
 * whole/partial erasing work uniformly across lines, arrows, rectangles, and ellipses.
 */
export function buildShapePoints(
  shape: SavedPenShape,
  start: Point2D,
  rawEnd: Point2D,
  shiftLock: boolean,
  pageAspect = 1.294
): Point2D[] {
  if (shape === 'line' || shape === 'arrow' || shape === 'doubleArrow') {
    const end = shiftLock ? snapAnglePoint(start, rawEnd, pageAspect) : rawEnd;
    return [
      { x: roundCoord(start.x), y: roundCoord(start.y) },
      { x: roundCoord(end.x), y: roundCoord(end.y) },
    ];
  }

  let endX = rawEnd.x;
  let endY = rawEnd.y;
  if (shiftLock) {
    const dx = rawEnd.x - start.x;
    const dy = (rawEnd.y - start.y) * pageAspect;
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    endX = start.x + Math.sign(dx || 1) * size;
    endY = start.y + (Math.sign(dy || 1) * size) / pageAspect;
  }

  const x0 = Math.max(0, Math.min(1, Math.min(start.x, endX)));
  const x1 = Math.max(0, Math.min(1, Math.max(start.x, endX)));
  const y0 = Math.max(0, Math.min(1, Math.min(start.y, endY)));
  const y1 = Math.max(0, Math.min(1, Math.max(start.y, endY)));

  if (shape === 'rect') {
    return [
      { x: roundCoord(x0), y: roundCoord(y0) },
      { x: roundCoord(x1), y: roundCoord(y0) },
      { x: roundCoord(x1), y: roundCoord(y1) },
      { x: roundCoord(x0), y: roundCoord(y1) },
      { x: roundCoord(x0), y: roundCoord(y0) },
    ];
  }

  // ellipse: smooth 40-segment closed polyline
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const segments = 40;
  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push({
      x: roundCoord(Math.max(0, Math.min(1, cx + Math.cos(theta) * rx))),
      y: roundCoord(Math.max(0, Math.min(1, cy + Math.sin(theta) * ry))),
    });
  }
  return pts;
}

/**
 * Generates crisp proportional SVG arrowhead paths for arrow & doubleArrow shapes.
 */
export function buildArrowHeadPaths(
  points: Point2D[],
  width: number,
  height: number,
  strokePx: number,
  doubleEnded: boolean
): string[] {
  if (points.length < 2) return [];
  const headLen = Math.max(9, strokePx * 3.8);
  const spread = Math.PI / 6; // 30°

  const makeHead = (tip: Point2D, tail: Point2D): string => {
    const tx = tip.x * width;
    const ty = tip.y * height;
    const ax = tail.x * width;
    const ay = tail.y * height;
    const angle = Math.atan2(ty - ay, tx - ax);
    const x1 = tx - headLen * Math.cos(angle - spread);
    const y1 = ty - headLen * Math.sin(angle - spread);
    const x2 = tx - headLen * Math.cos(angle + spread);
    const y2 = ty - headLen * Math.sin(angle + spread);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const paths = [makeHead(points[points.length - 1], points[points.length - 2])];
  if (doubleEnded) {
    paths.push(makeHead(points[0], points[1]));
  }
  return paths;
}

/**
 * Maps pen style to SVG stroke-dasharray scaled proportionally to stroke width.
 */
export function getStrokeDashArray(
  penStyle: SavedPenStyle | undefined,
  strokePx: number
): string | undefined {
  if (penStyle === 'dashed') {
    const dash = Math.max(6, strokePx * 2.8);
    const gap = Math.max(4, strokePx * 1.9);
    return `${dash.toFixed(1)} ${gap.toFixed(1)}`;
  }
  if (penStyle === 'dotted') {
    const gap = Math.max(4, strokePx * 2.2);
    return `0.1 ${gap.toFixed(1)}`;
  }
  return undefined;
}
