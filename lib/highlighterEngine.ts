import { rotatePointNorm, unrotatePointNorm, type PageRotation } from './readerView';
import { distToSegmentSq, type TextBoxNorm } from './annotationEngine';
import type { HighlightRect, MarkupStyle, Point2D, StrokeAnnotation } from './types';

export interface TextSpanNorm extends TextBoxNorm {
  str?: string;
}

interface TextLineGroup {
  y: number;
  bottom: number;
  centerY: number;
  height: number;
  spans: TextSpanNorm[];
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function getHighlightDefaultOpacity(style: MarkupStyle): number {
  if (style === 'highlight') return 0.42;
  if (style === 'area') return 0.26;
  return 0.92;
}

export function isLineMarkupStyle(style: MarkupStyle): boolean {
  return (
    style === 'underline' ||
    style === 'doubleUnderline' ||
    style === 'squiggly' ||
    style === 'strikethrough'
  );
}

/**
 * Rotates a normalized axis-aligned rectangle by 0/90/180/270 degrees CW.
 */
export function rotateRectNorm(rect: HighlightRect, rotation: PageRotation): HighlightRect {
  if (rotation === 0) return rect;
  const p1 = rotatePointNorm({ x: rect.x, y: rect.y }, rotation);
  const p2 = rotatePointNorm({ x: rect.x + rect.w, y: rect.y + rect.h }, rotation);
  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  return {
    x: round4(x),
    y: round4(y),
    w: round4(Math.max(0.001, Math.abs(p2.x - p1.x))),
    h: round4(Math.max(0.001, Math.abs(p2.y - p1.y))),
  };
}

/**
 * Inverse-rotates a display-space rectangle back into canonical unrotated PDF page space.
 */
export function unrotateRectNorm(rect: HighlightRect, rotation: PageRotation): HighlightRect {
  if (rotation === 0) return rect;
  const p1 = unrotatePointNorm({ x: rect.x, y: rect.y }, rotation);
  const p2 = unrotatePointNorm({ x: rect.x + rect.w, y: rect.y + rect.h }, rotation);
  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  return {
    x: round4(Math.max(0, Math.min(1, x))),
    y: round4(Math.max(0, Math.min(1, y))),
    w: round4(Math.max(0.001, Math.min(1, Math.abs(p2.x - p1.x)))),
    h: round4(Math.max(0.001, Math.min(1, Math.abs(p2.y - p1.y)))),
  };
}

/**
 * Builds a clean normalized rectangle + polyline points for an Area Box Highlight.
 */
export function buildAreaHighlight(
  startDisplayPt: Point2D,
  endDisplayPt: Point2D,
  rotation: PageRotation = 0
): { rect: HighlightRect; points: Point2D[] } {
  const x0 = Math.max(0, Math.min(startDisplayPt.x, endDisplayPt.x));
  const y0 = Math.max(0, Math.min(startDisplayPt.y, endDisplayPt.y));
  const x1 = Math.min(1, Math.max(startDisplayPt.x, endDisplayPt.x));
  const y1 = Math.min(1, Math.max(startDisplayPt.y, endDisplayPt.y));

  const displayRect: HighlightRect = {
    x: round4(x0),
    y: round4(y0),
    w: round4(Math.max(0.004, x1 - x0)),
    h: round4(Math.max(0.004, y1 - y0)),
  };

  const displayCorners: Point2D[] = [
    { x: displayRect.x, y: displayRect.y },
    { x: round4(displayRect.x + displayRect.w), y: displayRect.y },
    { x: round4(displayRect.x + displayRect.w), y: round4(displayRect.y + displayRect.h) },
    { x: displayRect.x, y: round4(displayRect.y + displayRect.h) },
    { x: displayRect.x, y: displayRect.y },
  ];

  return {
    rect: unrotateRectNorm(displayRect, rotation),
    points:
      rotation === 0
        ? displayCorners
        : displayCorners.map((pt) => unrotatePointNorm(pt, rotation)),
  };
}

/**
 * Groups individual PDF text spans into horizontal reading lines sorted top-to-bottom.
 */
export function groupSpansIntoLines(spans: TextSpanNorm[]): TextLineGroup[] {
  const valid = spans
    .filter((s) => s.w > 0.0005 && s.h > 0.002)
    .map((s) => ({ ...s, centerY: s.y + s.h / 2 }))
    .sort((a, b) => a.centerY - b.centerY || a.x - b.x);

  const lines: TextLineGroup[] = [];
  for (const span of valid) {
    const match = lines.find((line) => {
      const tol = Math.max(0.004, Math.min(line.height, span.h) * 0.6);
      return Math.abs(line.centerY - span.centerY) <= tol;
    });

    if (match) {
      match.spans.push(span);
      match.y = Math.min(match.y, span.y);
      match.bottom = Math.max(match.bottom, span.y + span.h);
      match.height = Math.max(match.height, span.h);
      match.centerY = (match.y + match.bottom) / 2;
    } else {
      lines.push({
        y: span.y,
        bottom: span.y + span.h,
        centerY: span.centerY,
        height: span.h,
        spans: [span],
      });
    }
  }

  for (const line of lines) {
    line.spans.sort((a, b) => a.x - b.x);
  }
  lines.sort((a, b) => a.centerY - b.centerY);
  return lines;
}

/**
 * Estimates which text substring inside a span falls between [selMinX, selMaxX].
 */
function sliceSpanText(span: TextSpanNorm, selMinX: number, selMaxX: number): string {
  const raw = span.str ?? '';
  if (!raw) return '';
  if (span.w <= 0.0005) return raw;
  const fracStart = Math.max(0, Math.min(1, (selMinX - span.x) / span.w));
  const fracEnd = Math.max(0, Math.min(1, (selMaxX - span.x) / span.w));
  if (fracEnd <= 0 || fracStart >= 1) return '';
  const i0 = Math.floor(fracStart * raw.length);
  const i1 = Math.ceil(fracEnd * raw.length);
  return raw.slice(i0, Math.max(i0, i1));
}

/**
 * Acrobat-grade multi-line Snap-to-Text helper.
 * Accepts display-space drag start/end points and PDF text spans (also in display space),
 * and returns canonical unrotated rects, extracted quote text, fallback polyline points
 * (for eraser hit-testing & legacy views), and estimated width.
 */
export function snapMultiLineHighlights(
  startDisplayPt: Point2D,
  endDisplayPt: Point2D,
  spans: TextSpanNorm[],
  rotation: PageRotation = 0,
  pageWidth = 1000,
  pageAspect = 1.294
): { rects: HighlightRect[]; quote: string; width: number; points: Point2D[] } | null {
  if (spans.length === 0) return null;

  const lines = groupSpansIntoLines(spans);
  if (lines.length === 0) return null;

  // Order drag endpoints in natural reading order (top-to-bottom, then left-to-right)
  const dragVertical = Math.abs(endDisplayPt.y - startDisplayPt.y) > 0.014;
  let firstPt = startDisplayPt;
  let lastPt = endDisplayPt;
  if (dragVertical ? endDisplayPt.y < startDisplayPt.y : endDisplayPt.x < startDisplayPt.x) {
    firstPt = endDisplayPt;
    lastPt = startDisplayPt;
  }

  const minY = Math.min(firstPt.y, lastPt.y);
  const maxY = Math.max(firstPt.y, lastPt.y);

  // Determine covered lines
  const coveredLines = lines.filter((line) => {
    const padY = Math.max(0.005, line.height * 0.45);
    return maxY >= line.y - padY && minY <= line.bottom + padY;
  });

  if (coveredLines.length === 0) return null;

  const displayRects: HighlightRect[] = [];
  const quoteLines: string[] = [];
  let maxLineH = 0;

  for (let i = 0; i < coveredLines.length; i++) {
    const line = coveredLines[i];
    const lineMinX = Math.min(...line.spans.map((s) => s.x));
    const lineMaxX = Math.max(...line.spans.map((s) => s.x + s.w));

    let selMinX = lineMinX;
    let selMaxX = lineMaxX;

    if (coveredLines.length === 1) {
      selMinX = Math.max(lineMinX, Math.min(firstPt.x, lastPt.x));
      selMaxX = Math.min(lineMaxX, Math.max(firstPt.x, lastPt.x));
    } else if (i === 0) {
      selMinX = Math.max(lineMinX, Math.min(firstPt.x, lineMaxX));
      selMaxX = lineMaxX;
    } else if (i === coveredLines.length - 1) {
      selMinX = lineMinX;
      selMaxX = Math.min(lineMaxX, Math.max(lastPt.x, lineMinX));
    }

    if (selMaxX - selMinX < 0.004) continue;

    // Pad slightly vertically for comfortable visual framing around ascenders/descenders
    const padV = line.height * 0.1;
    const ry = Math.max(0, line.y - padV);
    const rh = Math.min(1 - ry, line.bottom - line.y + padV * 2);
    displayRects.push({
      x: round4(Math.max(0, selMinX)),
      y: round4(ry),
      w: round4(Math.min(1 - Math.max(0, selMinX), selMaxX - selMinX)),
      h: round4(Math.max(0.004, rh)),
    });
    maxLineH = Math.max(maxLineH, rh);

    const lineText = line.spans
      .filter((s) => s.x + s.w >= selMinX - 0.002 && s.x <= selMaxX + 0.002)
      .map((s) => sliceSpanText(s, selMinX - 0.002, selMaxX + 0.002))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (lineText) quoteLines.push(lineText);
  }

  if (displayRects.length === 0) return null;

  // Build centerline fallback points (used for eraser hit-testing & non-rect fallbacks)
  const displayPoints: Point2D[] = [];
  for (const r of displayRects) {
    const cy = round4(r.y + r.h / 2);
    displayPoints.push({ x: r.x, y: cy });
    displayPoints.push({ x: round4(r.x + r.w), y: cy });
  }

  const strokeWidth = Math.max(10, Math.min(44, Math.round(maxLineH * pageAspect * pageWidth * 1.02)));

  return {
    rects: displayRects.map((r) => unrotateRectNorm(r, rotation)),
    quote: quoteLines.join(' ').trim(),
    width: strokeWidth,
    points:
      rotation === 0
        ? displayPoints
        : displayPoints.map((p) => unrotatePointNorm(p, rotation)),
  };
}

/**
 * Generates a crisp wavy SVG path between (x0, y) and (x1, y) for Acrobat-grade squiggly underlines.
 */
export function buildSquigglyLinePath(
  x0: number,
  x1: number,
  y: number,
  amplitude = 2.2,
  period = 8
): string {
  const startX = Math.min(x0, x1);
  const endX = Math.max(x0, x1);
  const span = endX - startX;
  if (span <= 1) return `M ${startX.toFixed(1)} ${y.toFixed(1)} L ${endX.toFixed(1)} ${y.toFixed(1)}`;
  const half = period / 2;
  let d = `M ${startX.toFixed(1)} ${y.toFixed(1)}`;
  let x = startX;
  let dir = -1;
  while (x < endX) {
    const nextX = Math.min(endX, x + half);
    const ctrlX = x + (nextX - x) / 2;
    const ctrlY = y + dir * amplitude;
    d += ` Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${nextX.toFixed(1)} ${y.toFixed(1)}`;
    x = nextX;
    dir *= -1;
  }
  return d;
}

/**
 * Generates a wavy SVG path along an arbitrary polyline (for freehand squiggly underlines).
 */
export function buildSquigglyPolylinePath(
  points: Point2D[],
  width: number,
  height: number,
  amplitude = 2.2,
  period = 8
): string {
  if (points.length < 2) return '';
  const start = points[0];
  const end = points[points.length - 1];
  const dx = (end.x - start.x) * width;
  const dy = (end.y - start.y) * height;
  const totalLen = Math.hypot(dx, dy);
  if (totalLen <= 2) return '';

  // For near-horizontal strokes, follow exact polyline length smoothly along the baseline
  const x0 = start.x * width;
  const y0 = start.y * height;
  const ux = dx / totalLen;
  const uy = dy / totalLen;
  const nx = -uy;
  const ny = ux;

  const half = period / 2;
  let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)}`;
  let s = 0;
  let dir = -1;
  while (s < totalLen) {
    const nextS = Math.min(totalLen, s + half);
    const midS = s + (nextS - s) / 2;
    const cx = x0 + ux * midS + nx * dir * amplitude;
    const cy = y0 + uy * midS + ny * dir * amplitude;
    const ex = x0 + ux * nextS;
    const ey = y0 + uy * nextS;
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    s = nextS;
    dir *= -1;
  }
  return d;
}

/**
 * Hit-tests existing highlighter annotations (from top-most to bottom-most) in canonical
 * unrotated normalized page coordinates so clicking a highlight opens its editor popover.
 */
export function findHighlighterAt(
  strokes: StrokeAnnotation[],
  pt: Point2D,
  pageAspect = 1.294
): StrokeAnnotation | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (s.tool !== 'highlighter') continue;

    // 1. Rect-based snapped highlights & area boxes
    if (s.rects && s.rects.length > 0) {
      const pad = 0.008;
      for (const r of s.rects) {
        if (
          pt.x >= r.x - pad &&
          pt.x <= r.x + r.w + pad &&
          pt.y >= r.y - pad &&
          pt.y <= r.y + r.h + pad
        ) {
          return s;
        }
      }
      continue;
    }

    // 2. Freehand highlighter stroke polyline
    const pts = s.points;
    if (pts.length === 0) continue;
    const hitR = Math.max(0.012, s.width / 1700);
    const hitRSq = hitR * hitR;
    const py = pt.y * pageAspect;
    if (pts.length === 1) {
      const dx = pts[0].x - pt.x;
      const dy = pts[0].y * pageAspect - py;
      if (dx * dx + dy * dy <= hitRSq) return s;
      continue;
    }
    for (let j = 0; j < pts.length - 1; j++) {
      const dSq = distToSegmentSq(
        pt.x,
        py,
        pts[j].x,
        pts[j].y * pageAspect,
        pts[j + 1].x,
        pts[j + 1].y * pageAspect
      );
      if (dSq <= hitRSq) return s;
    }
  }
  return null;
}

/**
 * Returns the display-space bounding box of a highlighter stroke so floating edit popovers
 * position neatly above or below the mark.
 */
export function getHighlightDisplayBounds(
  stroke: StrokeAnnotation,
  rotation: PageRotation
): HighlightRect {
  if (stroke.rects && stroke.rects.length > 0) {
    const rotRects = stroke.rects.map((r) => rotateRectNorm(r, rotation));
    const minX = Math.min(...rotRects.map((r) => r.x));
    const minY = Math.min(...rotRects.map((r) => r.y));
    const maxX = Math.max(...rotRects.map((r) => r.x + r.w));
    const maxY = Math.max(...rotRects.map((r) => r.y + r.h));
    return { x: minX, y: minY, w: Math.max(0.01, maxX - minX), h: Math.max(0.01, maxY - minY) };
  }

  const pts =
    rotation === 0 ? stroke.points : stroke.points.map((p) => rotatePointNorm(p, rotation));
  if (pts.length === 0) return { x: 0.2, y: 0.2, w: 0.2, h: 0.04 };
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxX = Math.max(...pts.map((p) => p.x));
  const maxY = Math.max(...pts.map((p) => p.y));
  return { x: minX, y: minY, w: Math.max(0.01, maxX - minX), h: Math.max(0.01, maxY - minY) };
}
