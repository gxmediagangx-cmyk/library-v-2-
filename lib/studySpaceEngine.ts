import type {
  ExtraStudyPage,
  PaperStyle,
  ScratchpadData,
  ScratchpadSheet,
  StickySheetAnnotation,
  TextAlignMode,
  TextAnnotation,
  TextBackgroundStyle,
  TextFontFamily,
} from './types';
import { generateId } from './format';

export interface TextStyleDefaults {
  color: string;
  cardColor: string;
  fontSize: number;
  fontFamily: TextFontFamily;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  underline: boolean;
  textAlign: TextAlignMode;
  background: TextBackgroundStyle;
}

export const TEXT_INK_COLORS = [
  '#1B1917', // Espresso Ink
  '#1B3A32', // Archival Forest
  '#6E2B2A', // Oxblood Red
  '#1E3A5F', // Fountain Blue
  '#8C6D3F', // Antique Brass
  '#4A2D54', // Royal Plum
  '#55524C', // Slate Graphite
  '#FAF8F4', // Chalk White
] as const;

export const STICKY_CARD_COLORS = [
  '#FAF3DE', // Warm Cream
  '#EEF5EE', // Soft Sage
  '#EDF3F9', // Powder Mist
  '#F9ECEC', // Dusty Blush
  '#F3EFF9', // Pale Lavender
  '#F6F1E6', // Parchment
] as const;

export const PIN_COLORS = ['#8C6D3F', '#6E2B2A', '#1B3A32', '#1E3A5F'] as const;

export const TEXT_SIZE_PRESETS = [
  { label: 'XS', size: 13 },
  { label: 'S', size: 16 },
  { label: 'M', size: 20 },
  { label: 'L', size: 26 },
  { label: 'XL', size: 34 },
] as const;

export const PAPER_STYLE_OPTIONS: ReadonlyArray<{
  id: PaperStyle;
  label: string;
}> = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'dotted', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
] as const;

export const DEFAULT_TEXT_STYLE: TextStyleDefaults = {
  color: '#1B1917',
  cardColor: '#FAF3DE',
  fontSize: 18,
  fontFamily: 'serif',
  fontWeight: 'normal',
  fontStyle: 'normal',
  underline: false,
  textAlign: 'left',
  background: 'paper',
};

export function getFontFamilyClass(family?: TextFontFamily): string {
  if (family === 'sans') return 'font-sans';
  if (family === 'mono') return 'font-mono';
  return 'font-serif';
}

export function getNextNoteZIndex(notes: ReadonlyArray<TextAnnotation>): number {
  let max = 0;
  for (const n of notes) {
    if (typeof n.zIndex === 'number' && n.zIndex > max) max = n.zIndex;
  }
  return max + 1;
}

export function toggleLinePrefix(text: string, kind: 'bullet' | 'check'): string {
  const prefix = kind === 'bullet' ? '• ' : '☐ ';
  const lines = text.split('\n');
  const allHavePrefix = lines.every((line) => line.startsWith(prefix));
  return lines
    .map((line) => {
      if (allHavePrefix) return line.slice(prefix.length);
      if (kind === 'bullet' && line.startsWith('☐ ')) return `• ${line.slice(2)}`;
      if (kind === 'check' && line.startsWith('• ')) return `☐ ${line.slice(2)}`;
      return line.startsWith(prefix) ? line : `${prefix}${line}`;
    })
    .join('\n');
}

export function createRichTextNote(
  x: number,
  y: number,
  style: TextStyleDefaults,
  zIndex = 1
): TextAnnotation {
  const now = Date.now();
  return {
    id: generateId('txt'),
    x: Math.max(0, Math.min(0.86, x)),
    y: Math.max(0, Math.min(0.88, y)),
    width: 0.3,
    text: '',
    color: style.color,
    cardColor: style.cardColor,
    fontSize: style.fontSize,
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    underline: style.underline,
    textAlign: style.textAlign,
    background: style.background,
    zIndex,
    createdAt: now,
    updatedAt: now,
  };
}

export function duplicateTextNote(
  note: TextAnnotation,
  zIndex: number
): TextAnnotation {
  const now = Date.now();
  return {
    ...note,
    id: generateId('txt'),
    x: Math.min(0.88, note.x + 0.03),
    y: Math.min(0.9, note.y + 0.03),
    zIndex,
    createdAt: now,
    updatedAt: now,
  };
}

export function createStickySheet(
  x: number,
  y: number,
  indexNumber: number,
  color: string = PIN_COLORS[0],
  paperStyle: PaperStyle = 'lined'
): StickySheetAnnotation {
  const now = Date.now();
  return {
    id: generateId('stk'),
    x: Math.max(0.03, Math.min(0.92, x)),
    y: Math.max(0.03, Math.min(0.92, y)),
    label: `Pin ${indexNumber} note`,
    color,
    paperStyle,
    width: 340,
    height: 300,
    collapsed: false,
    strokes: [],
    textNotes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createExtraStudyPage(
  indexNumber: number,
  paperStyle: PaperStyle = 'lined'
): ExtraStudyPage {
  const now = Date.now();
  return {
    id: generateId('exp'),
    title: `Study Sheet ${indexNumber}`,
    paperStyle,
    strokes: [],
    textNotes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createScratchpadSheet(
  indexNumber: number,
  paperStyle: PaperStyle = 'lined',
  heightScale = 1.5
): ScratchpadSheet {
  const now = Date.now();
  return {
    id: generateId('sps'),
    title: `Q${indexNumber}`,
    paperStyle,
    heightScale,
    strokes: [],
    textNotes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeScratchpadSheets(pad: ScratchpadData): ScratchpadSheet[] {
  if (Array.isArray(pad.sheets) && pad.sheets.length > 0) {
    return pad.sheets;
  }
  return [
    {
      id: 'sps_default_1',
      title: 'Q1',
      paperStyle: pad.paperStyle || 'lined',
      heightScale: pad.heightScale || 1.5,
      strokes: Array.isArray(pad.strokes) ? pad.strokes : [],
      textNotes: Array.isArray(pad.textNotes) ? pad.textNotes : [],
      createdAt: pad.updatedAt || 0,
      updatedAt: pad.updatedAt || 0,
    },
  ];
}

function roundNorm(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
}

export interface SheetHeightShrinkAnalysis {
  isShrink: boolean;
  prevScale: number;
  nextScale: number;
  ratio: number;
  affectedCount: number;
  wouldClampCount: number;
}

/**
 * Inspects whether reducing a sheet's height multiplier (e.g. 4x -> 1x) would
 * clamp or flatten existing strokes, highlight rects, or text notes into the bottom edge.
 */
export function analyzeSheetHeightShrink(
  strokes: ReadonlyArray<{
    points: ReadonlyArray<{ y: number }>;
    rects?: ReadonlyArray<{ y: number; h: number }>;
  }>,
  textNotes: ReadonlyArray<{ y: number; height?: number }>,
  currentHeightScale: number | undefined,
  nextHeightScale: number
): SheetHeightShrinkAnalysis {
  const prevScale = Math.max(1, Math.min(4, Number(currentHeightScale) || 1.5));
  const nextScale = Math.max(1, Math.min(4, Number(nextHeightScale) || 1));
  const ratio = prevScale / nextScale;
  if (nextScale >= prevScale) {
    return { isShrink: false, prevScale, nextScale, ratio, affectedCount: 0, wouldClampCount: 0 };
  }

  let affectedCount = 0;
  let wouldClampCount = 0;

  for (const s of strokes) {
    const touchesLower = s.points.some((p) => p.y * ratio > 0.995) ||
      Boolean(s.rects?.some((r) => (r.y + r.h) * ratio > 0.995));
    if (touchesLower) {
      affectedCount += 1;
      wouldClampCount += 1;
    } else if (s.points.some((p) => p.y * ratio > 0.85)) {
      affectedCount += 1;
    }
  }

  for (const n of textNotes) {
    const bottom = n.y + (typeof n.height === 'number' ? n.height : 0.04);
    if (bottom * ratio > 0.995) {
      affectedCount += 1;
      wouldClampCount += 1;
    } else if (bottom * ratio > 0.85) {
      affectedCount += 1;
    }
  }

  return { isShrink: true, prevScale, nextScale, ratio, affectedCount, wouldClampCount };
}

/**
 * Rescales normalized Y coordinates when changing a scratchpad sheet's tall length (1x–4x)
 * so existing handwriting and typed notes stay anchored in place instead of stretching vertically.
 */
export function rescaleScratchpadSheetHeight(
  sheet: ScratchpadSheet,
  nextHeightScale: number
): ScratchpadSheet {
  const safePrev = Math.max(1, Math.min(4, sheet.heightScale || 1.5));
  const safeNext = Math.max(1, Math.min(4, nextHeightScale));
  if (safePrev === safeNext) return { ...sheet, heightScale: safeNext };

  const ratio = safePrev / safeNext;
  return {
    ...sheet,
    heightScale: safeNext,
    strokes: sheet.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((pt) => ({
        ...pt,
        y: roundNorm(pt.y * ratio),
      })),
      ...(stroke.rects
        ? {
            rects: stroke.rects.map((r) => ({
              ...r,
              y: roundNorm(r.y * ratio),
              h: roundNorm(r.h * ratio),
            })),
          }
        : {}),
    })),
    textNotes: sheet.textNotes.map((note) => ({
      ...note,
      y: roundNorm(note.y * ratio),
      ...(typeof note.height === 'number'
        ? { height: roundNorm(note.height * ratio) }
        : {}),
    })),
    updatedAt: Date.now(),
  };
}

/**
 * Generates crisp pure-CSS paper backgrounds for Blank / Lined / Dotted / Grid study paper.
 * Always renders crisp white paper so handwriting and ink notes stay readable even in Dark Mode.
 */
export function getPaperBackgroundStyle(
  paperStyle: PaperStyle,
  _darkMode = false,
  zoom = 1
): React.CSSProperties {
  void _darkMode;
  const z = Number.isFinite(zoom) && zoom > 0 ? Math.max(0.25, Math.min(6, zoom)) : 1;
  const baseBg = '#FFFFFF';
  const lineColor = 'rgba(110, 102, 90, 0.22)';
  const dotColor = 'rgba(98, 90, 78, 0.30)';
  const lineStroke = Math.max(0.75, Math.min(2, z));

  if (paperStyle === 'lined') {
    const step = Math.round(28 * z * 100) / 100;
    const stop = Math.round(Math.max(1, step - lineStroke) * 100) / 100;
    return {
      backgroundColor: baseBg,
      backgroundImage: `linear-gradient(to bottom, transparent ${stop}px, ${lineColor} ${step}px)`,
      backgroundSize: `100% ${step}px`,
    };
  }
  if (paperStyle === 'dotted') {
    const step = Math.round(20 * z * 100) / 100;
    const dotRadius = Math.round(Math.max(0.75, 1 * z) * 100) / 100;
    return {
      backgroundColor: baseBg,
      backgroundImage: `radial-gradient(${dotColor} ${dotRadius}px, transparent ${dotRadius}px)`,
      backgroundSize: `${step}px ${step}px`,
    };
  }
  if (paperStyle === 'grid') {
    const step = Math.round(22 * z * 100) / 100;
    const stroke = Math.round(lineStroke * 100) / 100;
    return {
      backgroundColor: baseBg,
      backgroundImage: `linear-gradient(to right, ${lineColor} ${stroke}px, transparent ${stroke}px), linear-gradient(to bottom, ${lineColor} ${stroke}px, transparent ${stroke}px)`,
      backgroundSize: `${step}px ${step}px`,
    };
  }
  return { backgroundColor: baseBg };
}

export interface StickyPanelLayout {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Computes pixel coordinates and clamped dimensions so an expanded sticky note sheet
 * always fits comfortably inside an overflow-hidden stage (even near edges, on tablets,
 * or on rotated landscape/portrait pages).
 */
export function computeStickyPanelLayout(params: {
  pinX: number;
  pinY: number;
  desiredWidth: number;
  desiredHeight: number;
  stageWidth: number;
  stageHeight: number;
  margin?: number;
}): StickyPanelLayout {
  const margin = params.margin ?? 10;
  const sw = Math.max(180, params.stageWidth);
  const sh = Math.max(180, params.stageHeight);

  const width = Math.round(Math.min(Math.max(200, params.desiredWidth), Math.max(160, sw - margin * 2)));
  const height = Math.round(Math.min(Math.max(160, params.desiredHeight), Math.max(140, sh - margin * 2)));

  const px = Math.max(0, Math.min(1, params.pinX)) * sw;
  const py = Math.max(0, Math.min(1, params.pinY)) * sh;
  const gap = 16;

  // Prefer opening to the right of the pin, flipping left if it would overflow
  let left = params.pinX > 0.62 ? px - width - gap : px + gap;
  if (left + width > sw - margin) {
    left = px - width - gap;
  }
  if (left < margin) {
    left = Math.max(margin, sw - width - margin);
  }
  left = Math.round(Math.max(margin, Math.min(Math.max(margin, sw - width - margin), left)));

  // Prefer opening slightly below the pin, flipping above if it would clip the bottom
  let top = py + gap;
  if (top + height > sh - margin) {
    top = py - height - gap;
  }
  top = Math.round(Math.max(margin, Math.min(Math.max(margin, sh - height - margin), top)));

  return { left, top, width, height };
}

export interface ClampedPopoverPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Computes fixed-position popover coordinates that stay strictly inside the viewport
 * on narrow and short screens, flipping above the anchor when space below is tight.
 */
export function computeClampedPopoverPosition(params: {
  anchorTop: number;
  anchorBottom: number;
  anchorLeft: number;
  anchorRight: number;
  preferredWidth: number;
  preferredHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
  gap?: number;
  align?: 'left' | 'right';
}): ClampedPopoverPosition {
  const margin = params.margin ?? 12;
  const gap = params.gap ?? 8;
  const vw = Math.max(160, params.viewportWidth);
  const vh = Math.max(160, params.viewportHeight);
  const width = Math.round(Math.min(params.preferredWidth, Math.max(140, vw - margin * 2)));

  const rawLeft =
    params.align === 'right' ? params.anchorRight - width : params.anchorLeft;
  const maxLeft = Math.max(margin, vw - width - margin);
  const left = Math.round(Math.max(margin, Math.min(maxLeft, rawLeft)));

  const maxViewportHeight = Math.max(120, vh - margin * 2);
  const desiredHeight = Math.min(params.preferredHeight, maxViewportHeight);
  const spaceBelow = vh - margin - (params.anchorBottom + gap);
  const spaceAbove = params.anchorTop - gap - margin;

  let top: number;
  let maxHeight: number;
  if (spaceBelow >= desiredHeight || spaceBelow >= spaceAbove) {
    top = Math.max(margin, params.anchorBottom + gap);
    maxHeight = Math.max(120, Math.min(maxViewportHeight, vh - margin - top));
  } else {
    const usedHeight = Math.max(120, Math.min(desiredHeight, spaceAbove));
    top = Math.max(margin, params.anchorTop - gap - usedHeight);
    maxHeight = Math.max(120, Math.min(maxViewportHeight, params.anchorTop - gap - top));
  }

  return {
    top: Math.round(top),
    left,
    width,
    maxHeight: Math.round(maxHeight),
  };
}

/**
 * Chooses which margin a callout pin attaches to from its visible horizontal
 * fraction (0..1 in display space, after page rotation), so rotated PDF pages
 * always open the margin on the visually matching side.
 */
export function resolveCalloutDropSide(displayX: number): 'left' | 'right' {
  if (!Number.isFinite(displayX)) return 'right';
  return displayX < 0.5 ? 'left' : 'right';
}

