import type { Point2D } from './types';

export type ReaderViewMode = 'single' | 'spread' | 'continuous';
export type ReaderTint = 'day' | 'sepia' | 'night';
export type PanSubMode = 'hand' | 'select';
export type ZoomFitMode = 'custom' | 'fitWidth' | 'fitPage';
export type PageRotation = 0 | 90 | 180 | 270;

export interface PdfOutlineNode {
  title: string;
  pageNumber: number | null;
  children: PdfOutlineNode[];
}

export interface JumpHistoryState {
  stack: number[];
  index: number;
}

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4.0;
export const ZOOM_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0] as const;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1.0;
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
  return Math.round(clamped * 100) / 100;
}

export function normalizeRotation(degrees: number): PageRotation {
  const raw = ((Math.round(degrees / 90) * 90) % 360 + 360) % 360;
  if (raw === 90 || raw === 180 || raw === 270) return raw;
  return 0;
}

export function stepZoom(current: number, direction: 'in' | 'out'): number {
  const z = clampZoom(current);
  const delta = z < 1.5 ? 0.15 : z < 2.5 ? 0.25 : 0.5;
  return clampZoom(direction === 'in' ? z + delta : z - delta);
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export function computeTouchDistance(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function computeTouchMidpoint(a: ScreenPoint, b: ScreenPoint): ScreenPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Computes the clamped reader zoom target from a two-finger pinch gesture.
 */
export function computePinchTargetZoom(
  startZoom: number,
  startDistance: number,
  currentDistance: number
): number {
  if (!Number.isFinite(startZoom) || startDistance <= 0 || currentDistance <= 0) {
    return clampZoom(startZoom);
  }
  const ratio = currentDistance / startDistance;
  return clampZoom(startZoom * ratio);
}

/**
 * Computes a smooth clamped reader zoom target for trackpad pinch / Ctrl+wheel events.
 */
export function computeWheelZoomDelta(currentZoom: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampZoom(currentZoom);
  // Clamp extreme wheel spikes while keeping trackpad pinch smooth
  const clampedDelta = Math.max(-120, Math.min(120, deltaY));
  const factor = Math.exp(-clampedDelta * 0.0045);
  return clampZoom(currentZoom * factor);
}

export function computeFitWidthZoom(
  containerWidth: number,
  unscaledPageWidth: number,
  viewMode: ReaderViewMode,
  paddingPx = 48,
  spreadGapPx = 20
): number {
  if (containerWidth <= 0 || unscaledPageWidth <= 0) return 1.0;
  const usable = Math.max(120, containerWidth - paddingPx);
  const totalContent =
    viewMode === 'spread' ? unscaledPageWidth * 2 + spreadGapPx : unscaledPageWidth;
  return clampZoom(usable / totalContent);
}

export function computeFitPageZoom(
  containerWidth: number,
  containerHeight: number,
  unscaledPageWidth: number,
  unscaledPageHeight: number,
  viewMode: ReaderViewMode,
  paddingPx = 48,
  spreadGapPx = 20
): number {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    unscaledPageWidth <= 0 ||
    unscaledPageHeight <= 0
  ) {
    return 1.0;
  }
  const byWidth = computeFitWidthZoom(
    containerWidth,
    unscaledPageWidth,
    viewMode,
    paddingPx,
    spreadGapPx
  );
  const usableHeight = Math.max(120, containerHeight - paddingPx);
  const byHeight = clampZoom(usableHeight / unscaledPageHeight);
  return clampZoom(Math.min(byWidth, byHeight));
}

export function getSpreadPages(
  currentPage: number,
  pageCount: number,
  coverOffset: boolean
): number[] {
  const total = Math.max(1, pageCount);
  const page = Math.max(1, Math.min(total, Math.floor(currentPage)));

  if (total === 1) return [1];
  if (coverOffset) {
    if (page === 1) return [1];
    // Even pages sit on the left, odd pages sit on the right: (2,3), (4,5)...
    const left = page % 2 === 0 ? page : page - 1;
    const right = left + 1;
    return right <= total ? [left, right] : [left];
  }
  // No cover offset: (1,2), (3,4)...
  const left = page % 2 === 1 ? page : page - 1;
  const right = left + 1;
  return right <= total ? [left, right] : [left];
}

export function stepPageByMode(
  currentPage: number,
  pageCount: number,
  direction: 'prev' | 'next',
  viewMode: ReaderViewMode,
  coverOffset: boolean
): number {
  const total = Math.max(1, pageCount);
  const cur = Math.max(1, Math.min(total, Math.floor(currentPage)));
  if (viewMode !== 'spread') {
    return Math.max(1, Math.min(total, cur + (direction === 'next' ? 1 : -1)));
  }
  const spread = getSpreadPages(cur, total, coverOffset);
  if (direction === 'next') {
    return Math.min(total, spread[spread.length - 1] + 1);
  }
  return Math.max(1, spread[0] - 1);
}

/**
 * Computes the scroll position after zooming so the PDF point under (anchorX, anchorY)
 * relative to the scroll viewport stays visually fixed.
 */
export function computeZoomAnchorScroll(params: {
  prevScrollLeft: number;
  prevScrollTop: number;
  prevZoom: number;
  nextZoom: number;
  anchorX: number; // viewport-relative X inside scroll container
  anchorY: number; // viewport-relative Y inside scroll container
}): { scrollLeft: number; scrollTop: number } {
  const { prevScrollLeft, prevScrollTop, prevZoom, nextZoom, anchorX, anchorY } = params;
  if (prevZoom <= 0 || nextZoom <= 0) {
    return { scrollLeft: prevScrollLeft, scrollTop: prevScrollTop };
  }
  const ratio = nextZoom / prevZoom;
  const contentX = prevScrollLeft + anchorX;
  const contentY = prevScrollTop + anchorY;
  return {
    scrollLeft: Math.max(0, Math.round(contentX * ratio - anchorX)),
    scrollTop: Math.max(0, Math.round(contentY * ratio - anchorY)),
  };
}

/**
 * Computes exact viewport scroll coordinates after zoom using the post-zoom origin
 * of the zoom layer in scrollable content space plus an unscaled point offset (uX, uY).
 * Unlike naive scroll scaling, this avoids multiplying blank CSS centering margins by zoomRatio
 * when content crosses the viewport width threshold.
 */
export function computeContentZoomAnchorScroll(params: {
  contentOriginX: number; // layerRect.left - vpRect.left + scrollLeft after zoom commit
  contentOriginY: number; // layerRect.top - vpRect.top + scrollTop after zoom commit
  unscaledPointX: number; // (anchorClientX - prevLayerLeft) / prevZoom
  unscaledPointY: number; // (anchorClientY - prevLayerTop) / prevZoom
  nextZoom: number;
  anchorX: number; // desired viewport-relative X inside scroll container
  anchorY: number; // desired viewport-relative Y inside scroll container
  maxScrollLeft?: number;
  maxScrollTop?: number;
}): { scrollLeft: number; scrollTop: number } {
  const {
    contentOriginX,
    contentOriginY,
    unscaledPointX,
    unscaledPointY,
    nextZoom,
    anchorX,
    anchorY,
    maxScrollLeft = Number.POSITIVE_INFINITY,
    maxScrollTop = Number.POSITIVE_INFINITY,
  } = params;
  if (
    !Number.isFinite(contentOriginX) ||
    !Number.isFinite(contentOriginY) ||
    !Number.isFinite(unscaledPointX) ||
    !Number.isFinite(unscaledPointY) ||
    !Number.isFinite(nextZoom) ||
    nextZoom <= 0 ||
    !Number.isFinite(anchorX) ||
    !Number.isFinite(anchorY)
  ) {
    return { scrollLeft: 0, scrollTop: 0 };
  }
  const rawLeft = Math.round(contentOriginX + unscaledPointX * nextZoom - anchorX);
  const rawTop = Math.round(contentOriginY + unscaledPointY * nextZoom - anchorY);
  const boundLeft = Number.isFinite(maxScrollLeft) ? Math.max(0, maxScrollLeft) : Number.POSITIVE_INFINITY;
  const boundTop = Number.isFinite(maxScrollTop) ? Math.max(0, maxScrollTop) : Number.POSITIVE_INFINITY;
  return {
    scrollLeft: Math.max(0, Math.min(boundLeft, rawLeft)),
    scrollTop: Math.max(0, Math.min(boundTop, rawTop)),
  };
}

/**
 * Computes GPU preview scale and two-finger pan translation during an active pinch gesture.
 */
export function computePinchPreviewTransform(params: {
  startMidX: number;
  startMidY: number;
  curMidX: number;
  curMidY: number;
  startZoom: number;
  nextZoom: number;
}): { scale: number; panDx: number; panDy: number } {
  const { startMidX, startMidY, curMidX, curMidY, startZoom, nextZoom } = params;
  if (!Number.isFinite(startZoom) || startZoom <= 0 || !Number.isFinite(nextZoom) || nextZoom <= 0) {
    return { scale: 1, panDx: 0, panDy: 0 };
  }
  return {
    scale: nextZoom / startZoom,
    panDx: Number.isFinite(curMidX - startMidX) ? curMidX - startMidX : 0,
    panDy: Number.isFinite(curMidY - startMidY) ? curMidY - startMidY : 0,
  };
}

export function createJumpHistory(initialPage: number): JumpHistoryState {
  return { stack: [Math.max(1, Math.floor(initialPage))], index: 0 };
}

export function pushJumpHistory(
  history: JumpHistoryState,
  targetPage: number,
  maxEntries = 50
): JumpHistoryState {
  const page = Math.max(1, Math.floor(targetPage));
  const current = history.stack[history.index];
  if (current === page) return history;
  const nextStack = history.stack.slice(0, history.index + 1);
  nextStack.push(page);
  const trimmed =
    nextStack.length > maxEntries ? nextStack.slice(nextStack.length - maxEntries) : nextStack;
  return { stack: trimmed, index: trimmed.length - 1 };
}

export function getTintFilter(tint: ReaderTint): string {
  switch (tint) {
    case 'sepia':
      return 'sepia(0.28) brightness(0.97) contrast(0.96)';
    case 'night':
      return 'invert(0.91) hue-rotate(180deg) brightness(0.95) contrast(0.94)';
    case 'day':
    default:
      return 'none';
  }
}

export function computeReadingProgress(pageNumber: number, pageCount: number): number {
  const total = Math.max(1, pageCount);
  const page = Math.max(1, Math.min(total, pageNumber));
  if (total === 1) return 100;
  return Math.round(((page - 1) / (total - 1)) * 1000) / 10;
}

/**
 * Exponential decay step for drag-to-pan momentum inertia.
 */
export function stepInertiaVelocity(
  vx: number,
  vy: number,
  dtMs: number
): { vx: number; vy: number; stopped: boolean } {
  const clampedDt = Math.max(1, Math.min(64, dtMs));
  const damping = Math.exp(-clampedDt / 165);
  const nextVx = vx * damping;
  const nextVy = vy * damping;
  const stopped = Math.hypot(nextVx, nextVy) < 0.03;
  return {
    vx: stopped ? 0 : nextVx,
    vy: stopped ? 0 : nextVy,
    stopped,
  };
}

/**
 * Rotates a normalized (0..1, 0..1) annotation point from canonical 0° page space
 * into rotated display space so marks stay locked to the exact word on rotated pages.
 */
export function rotatePointNorm(pt: Point2D, rotation: PageRotation): Point2D {
  switch (rotation) {
    case 90:
      return { ...pt, x: 1 - pt.y, y: pt.x };
    case 180:
      return { ...pt, x: 1 - pt.x, y: 1 - pt.y };
    case 270:
      return { ...pt, x: pt.y, y: 1 - pt.x };
    case 0:
    default:
      return pt;
  }
}

/**
 * Inverse of rotatePointNorm: maps a pointer position in rotated display space
 * back into canonical 0° page space before storing.
 */
export function unrotatePointNorm(pt: Point2D, rotation: PageRotation): Point2D {
  switch (rotation) {
    case 90:
      return { ...pt, x: pt.y, y: 1 - pt.x };
    case 180:
      return { ...pt, x: 1 - pt.x, y: 1 - pt.y };
    case 270:
      return { ...pt, x: 1 - pt.y, y: pt.x };
    case 0:
    default:
      return pt;
  }
}

export interface CleanTapCheckParams {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  movedSlopPx?: number;
  multiTouchOccurred?: boolean;
  now?: number;
  pinchCooldownUntil?: number;
}

/**
 * Returns true only when a pointer gesture finished as a deliberate single-finger tap
 * (no significant drag, no multi-touch pinch involvement, and outside post-pinch cooldown).
 */
export function isCleanSingleTap(params: CleanTapCheckParams): boolean {
  const {
    startX,
    startY,
    endX,
    endY,
    movedSlopPx = 8,
    multiTouchOccurred = false,
    now,
    pinchCooldownUntil = 0,
  } = params;
  if (multiTouchOccurred) return false;
  if (typeof now === 'number' && pinchCooldownUntil > 0 && now < pinchCooldownUntil) {
    return false;
  }
  if (!Number.isFinite(startX) || !Number.isFinite(startY) || !Number.isFinite(endX) || !Number.isFinite(endY)) {
    return false;
  }
  return Math.hypot(endX - startX, endY - startY) <= movedSlopPx;
}

export interface BlankSheetDimensions {
  baseWidth: number;
  baseHeight: number;
  scaledWidth: number;
  scaledHeight: number;
  fitPageHeight: number;
}

/**
 * Computes consistent 100%-zoom and zoomed pixel dimensions for a blank solving sheet,
 * preserving the sheet's saved heightScale aspect ratio so existing ink never distorts.
 */
export function computeBlankSheetDimensions(
  pdfBaseWidth: number,
  heightScale: number,
  zoom: number
): BlankSheetDimensions {
  const safeBaseW =
    Number.isFinite(pdfBaseWidth) && pdfBaseWidth > 0 ? pdfBaseWidth : 612;
  const baseWidth = Math.max(540, Math.min(920, Math.round(safeBaseW)));
  const safeScale =
    Number.isFinite(heightScale) && heightScale >= 1 ? heightScale : 1.5;
  const baseHeight = Math.round(baseWidth * safeScale);
  const clampedZoom = clampZoom(zoom);
  return {
    baseWidth,
    baseHeight,
    scaledWidth: Math.round(baseWidth * clampedZoom),
    scaledHeight: Math.round(baseHeight * clampedZoom),
    // Use 1x height for Fit Page so tall 2x-4x solving sheets stay legible
    fitPageHeight: baseWidth,
  };
}

// ---------------------------------------------------------------------------
// Virtualized Continuous Scrolling Layout Helpers
// ---------------------------------------------------------------------------

export interface UnrotatedPageSize {
  width: number;
  height: number;
}

export const CONTINUOUS_MAX_SAFE_HEIGHT_PX = 16_000_000;

export interface ContinuousLayout {
  pageCount: number;
  gapPx: number;
  totalHeight: number;
  maxWidth: number;
  offsets: number[];
  heights: number[];
  widths: number[];
  exceedsSafeBrowserHeight: boolean;
}

export interface BuildContinuousLayoutParams {
  pageCount: number;
  zoom: number;
  defaultWidth: number;
  defaultHeight: number;
  pageSizes?: Record<number, UnrotatedPageSize> | null;
  getRotation?: (pageNumber: number) => PageRotation;
  gapPx?: number;
}

/**
 * Computes exact virtualized cumulative Y positions for every page 1..pageCount
 * so continuous scrolling spans the entire book regardless of length.
 */
export function buildContinuousLayout(params: BuildContinuousLayoutParams): ContinuousLayout {
  const count = Math.max(1, Math.floor(params.pageCount || 1));
  const zoom = clampZoom(params.zoom);
  const gapPx = Number.isFinite(params.gapPx) && (params.gapPx as number) >= 0 ? Math.round(params.gapPx as number) : 24;
  const fallbackW = Number.isFinite(params.defaultWidth) && params.defaultWidth > 0 ? params.defaultWidth : 612;
  const fallbackH = Number.isFinite(params.defaultHeight) && params.defaultHeight > 0 ? params.defaultHeight : 792;

  const offsets = new Array<number>(count);
  const heights = new Array<number>(count);
  const widths = new Array<number>(count);

  let y = 0;
  let maxWidth = 0;

  for (let i = 0; i < count; i++) {
    const p = i + 1;
    const cached = params.pageSizes?.[p];
    const baseW = cached && cached.width > 0 ? cached.width : fallbackW;
    const baseH = cached && cached.height > 0 ? cached.height : fallbackH;
    const rot = params.getRotation ? params.getRotation(p) : 0;
    const rotated = rot === 90 || rot === 270;
    const effW = Math.max(1, Math.round((rotated ? baseH : baseW) * zoom));
    const effH = Math.max(1, Math.round((rotated ? baseW : baseH) * zoom));

    offsets[i] = y;
    widths[i] = effW;
    heights[i] = effH;
    if (effW > maxWidth) maxWidth = effW;

    y += effH + (i < count - 1 ? gapPx : 0);
  }

  const totalHeight = Math.max(1, y);
  return {
    pageCount: count,
    gapPx,
    totalHeight,
    maxWidth,
    offsets,
    heights,
    widths,
    exceedsSafeBrowserHeight: totalHeight > CONTINUOUS_MAX_SAFE_HEIGHT_PX,
  };
}

/**
 * Ensures the continuous scroll container is wide enough for both the widest PDF page
 * and the active page row including any open left/right margin panels (preventing left-edge clipping).
 */
export function computeContinuousLayerWidth(params: {
  layoutMaxWidth: number;
  activePageWidth: number;
  leftMarginWidth?: number;
  rightMarginWidth?: number;
  rowGapPx?: number;
}): number {
  const gap = Number.isFinite(params.rowGapPx) && (params.rowGapPx as number) >= 0 ? (params.rowGapPx as number) : 16;
  const leftW = Number.isFinite(params.leftMarginWidth) && (params.leftMarginWidth as number) > 0 ? (params.leftMarginWidth as number) : 0;
  const rightW = Number.isFinite(params.rightMarginWidth) && (params.rightMarginWidth as number) > 0 ? (params.rightMarginWidth as number) : 0;
  const activeRowWidth =
    Math.max(0, params.activePageWidth) +
    (leftW > 0 ? leftW + gap : 0) +
    (rightW > 0 ? rightW + gap : 0);
  return Math.max(1, Math.ceil(Math.max(params.layoutMaxWidth, activeRowWidth)));
}

/**
 * Computes the viewport scrollTop for jumping directly to `targetPage` in continuous mode,
 * accounting for top container padding so pages align cleanly at the viewport edge.
 */
export function resolveContinuousScrollTarget(params: {
  layout: ContinuousLayout;
  targetPage: number;
  paddingTopPx?: number;
}): number {
  const clamped = Math.max(1, Math.min(params.layout.pageCount, Math.floor(params.targetPage || 1)));
  if (clamped <= 1) return 0;
  const padTop =
    Number.isFinite(params.paddingTopPx) && (params.paddingTopPx as number) > 0
      ? Math.round(params.paddingTopPx as number)
      : 0;
  const offset = params.layout.offsets[clamped - 1] ?? 0;
  return Math.max(0, padTop + offset);
}

function findPageIndexAtY(offsets: number[], heights: number[], y: number): number {
  const n = offsets.length;
  if (n <= 1) return 0;
  if (y <= 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] + heights[mid] < y) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Returns the bounded range of pages intersecting `[scrollTop - overscanPx, scrollTop + viewportHeight + overscanPx]`.
 * Guarantees flat GPU/canvas memory usage even on 2,000+ page volumes.
 */
export function computeVisibleContinuousRange(params: {
  layout: ContinuousLayout;
  scrollTop: number;
  viewportHeight: number;
  overscanPx?: number;
  maxMountedPages?: number;
}): { startPage: number; endPage: number; pages: number[] } {
  const { layout, scrollTop, viewportHeight } = params;
  const overscanPx = Number.isFinite(params.overscanPx) ? Math.max(0, params.overscanPx as number) : Math.max(600, viewportHeight * 1.25);
  const maxMounted = Number.isFinite(params.maxMountedPages) ? Math.max(3, Math.floor(params.maxMountedPages as number)) : 12;

  const n = layout.pageCount;
  if (n <= 0) return { startPage: 1, endPage: 1, pages: [1] };

  const viewTop = Math.max(0, scrollTop - overscanPx);
  const viewBottom = Math.max(viewTop, scrollTop + Math.max(1, viewportHeight) + overscanPx);

  let startIdx = findPageIndexAtY(layout.offsets, layout.heights, viewTop);
  let endIdx = findPageIndexAtY(layout.offsets, layout.heights, viewBottom);

  if (endIdx < startIdx) endIdx = startIdx;

  // Enforce a hard upper bound on simultaneously mounted canvases centered on the visible viewport
  if (endIdx - startIdx + 1 > maxMounted) {
    const centerY = Math.max(0, scrollTop + Math.max(1, viewportHeight) * 0.5);
    const centerIdx = findPageIndexAtY(layout.offsets, layout.heights, centerY);
    const half = Math.floor(maxMounted / 2);
    startIdx = Math.max(0, centerIdx - half);
    endIdx = Math.min(n - 1, startIdx + maxMounted - 1);
    startIdx = Math.max(0, endIdx - maxMounted + 1);
  }

  const pages: number[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    pages.push(i + 1);
  }
  return {
    startPage: startIdx + 1,
    endPage: endIdx + 1,
    pages,
  };
}

/**
 * Finds the dominant active page number around the viewport focal line (40% down the viewport).
 */
export function findActiveContinuousPage(
  layout: ContinuousLayout,
  scrollTop: number,
  viewportHeight: number
): number {
  const n = layout.pageCount;
  if (n <= 1) return 1;
  const focalY = Math.max(0, scrollTop + Math.max(0, viewportHeight) * 0.4);
  const idx = findPageIndexAtY(layout.offsets, layout.heights, focalY);
  return Math.max(1, Math.min(n, idx + 1));
}

// ---------------------------------------------------------------------------
// Split View Orientation, Ratio Clamping & Resize Helpers
// ---------------------------------------------------------------------------

export type SplitLayoutDirection = 'horizontal' | 'vertical';
export type SplitLayoutMode = 'auto' | SplitLayoutDirection;

export const DEFAULT_SPLIT_RATIO = 0.46;
export const EXPANDED_SPLIT_RATIO = 0.84;

export function resolveSplitLayout(
  mode: SplitLayoutMode,
  containerWidth: number,
  containerHeight: number
): SplitLayoutDirection {
  if (mode === 'horizontal' || mode === 'vertical') return mode;
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 'horizontal';
  if (containerWidth < 860) return 'vertical';
  if (Number.isFinite(containerHeight) && containerHeight > containerWidth * 1.15) return 'vertical';
  return 'horizontal';
}

export function getSplitMinBounds(
  direction: SplitLayoutDirection,
  containerSize: number
): { minPrimaryPx: number; minSecondaryPx: number } {
  const size = Math.max(0, Number.isFinite(containerSize) ? containerSize : 0);
  if (direction === 'vertical') {
    const minPrimary = Math.min(200, Math.round(size * 0.28));
    const minSecondary = Math.min(200, Math.round(size * 0.28));
    return { minPrimaryPx: minPrimary, minSecondaryPx: minSecondary };
  }
  const minPrimary = Math.min(280, Math.round(size * 0.25));
  const minSecondary = Math.min(280, Math.round(size * 0.25));
  return { minPrimaryPx: minPrimary, minSecondaryPx: minSecondary };
}

/**
 * Clamps the split-sheet ratio (fraction of container allocated to the sheet pane)
 * so neither the PDF book nor the solving sheet can ever collapse or overflow.
 */
export function clampSplitRatio(
  rawRatio: number,
  containerSize: number,
  minPrimaryPx: number,
  minSecondaryPx: number,
  dividerPx = 0
): number {
  const safeRatio = Number.isFinite(rawRatio) ? rawRatio : DEFAULT_SPLIT_RATIO;
  if (!Number.isFinite(containerSize) || containerSize <= 10) {
    return Math.max(0.2, Math.min(0.8, safeRatio));
  }
  const usable = Math.max(1, containerSize - Math.max(0, dividerPx));
  const minFrac = Math.max(0.14, Math.min(0.49, minSecondaryPx / usable));
  const maxFrac = Math.min(0.88, Math.max(0.51, 1 - minPrimaryPx / usable));
  const clamped = Math.max(minFrac, Math.min(maxFrac, safeRatio));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Computes the next split ratio directly from the pane's live starting pixel size,
 * preventing snap jumps when dragging right out of Expanded mode.
 */
export function computeSplitDragRatio(params: {
  startClientPos: number;
  curClientPos: number;
  startSheetPx: number;
  containerSize: number;
  minPrimaryPx: number;
  minSecondaryPx: number;
  dividerPx?: number;
}): number {
  const {
    startClientPos,
    curClientPos,
    startSheetPx,
    containerSize,
    minPrimaryPx,
    minSecondaryPx,
    dividerPx = 0,
  } = params;
  const usable = Math.max(1, containerSize - Math.max(0, dividerPx));
  const delta = startClientPos - curClientPos;
  const nextSheetPx = startSheetPx + delta;
  return clampSplitRatio(nextSheetPx / usable, containerSize, minPrimaryPx, minSecondaryPx, dividerPx);
}

/**
 * Computes the canonical Fit-Width zoom for a blank solving sheet inside a Split pane.
 */
export function computeSplitFitZoom(
  paneWidth: number,
  pdfBaseWidth: number,
  paddingPx = 32
): number {
  const dims = computeBlankSheetDimensions(pdfBaseWidth, 1.5, 1);
  return computeFitWidthZoom(paneWidth, dims.baseWidth, 'single', paddingPx);
}
