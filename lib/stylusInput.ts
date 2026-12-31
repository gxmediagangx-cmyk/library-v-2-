export type KnownPointerType = 'pen' | 'touch' | 'mouse' | string;

export interface PointerDecision {
  allowAnnotate: boolean;
  shouldTouchPan: boolean;
}

/**
 * Pure input-routing decision for Stylus-Only (palm / finger rejection) mode.
 *
 * - 'pen': always allowed to annotate (Apple Pencil, Samsung S Pen, tablet stylus, etc.)
 * - 'mouse': always untouched — desktop mice/trackpads always work normally
 * - 'touch': blocked from annotating when stylusOnly is true; routed to smooth page panning instead
 */
export function evaluatePointerInput(
  pointerType: KnownPointerType | undefined | null,
  stylusOnly: boolean | undefined,
  toolIsPan = false
): PointerDecision {
  if (toolIsPan) {
    return { allowAnnotate: false, shouldTouchPan: true };
  }

  const normalized = typeof pointerType === 'string' ? pointerType.toLowerCase() : '';

  if (stylusOnly && normalized === 'touch') {
    return { allowAnnotate: false, shouldTouchPan: true };
  }

  return { allowAnnotate: true, shouldTouchPan: false };
}

export function shouldAllowAnnotationPointer(
  pointerType: KnownPointerType | undefined | null,
  stylusOnly: boolean | undefined
): boolean {
  if (!stylusOnly) return true;
  const normalized = typeof pointerType === 'string' ? pointerType.toLowerCase() : '';
  return normalized !== 'touch';
}

/**
 * Records pointer pressure only for genuine stylus/pen input with positive pressure,
 * ignoring synthetic default values (e.g., 0.5) reported by mice and trackpads.
 */
export function resolveStylusPressure(
  pointerType: KnownPointerType | undefined | null,
  pressure: number | undefined | null
): number | undefined {
  const normalized = typeof pointerType === 'string' ? pointerType.toLowerCase() : '';
  if (normalized !== 'pen') return undefined;
  if (typeof pressure !== 'number' || !Number.isFinite(pressure) || pressure <= 0) return undefined;
  return pressure;
}
