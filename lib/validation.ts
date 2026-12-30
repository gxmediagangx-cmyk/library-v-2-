import type {
  BookKind,
  BookScope,
  CalloutLink,
  ExtraStudyPage,
  MarginSheetData,
  NotebookMeta,
  PageMarginsData,
  PaperColor,
  PaperSpacing,
  PaperStyle,
  ScratchpadData,
  SheetOrientation,
  SolvingSheetRecord,
  SolvingSheetSourceKind,
  StickySheetAnnotation,
  StrokeAnnotation,
  TextAlignMode,
  TextAnnotation,
  TextBackgroundStyle,
  TextFontFamily,
} from './types';

// Validation constants synchronized with firebase-blueprint.json and firestore.rules
export const VALIDATION_LIMITS = {
  maxIdLength: 128,
  maxTitleBytes: 1600,
  maxBookTitleBytes: 2400,
  maxDescriptionBytes: 16000,
  maxSummaryBytes: 80000,
  maxPageNoteBytes: 200000,
  maxTextNoteBytes: 16000,
  maxStickyLabelBytes: 400,
  maxStrokesPerPage: 2000,
  maxPointsPerStroke: 2000,
  maxFirestoreDocBytes: 950_000,
  maxTextNotesPerPage: 500,
  maxStickySheetsPerPage: 100,
  maxCalloutsPerPage: 200,
  maxExtraPagesPerPage: 30,
  maxSheetTitleBytes: 1200,
  maxSheetsPerQuery: 500,
  maxBookmarksPerBook: 5000,
} as const;

export const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

const encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

export function estimatePayloadBytes(value: unknown): number {
  try {
    return utf8ByteLength(JSON.stringify(value));
  } catch {
    return 0;
  }
}

/**
 * Truncates a string safely at a UTF-8 byte boundary without breaking surrogate pairs.
 */
export function truncateUtf8(value: string, maxBytes: number): string {
  if (utf8ByteLength(value) <= maxBytes) return value;
  let result = '';
  let bytes = 0;
  for (const ch of value) {
    const chBytes = utf8ByteLength(ch);
    if (bytes + chBytes > maxBytes) break;
    result += ch;
    bytes += chBytes;
  }
  return result;
}

export function sanitizeId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, VALIDATION_LIMITS.maxIdLength);
  return cleaned || 'item_1';
}

export function isValidScope(value: string): value is BookScope {
  return value === 'subject' || value === 'unit' || value === 'lesson';
}

const VALID_PEN_STYLES = new Set(['ballpoint', 'fountain', 'pencil', 'dashed', 'dotted']);
const VALID_PEN_SHAPES = new Set(['line', 'arrow', 'doubleArrow', 'rect', 'ellipse']);
const VALID_MARKUP_STYLES = new Set([
  'highlight',
  'underline',
  'doubleUnderline',
  'squiggly',
  'strikethrough',
  'area',
]);
const VALID_HIGHLIGHT_TAGS = new Set(['key', 'exam', 'question', 'quote', 'review']);

/**
 * Splits a continuous freehand stroke exceeding `maxPoints` into connected segments
 * with a 1-point overlap so long drawings are never silently chopped mid-line.
 */
export function splitOversizedStroke(
  stroke: StrokeAnnotation,
  maxPoints = VALIDATION_LIMITS.maxPointsPerStroke
): StrokeAnnotation[] {
  const limit = Math.max(2, Math.floor(maxPoints));
  if (stroke.shape || stroke.points.length <= limit) {
    return [stroke];
  }
  const chunks: StrokeAnnotation[] = [];
  const step = limit - 1; // keep 1-point overlap for seamless rendering
  let start = 0;
  let partIdx = 0;
  while (start < stroke.points.length) {
    const end = Math.min(stroke.points.length, start + limit);
    const slice = stroke.points.slice(start, end);
    const partId =
      partIdx === 0 ? stroke.id : sanitizeId(`${stroke.id.slice(0, 110)}_p${partIdx}`);
    chunks.push({
      ...stroke,
      id: partId,
      points: slice,
    });
    if (end >= stroke.points.length) break;
    start += step;
    partIdx += 1;
  }
  return chunks;
}

export function sanitizeStrokes(strokes: StrokeAnnotation[]): StrokeAnnotation[] {
  const expanded: StrokeAnnotation[] = [];
  for (const s of strokes) {
    const parts = splitOversizedStroke(s, VALIDATION_LIMITS.maxPointsPerStroke);
    for (const part of parts) {
      expanded.push(part);
    }
  }
  return expanded
    .slice(-VALIDATION_LIMITS.maxStrokesPerPage)
    .map((s): StrokeAnnotation => {
      const cleaned: StrokeAnnotation = {
        id: sanitizeId(s.id),
        tool: s.tool === 'highlighter' ? 'highlighter' : 'pen',
        color: String(s.color || '#0F172A').slice(0, 32),
        width: Math.max(0.5, Math.min(80, Number(s.width) || 2.5)),
        opacity: Math.max(0.05, Math.min(1, Number(s.opacity) || 1)),
        points: s.points.slice(0, VALIDATION_LIMITS.maxPointsPerStroke).map((pt) => {
          const base = {
            x: Math.round(Math.max(0, Math.min(1, Number(pt.x) || 0)) * 10000) / 10000,
            y: Math.round(Math.max(0, Math.min(1, Number(pt.y) || 0)) * 10000) / 10000,
          };
          if (typeof pt.p === 'number' && Number.isFinite(pt.p) && pt.p > 0) {
            return {
              ...base,
              p: Math.round(Math.max(0.01, Math.min(1, pt.p)) * 100) / 100,
            };
          }
          return base;
        }),
        createdAt: Number(s.createdAt) || Date.now(),
      };
      if (s.penStyle && VALID_PEN_STYLES.has(s.penStyle)) {
        cleaned.penStyle = s.penStyle;
      }
      if (s.shape && VALID_PEN_SHAPES.has(s.shape)) {
        cleaned.shape = s.shape;
      }
      if (s.markupStyle && VALID_MARKUP_STYLES.has(s.markupStyle)) {
        cleaned.markupStyle = s.markupStyle;
      }
      if (s.highlightTag && VALID_HIGHLIGHT_TAGS.has(s.highlightTag)) {
        cleaned.highlightTag = s.highlightTag;
      }
      if (typeof s.comment === 'string' && s.comment.trim()) {
        cleaned.comment = truncateUtf8(s.comment.trim(), 2400);
      }
      if (typeof s.quote === 'string' && s.quote.trim()) {
        cleaned.quote = truncateUtf8(s.quote.trim(), 2400);
      }
      if (Array.isArray(s.rects) && s.rects.length > 0) {
        cleaned.rects = s.rects.slice(0, 120).map((r) => ({
          x: Math.round(Math.max(0, Math.min(1, Number(r.x) || 0)) * 10000) / 10000,
          y: Math.round(Math.max(0, Math.min(1, Number(r.y) || 0)) * 10000) / 10000,
          w: Math.round(Math.max(0.001, Math.min(1, Number(r.w) || 0)) * 10000) / 10000,
          h: Math.round(Math.max(0.001, Math.min(1, Number(r.h) || 0)) * 10000) / 10000,
        }));
      }
      return cleaned;
    })
    .filter((s) => s.points.length > 0 || (s.rects && s.rects.length > 0));
}

const VALID_PAPER_STYLES = new Set<PaperStyle>(['blank', 'lined', 'dotted', 'grid']);
const VALID_PAPER_COLORS = new Set<PaperColor>([
  'white',
  'cream',
  'sepia',
  'sage',
  'mist',
  'slate',
]);
const VALID_PAPER_SPACINGS = new Set<PaperSpacing>(['compact', 'normal', 'wide']);
const VALID_ORIENTATIONS = new Set<SheetOrientation>(['portrait', 'landscape']);
const VALID_BOOK_KINDS = new Set<BookKind>(['pdf', 'notebook']);
const VALID_TEXT_BG = new Set<TextBackgroundStyle>(['none', 'paper', 'tint', 'callout']);
const VALID_FONT_FAMILIES = new Set<TextFontFamily>(['serif', 'sans', 'mono']);
const VALID_TEXT_ALIGNS = new Set<TextAlignMode>(['left', 'center', 'right']);

export function sanitizeBookKind(value: unknown, fallback: BookKind = 'pdf'): BookKind {
  return typeof value === 'string' && VALID_BOOK_KINDS.has(value as BookKind)
    ? (value as BookKind)
    : fallback;
}

export function sanitizePaperStyle(value: unknown, fallback: PaperStyle = 'lined'): PaperStyle {
  return typeof value === 'string' && VALID_PAPER_STYLES.has(value as PaperStyle)
    ? (value as PaperStyle)
    : fallback;
}

export function sanitizePaperColor(value: unknown, fallback: PaperColor = 'cream'): PaperColor {
  return typeof value === 'string' && VALID_PAPER_COLORS.has(value as PaperColor)
    ? (value as PaperColor)
    : fallback;
}

export function sanitizePaperSpacing(
  value: unknown,
  fallback: PaperSpacing = 'normal'
): PaperSpacing {
  return typeof value === 'string' && VALID_PAPER_SPACINGS.has(value as PaperSpacing)
    ? (value as PaperSpacing)
    : fallback;
}

export function sanitizeSheetOrientation(
  value: unknown,
  fallback: SheetOrientation = 'portrait'
): SheetOrientation {
  return typeof value === 'string' && VALID_ORIENTATIONS.has(value as SheetOrientation)
    ? (value as SheetOrientation)
    : fallback;
}

export function sanitizeNotebookMeta(
  value: unknown
): NotebookMeta | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<NotebookMeta>;
  const meta: NotebookMeta = {
    defaultPaperStyle: sanitizePaperStyle(raw.defaultPaperStyle, 'lined'),
    defaultPaperColor: sanitizePaperColor(raw.defaultPaperColor, 'cream'),
    defaultLineSpacing: sanitizePaperSpacing(raw.defaultLineSpacing, 'normal'),
    defaultOrientation: sanitizeSheetOrientation(raw.defaultOrientation, 'portrait'),
  };
  if (typeof raw.defaultShowMarginLine === 'boolean') {
    meta.defaultShowMarginLine = raw.defaultShowMarginLine;
  }
  if (typeof raw.coverColor === 'string' && raw.coverColor.trim()) {
    meta.coverColor = raw.coverColor.trim().slice(0, 32);
  }
  return meta;
}

export function sanitizeTextNotes(notes: TextAnnotation[]): TextAnnotation[] {
  return notes.slice(-VALIDATION_LIMITS.maxTextNotesPerPage).map((n): TextAnnotation => {
    const cleaned: TextAnnotation = {
      id: sanitizeId(n.id),
      x: Math.round(Math.max(0, Math.min(0.96, Number(n.x) || 0)) * 10000) / 10000,
      y: Math.round(Math.max(0, Math.min(0.96, Number(n.y) || 0)) * 10000) / 10000,
      width: Math.round(Math.max(0.08, Math.min(0.95, Number(n.width) || 0.28)) * 10000) / 10000,
      text: truncateUtf8(String(n.text ?? ''), VALIDATION_LIMITS.maxTextNoteBytes),
      color: String(n.color || '#1B1917').slice(0, 32),
      fontSize: Math.max(10, Math.min(48, Number(n.fontSize) || 18)),
      background:
        n.background && VALID_TEXT_BG.has(n.background) ? n.background : 'paper',
      createdAt: Number(n.createdAt) || Date.now(),
      updatedAt: Number(n.updatedAt) || Date.now(),
    };
    if (typeof n.height === 'number' && Number.isFinite(n.height) && n.height > 0) {
      cleaned.height = Math.round(Math.max(0.04, Math.min(0.92, n.height)) * 10000) / 10000;
    }
    if (typeof n.cardColor === 'string' && n.cardColor.trim()) {
      cleaned.cardColor = n.cardColor.trim().slice(0, 32);
    }
    if (n.fontFamily && VALID_FONT_FAMILIES.has(n.fontFamily)) {
      cleaned.fontFamily = n.fontFamily;
    }
    if (n.fontWeight === 'bold' || n.fontWeight === 'normal') {
      cleaned.fontWeight = n.fontWeight;
    }
    if (n.fontStyle === 'italic' || n.fontStyle === 'normal') {
      cleaned.fontStyle = n.fontStyle;
    }
    if (typeof n.underline === 'boolean') {
      cleaned.underline = n.underline;
    }
    if (n.textAlign && VALID_TEXT_ALIGNS.has(n.textAlign)) {
      cleaned.textAlign = n.textAlign;
    }
    if (typeof n.zIndex === 'number' && Number.isFinite(n.zIndex)) {
      cleaned.zIndex = Math.max(0, Math.floor(n.zIndex));
    }
    return cleaned;
  });
}

export function sanitizeStickySheets(
  sheets: StickySheetAnnotation[] | undefined
): StickySheetAnnotation[] {
  if (!Array.isArray(sheets)) return [];
  return sheets.slice(-VALIDATION_LIMITS.maxStickySheetsPerPage).map((s) => ({
    id: sanitizeId(s.id),
    x: Math.round(Math.max(0, Math.min(0.96, Number(s.x) || 0.2)) * 10000) / 10000,
    y: Math.round(Math.max(0, Math.min(0.96, Number(s.y) || 0.2)) * 10000) / 10000,
    label: truncateUtf8(String(s.label || 'Note'), VALIDATION_LIMITS.maxStickyLabelBytes),
    color: String(s.color || '#8C6D3F').slice(0, 32),
    paperStyle: sanitizePaperStyle(s.paperStyle, 'lined'),
    width: Math.max(220, Math.min(680, Number(s.width) || 340)),
    height: Math.max(180, Math.min(640, Number(s.height) || 300)),
    collapsed: Boolean(s.collapsed),
    strokes: sanitizeStrokes(Array.isArray(s.strokes) ? s.strokes : []),
    textNotes: sanitizeTextNotes(Array.isArray(s.textNotes) ? s.textNotes : []),
    createdAt: Number(s.createdAt) || Date.now(),
    updatedAt: Number(s.updatedAt) || Date.now(),
  }));
}

function sanitizeMarginSide(side: MarginSheetData | undefined): MarginSheetData | undefined {
  if (!side || typeof side !== 'object') return undefined;
  return {
    enabled: Boolean(side.enabled),
    width: Math.max(180, Math.min(600, Number(side.width) || 320)),
    paperStyle: sanitizePaperStyle(side.paperStyle, 'lined'),
    strokes: sanitizeStrokes(Array.isArray(side.strokes) ? side.strokes : []),
    textNotes: sanitizeTextNotes(Array.isArray(side.textNotes) ? side.textNotes : []),
  };
}

export function sanitizeMargins(margins: PageMarginsData | undefined): PageMarginsData | undefined {
  if (!margins || typeof margins !== 'object') return undefined;
  const left = sanitizeMarginSide(margins.left);
  const right = sanitizeMarginSide(margins.right);
  if (!left && !right) return undefined;
  return {
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
  };
}

export function sanitizeCallouts(callouts: CalloutLink[] | undefined): CalloutLink[] {
  if (!Array.isArray(callouts)) return [];
  return callouts.slice(-VALIDATION_LIMITS.maxCalloutsPerPage).map((c) => ({
    id: sanitizeId(c.id),
    x: Math.round(Math.max(0, Math.min(1, Number(c.x) || 0.5)) * 10000) / 10000,
    y: Math.round(Math.max(0, Math.min(1, Number(c.y) || 0.5)) * 10000) / 10000,
    side: c.side === 'left' ? 'left' : 'right',
    label: truncateUtf8(String(c.label || '1'), 64),
    color: String(c.color || '#8C6D3F').slice(0, 32),
    createdAt: Number(c.createdAt) || Date.now(),
  }));
}

export function sanitizeScratchpad(
  pad: ScratchpadData | undefined
): ScratchpadData | undefined {
  if (!pad || typeof pad !== 'object') return undefined;
  const heightScale =
    typeof pad.heightScale === 'number' && Number.isFinite(pad.heightScale)
      ? Math.max(1, Math.min(4, pad.heightScale))
      : undefined;
  const sheets = Array.isArray(pad.sheets)
    ? pad.sheets.slice(0, 40).map((s, idx) => ({
        id: sanitizeId(s.id || `sps_${idx + 1}`),
        title: truncateUtf8(String(s.title || `Q${idx + 1}`), 120),
        paperStyle: sanitizePaperStyle(s.paperStyle, 'lined'),
        ...(typeof s.heightScale === 'number' && Number.isFinite(s.heightScale)
          ? { heightScale: Math.max(1, Math.min(4, s.heightScale)) }
          : {}),
        strokes: sanitizeStrokes(Array.isArray(s.strokes) ? s.strokes : []),
        textNotes: sanitizeTextNotes(Array.isArray(s.textNotes) ? s.textNotes : []),
        createdAt: Number(s.createdAt) || Date.now(),
        updatedAt: Number(s.updatedAt) || Date.now(),
      }))
    : undefined;

  return {
    paperStyle: sanitizePaperStyle(pad.paperStyle, 'lined'),
    strokes: sanitizeStrokes(Array.isArray(pad.strokes) ? pad.strokes : []),
    textNotes: sanitizeTextNotes(Array.isArray(pad.textNotes) ? pad.textNotes : []),
    ...(sheets && sheets.length > 0 ? { sheets } : {}),
    ...(typeof pad.activeSheetId === 'string' && pad.activeSheetId.trim()
      ? { activeSheetId: sanitizeId(pad.activeSheetId) }
      : {}),
    ...(heightScale !== undefined ? { heightScale } : {}),
    updatedAt: Number(pad.updatedAt) || Date.now(),
  };
}

export function sanitizeExtraPages(
  pages: ExtraStudyPage[] | undefined
): ExtraStudyPage[] {
  if (!Array.isArray(pages)) return [];
  return pages.slice(-VALIDATION_LIMITS.maxExtraPagesPerPage).map((ep, idx) => ({
    id: sanitizeId(ep.id),
    title: truncateUtf8(String(ep.title || `Study Sheet ${idx + 1}`), VALIDATION_LIMITS.maxTitleBytes),
    paperStyle: sanitizePaperStyle(ep.paperStyle, 'lined'),
    strokes: sanitizeStrokes(Array.isArray(ep.strokes) ? ep.strokes : []),
    textNotes: sanitizeTextNotes(Array.isArray(ep.textNotes) ? ep.textNotes : []),
    createdAt: Number(ep.createdAt) || Date.now(),
    updatedAt: Number(ep.updatedAt) || Date.now(),
  }));
}

const VALID_SHEET_SOURCES = new Set<SolvingSheetSourceKind>([
  'scratchpad',
  'extra-page',
  'unified',
  'notebook',
]);

export function sanitizeSolvingSheet(
  sheet: SolvingSheetRecord,
  fallback?: { bookId: string; pageNumber: number; order: number }
): SolvingSheetRecord {
  const now = Date.now();
  const safeBookId = sanitizeId(sheet.bookId || fallback?.bookId || 'book_1');
  const safePageNumber = Math.max(
    1,
    Math.floor(Number(sheet.pageNumber ?? fallback?.pageNumber) || 1)
  );
  const safeOrder = Number.isFinite(Number(sheet.order))
    ? Math.max(0, Math.floor(Number(sheet.order)))
    : Math.max(0, Math.floor(Number(fallback?.order) || 0));
  const safeHeight = Number.isFinite(Number(sheet.heightScale))
    ? Math.max(1, Math.min(4, Number(sheet.heightScale)))
    : 1.5;
  const sourceKind: SolvingSheetSourceKind = VALID_SHEET_SOURCES.has(sheet.sourceKind)
    ? sheet.sourceKind
    : 'unified';

  return {
    id: sanitizeId(sheet.id || `sht_${safePageNumber}_${safeOrder + 1}`),
    bookId: safeBookId,
    pageNumber: safePageNumber,
    title: truncateUtf8(
      String(sheet.title || '').trim() || `Sheet ${safeOrder + 1}`,
      VALIDATION_LIMITS.maxSheetTitleBytes
    ),
    order: safeOrder,
    paperStyle: sanitizePaperStyle(sheet.paperStyle, 'lined'),
    heightScale: safeHeight,
    ...(sheet.paperColor ? { paperColor: sanitizePaperColor(sheet.paperColor, 'cream') } : {}),
    ...(sheet.lineSpacing
      ? { lineSpacing: sanitizePaperSpacing(sheet.lineSpacing, 'normal') }
      : {}),
    ...(sheet.orientation
      ? { orientation: sanitizeSheetOrientation(sheet.orientation, 'portrait') }
      : {}),
    ...(typeof sheet.showMarginLine === 'boolean'
      ? { showMarginLine: sheet.showMarginLine }
      : {}),
    sourceKind,
    strokes: sanitizeStrokes(Array.isArray(sheet.strokes) ? sheet.strokes : []),
    textNotes: sanitizeTextNotes(Array.isArray(sheet.textNotes) ? sheet.textNotes : []),
    archived: Boolean(sheet.archived),
    ...(sheet.ownerId ? { ownerId: sanitizeId(sheet.ownerId) } : {}),
    createdAt: Number(sheet.createdAt) || now,
    updatedAt: Number(sheet.updatedAt) || now,
  };
}
