import { PDFDocument, degrees } from 'pdf-lib';
import { buildStrokeSvgPath } from './annotationEngine';
import {
  buildSquigglyLinePath,
  buildSquigglyPolylinePath,
  rotateRectNorm,
} from './highlighterEngine';
import {
  buildArrowHeadPaths,
  buildPressureRibbonPath,
  getStrokeDashArray,
  hasPressureVariation,
} from './inkEngine';
import { getLocalPdfBlob, getLocalPagesForBook, getLocalSolvingSheetsForBook } from './localDb';
import { rotatePointNorm, type PageRotation } from './readerView';
import { mergeLegacyAndUnifiedSheets } from './unifiedSheets';
import type {
  BookMetaRecord,
  CalloutLink,
  HighlightTag,
  PageAnnotationDoc,
  PaperColor,
  PaperSpacing,
  PaperStyle,
  Point2D,
  SolvingSheetRecord,
  StickySheetAnnotation,
  StrokeAnnotation,
  TextAnnotation,
} from './types';
import {
  computeNotebookSheetDimensions,
  getPaperColorPalette,
  getPaperSpacingSpec,
} from './notebookEngine';

export type PdfExportLayoutMode = 'interleaved' | 'separate' | 'notes-only' | 'appendix';
export type PdfExportScope = 'full' | 'annotated-only' | 'range';

export interface PdfExportContentToggles {
  includeInkAndHighlights: boolean;
  includeTextCards: boolean;
  includeMargins: boolean;
  includeStickyPins: boolean;
  includeSolvingSheets: boolean;
  includePageNotes: boolean;
  includeHighlightDigest: boolean;
}

export const DEFAULT_EXPORT_CONTENT_TOGGLES: PdfExportContentToggles = {
  includeInkAndHighlights: true,
  includeTextCards: true,
  includeMargins: true,
  includeStickyPins: true,
  includeSolvingSheets: true,
  includePageNotes: true,
  includeHighlightDigest: true,
};

export interface PdfExportOptions {
  /** Legacy shorthand: true = full book, false = annotated-only */
  includeAllBookPages?: boolean;
  layoutMode?: PdfExportLayoutMode;
  scope?: PdfExportScope;
  rangeStart?: number;
  rangeEnd?: number;
  toggles?: Partial<PdfExportContentToggles>;
}

export interface PdfExportProgress {
  phase: 'loading' | 'rendering' | 'saving';
  currentPage: number;
  totalPages: number;
  message: string;
}

export interface PdfExportStats {
  totalOutputPages: number;
  companionOutputPages: number;
  annotatedSourcePages: number;
  solvingSheetsAdded: number;
  totalStrokes: number;
  totalNotes: number;
  totalHighlightsWithText: number;
  byteSize: number;
}

export interface PdfExportSummaryPreview {
  sourcePageCount: number;
  annotatedPageCount: number;
  inkAndHighlightCount: number;
  textCardCount: number;
  marginSheetCount: number;
  stickyPinCount: number;
  solvingSheetCount: number;
  pageNoteCount: number;
  highlightDigestCount: number;
  estimatedCompanionPages: number;
  estimatedTotalStrokes: number;
  estimatedTotalNotes: number;
}

export interface PdfExportResult {
  blob: Blob;
  filename: string;
  companionBlob?: Blob;
  companionFilename?: string;
  totalOutputPages: number;
  annotatedSourcePages: number;
  companionPagesAdded: number;
  stats: PdfExportStats;
  layoutMode: PdfExportLayoutMode;
  scopeSummary: string;
}

export interface HighlightDigestItem {
  pageNumber: number;
  color: string;
  markupStyle: NonNullable<StrokeAnnotation['markupStyle']>;
  highlightTag?: HighlightTag;
  quote?: string;
  comment?: string;
  createdAt: number;
}

export interface CompanionExportSheet {
  kind:
    | 'margin-left'
    | 'margin-right'
    | 'sticky'
    | 'scratchpad'
    | 'extra-page'
    | 'solving-sheet'
    | 'page-note';
  pageNumber: number;
  badge: string;
  title: string;
  accentColor: string;
  paperStyle: PaperStyle;
  heightScale: number;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  plainText?: string;
}

export interface PdfOverlayPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotateDeg: 0 | 90 | 180 | 270;
  visualWidth: number;
  visualHeight: number;
}

function sanitizeFilenameBase(title: string): string {
  const trimmed = (title || 'Study Volume')
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return trimmed || 'Study Volume';
}

export function buildAnnotatedPdfFilename(
  title: string,
  layoutMode: PdfExportLayoutMode = 'interleaved'
): string {
  const safeBase = sanitizeFilenameBase(title);
  if (layoutMode === 'notes-only') {
    return `${safeBase} — Study Notes.pdf`;
  }
  if (layoutMode === 'appendix') {
    return `${safeBase} (Book + Appendix).pdf`;
  }
  return `${safeBase} (Annotated).pdf`;
}

export function buildCompanionPdfFilename(title: string): string {
  const safeBase = sanitizeFilenameBase(title);
  return `${safeBase} — Study Notes.pdf`;
}

export function resolveExportToggles(
  partial?: Partial<PdfExportContentToggles>
): PdfExportContentToggles {
  return {
    ...DEFAULT_EXPORT_CONTENT_TOGGLES,
    ...(partial || {}),
  };
}

export function resolveExportPageRange(
  scope: PdfExportScope,
  totalPages: number,
  rangeStart?: number,
  rangeEnd?: number
): { start: number; end: number; summary: string } {
  const maxPage = Math.max(1, Math.floor(totalPages || 1));
  if (scope === 'full') {
    return { start: 1, end: maxPage, summary: `All ${maxPage} pages` };
  }
  if (scope === 'annotated-only') {
    return { start: 1, end: maxPage, summary: 'Annotated pages only' };
  }
  const rawStart = Number.isFinite(rangeStart) ? Math.floor(rangeStart as number) : 1;
  const rawEnd = Number.isFinite(rangeEnd) ? Math.floor(rangeEnd as number) : maxPage;
  const clampedStart = Math.max(1, Math.min(maxPage, rawStart));
  const clampedEnd = Math.max(clampedStart, Math.min(maxPage, rawEnd));
  const summary =
    clampedStart === clampedEnd ? `Page ${clampedStart}` : `Pages ${clampedStart}–${clampedEnd}`;
  return { start: clampedStart, end: clampedEnd, summary };
}

export function groupSolvingSheetsByPage(
  sheets: SolvingSheetRecord[]
): Map<number, SolvingSheetRecord[]> {
  const map = new Map<number, SolvingSheetRecord[]>();
  for (const sheet of sheets) {
    if (!sheet || !Number.isFinite(sheet.pageNumber)) continue;
    const list = map.get(sheet.pageNumber) || [];
    list.push(sheet);
    map.set(sheet.pageNumber, list);
  }
  return map;
}

export function collectHighlightDigestItems(
  pageDocs: PageAnnotationDoc[],
  range?: { start: number; end: number }
): HighlightDigestItem[] {
  const items: HighlightDigestItem[] = [];
  for (const doc of pageDocs) {
    if (range && (doc.pageNumber < range.start || doc.pageNumber > range.end)) continue;
    for (const s of doc.strokes) {
      if (s.tool !== 'highlighter') continue;
      const quote = (s.quote || '').trim();
      const comment = (s.comment || '').trim();
      if (!quote && !comment && !s.highlightTag) continue;
      items.push({
        pageNumber: doc.pageNumber,
        color: s.color || '#F4D35E',
        markupStyle: s.markupStyle || 'highlight',
        highlightTag: s.highlightTag,
        quote: quote || undefined,
        comment: comment || undefined,
        createdAt: s.createdAt || 0,
      });
    }
  }
  items.sort((a, b) => a.pageNumber - b.pageNumber || a.createdAt - b.createdAt);
  return items;
}

export function normalizePdfRotationDeg(angle: number | undefined): 0 | 90 | 180 | 270 {
  const raw = (((Math.round((angle || 0) / 90) * 90) % 360) + 360) % 360;
  if (raw === 90 || raw === 180 || raw === 270) return raw;
  return 0;
}

/**
 * Resolves the user-applied rotation override for a given 1-based page number,
 * honoring explicit 0° per-page overrides over a non-zero global rotation.
 */
export function resolvePageExportRotation(
  book: Pick<BookMetaRecord, 'globalRotation' | 'pageRotations'>,
  pageNumber: number
): PageRotation {
  const override = book.pageRotations?.[pageNumber];
  const raw = override !== undefined ? override : book.globalRotation || 0;
  return normalizePdfRotationDeg(raw);
}

/**
 * Transforms a canonical (0°-space) stroke's points and snapped highlight rects
 * into rotated display space so exported overlays match rotated reader pages.
 */
export function transformStrokeForRotation(
  stroke: StrokeAnnotation,
  rotation: PageRotation
): StrokeAnnotation {
  if (rotation === 0) return stroke;
  return {
    ...stroke,
    points: stroke.points.map((pt) => rotatePointNorm(pt, rotation)),
    rects: stroke.rects ? stroke.rects.map((r) => rotateRectNorm(r, rotation)) : undefined,
  };
}

/**
 * Computes pdf-lib `drawImage` placement in unrotated MediaBox/CropBox space so
 * an upright visual overlay image lands pixel-aligned even on 90/180/270°-rotated PDFs.
 */
export function computePdfOverlayPlacement(
  box: { x: number; y: number; width: number; height: number },
  rotationDeg: number
): PdfOverlayPlacement {
  const rot = normalizePdfRotationDeg(rotationDeg);
  if (rot === 90) {
    return {
      x: box.x + box.width,
      y: box.y,
      width: box.height,
      height: box.width,
      rotateDeg: 90,
      visualWidth: box.height,
      visualHeight: box.width,
    };
  }
  if (rot === 180) {
    return {
      x: box.x + box.width,
      y: box.y + box.height,
      width: box.width,
      height: box.height,
      rotateDeg: 180,
      visualWidth: box.width,
      visualHeight: box.height,
    };
  }
  if (rot === 270) {
    return {
      x: box.x,
      y: box.y + box.height,
      width: box.height,
      height: box.width,
      rotateDeg: 270,
      visualWidth: box.height,
      visualHeight: box.width,
    };
  }
  return {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    rotateDeg: 0,
    visualWidth: box.width,
    visualHeight: box.height,
  };
}

export function pageHasPdfOverlayAnnotations(
  doc: PageAnnotationDoc | undefined,
  toggles?: Partial<PdfExportContentToggles>
): boolean {
  if (!doc) return false;
  const t = resolveExportToggles(toggles);
  return (
    (t.includeInkAndHighlights && doc.strokes.length > 0) ||
    (t.includeTextCards && doc.textNotes.length > 0) ||
    (t.includeStickyPins && Boolean(doc.stickySheets && doc.stickySheets.length > 0)) ||
    (t.includeMargins && Boolean(doc.callouts && doc.callouts.length > 0))
  );
}

export function collectCompanionSheetsForPage(
  doc: PageAnnotationDoc | undefined,
  unifiedSheets?: SolvingSheetRecord[],
  toggles?: Partial<PdfExportContentToggles>,
  fallbackPageNumber?: number
): CompanionExportSheet[] {
  const pNum = doc?.pageNumber ?? fallbackPageNumber ?? unifiedSheets?.[0]?.pageNumber;
  if (!pNum || (!doc && (!unifiedSheets || unifiedSheets.length === 0))) return [];
  const t = resolveExportToggles(toggles);
  const sheets: CompanionExportSheet[] = [];

  if (
    t.includeMargins &&
    doc?.margins?.left &&
    (doc.margins.left.strokes.length > 0 || doc.margins.left.textNotes.length > 0)
  ) {
    sheets.push({
      kind: 'margin-left',
      pageNumber: pNum,
      badge: `p. ${pNum} · Left Margin`,
      title: 'Left Study Margin',
      accentColor: '#1F3F36',
      paperStyle: doc.margins.left.paperStyle || 'lined',
      heightScale: 1.2,
      strokes: doc.margins.left.strokes,
      textNotes: doc.margins.left.textNotes,
    });
  }

  if (
    t.includeMargins &&
    doc?.margins?.right &&
    (doc.margins.right.strokes.length > 0 || doc.margins.right.textNotes.length > 0)
  ) {
    sheets.push({
      kind: 'margin-right',
      pageNumber: pNum,
      badge: `p. ${pNum} · Right Margin`,
      title: 'Right Study Margin',
      accentColor: '#1F3F36',
      paperStyle: doc.margins.right.paperStyle || 'lined',
      heightScale: 1.2,
      strokes: doc.margins.right.strokes,
      textNotes: doc.margins.right.textNotes,
    });
  }

  if (t.includeStickyPins && doc && Array.isArray(doc.stickySheets)) {
    doc.stickySheets.forEach((sticky, idx) => {
      if (sticky.strokes.length === 0 && sticky.textNotes.length === 0) return;
      sheets.push({
        kind: 'sticky',
        pageNumber: pNum,
        badge: `p. ${pNum} · Pin ${idx + 1}`,
        title: sticky.label || `Pin ${idx + 1} note`,
        accentColor: sticky.color || '#8C6D3F',
        paperStyle: sticky.paperStyle || 'lined',
        heightScale: 1.0,
        strokes: sticky.strokes,
        textNotes: sticky.textNotes,
      });
    });
  }

  if (t.includeSolvingSheets) {
    const merged = mergeLegacyAndUnifiedSheets(doc, unifiedSheets || [], false);
    for (const s of merged) {
      if (s.strokes.length === 0 && s.textNotes.length === 0) continue;
      const isScratch = s.sourceKind === 'scratchpad';
      const isExtra = s.sourceKind === 'extra-page';
      sheets.push({
        kind: isScratch ? 'scratchpad' : isExtra ? 'extra-page' : 'solving-sheet',
        pageNumber: pNum,
        badge: isScratch
          ? `p. ${pNum} · Scratchpad`
          : isExtra
            ? `p. ${pNum} · Study Sheet`
            : `p. ${pNum} · Solving Sheet`,
        title: s.title || 'Sheet',
        accentColor: '#1F3F36',
        paperStyle: s.paperStyle || 'lined',
        heightScale: Math.max(1, Math.min(4, s.heightScale || 1.5)),
        strokes: s.strokes,
        textNotes: s.textNotes,
      });
    }
  }

  if (t.includePageNotes && doc?.pageNote && doc.pageNote.trim().length > 0) {
    const chunks = splitPageNoteIntoChunks(doc.pageNote.trim(), 1650);
    chunks.forEach((chunk, idx) => {
      sheets.push({
        kind: 'page-note',
        pageNumber: pNum,
        badge:
          chunks.length > 1
            ? `p. ${pNum} · Marginalia (${idx + 1}/${chunks.length})`
            : `p. ${pNum} · Marginalia`,
        title: idx === 0 ? 'Page Summary Notes' : `Page Summary Notes (cont. ${idx + 1})`,
        accentColor: '#8C6D3F',
        paperStyle: 'lined',
        heightScale: 1.15,
        strokes: [],
        textNotes: [],
        plainText: chunk,
      });
    });
  }

  return sheets;
}

/**
 * Splits a long typed page note into printable page chunks at paragraph/line/word
 * boundaries so companion export PDFs never silently clip text past the bottom edge.
 */
export function splitPageNoteIntoChunks(text: string, maxCharsPerPage = 1650): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const safeMax = Math.max(200, maxCharsPerPage);
  const maxLines = 27; // 27 lines * 28px = 756px, fits safely inside 860px body with margin
  const approxCharsPerLine = 68;
  const paragraphs = cleaned.split('\n');
  const pages: string[] = [];
  let currentLines: string[] = [];
  let currentChars = 0;

  const pushPage = () => {
    const joined = currentLines.join('\n').trim();
    if (joined) pages.push(joined);
    currentLines = [];
    currentChars = 0;
  };

  for (const para of paragraphs) {
    const estLines = Math.max(1, Math.ceil(para.length / approxCharsPerLine));
    if (estLines <= maxLines) {
      if (
        currentLines.length > 0 &&
        (currentLines.length + estLines > maxLines || currentChars + para.length > safeMax)
      ) {
        pushPage();
      }
      currentLines.push(para);
      currentChars += para.length + 1;
      continue;
    }

    // Break an extra-long single paragraph across word boundaries
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (next.length > approxCharsPerLine && line) {
        if (currentLines.length >= maxLines || currentChars + line.length > safeMax) {
          pushPage();
        }
        currentLines.push(line);
        currentChars += line.length + 1;
        line = w;
      } else {
        line = next;
      }
    }
    if (line) {
      if (currentLines.length >= maxLines || currentChars + line.length > safeMax) {
        pushPage();
      }
      currentLines.push(line);
      currentChars += line.length + 1;
    }
  }

  pushPage();
  return pages.length > 0 ? pages : [cleaned];
}

export function pageHasAnyAnnotations(
  doc: PageAnnotationDoc | undefined,
  unifiedSheets?: SolvingSheetRecord[],
  toggles?: Partial<PdfExportContentToggles>
): boolean {
  const t = resolveExportToggles(toggles);
  if (pageHasPdfOverlayAnnotations(doc, t)) return true;
  if (collectCompanionSheetsForPage(doc, unifiedSheets, t).length > 0) return true;
  if (
    t.includeHighlightDigest &&
    doc &&
    collectHighlightDigestItems([doc]).length > 0
  ) {
    return true;
  }
  return false;
}

/**
 * Fast read-only preview of annotation & solving sheet counts in IndexedDB for Export Studio UI.
 */
export async function previewBookExportSummary(
  book: BookMetaRecord,
  scope: PdfExportScope = 'full',
  rangeStart?: number,
  rangeEnd?: number,
  toggles?: Partial<PdfExportContentToggles>
): Promise<PdfExportSummaryPreview> {
  const [pageDocs, allSheets] = await Promise.all([
    getLocalPagesForBook(book.id),
    getLocalSolvingSheetsForBook(book.id).catch(() => [] as SolvingSheetRecord[]),
  ]);
  const t = resolveExportToggles(toggles);
  const range = resolveExportPageRange(scope, Math.max(1, book.pageCount), rangeStart, rangeEnd);
  const pageMap = new Map<number, PageAnnotationDoc>();
  const sheetMap = groupSolvingSheetsByPage(allSheets);

  const pageNumbers = new Set<number>();
  for (const d of pageDocs) {
    if (d.pageNumber >= range.start && d.pageNumber <= range.end) {
      pageMap.set(d.pageNumber, d);
      pageNumbers.add(d.pageNumber);
    }
  }
  for (const [pNum] of sheetMap) {
    if (pNum >= range.start && pNum <= range.end) {
      pageNumbers.add(pNum);
    }
  }

  let annotatedPageCount = 0;
  let inkAndHighlightCount = 0;
  let textCardCount = 0;
  let marginSheetCount = 0;
  let stickyPinCount = 0;
  let solvingSheetCount = 0;
  let pageNoteCount = 0;
  let estimatedCompanionPages = 0;
  let estimatedTotalStrokes = 0;
  let estimatedTotalNotes = 0;

  const docsInRange: PageAnnotationDoc[] = [];
  for (const pNum of pageNumbers) {
    const doc = pageMap.get(pNum);
    if (doc) docsInRange.push(doc);
    const pageSheets = sheetMap.get(pNum) || [];
    if (pageHasAnyAnnotations(doc, pageSheets, t)) {
      annotatedPageCount += 1;
    }
    if (doc) {
      inkAndHighlightCount += doc.strokes.length;
      textCardCount += doc.textNotes.length;
      if (t.includeInkAndHighlights) estimatedTotalStrokes += doc.strokes.length;
      if (t.includeTextCards) estimatedTotalNotes += doc.textNotes.length;
      if (
        doc.margins?.left &&
        (doc.margins.left.strokes.length > 0 || doc.margins.left.textNotes.length > 0)
      ) {
        marginSheetCount += 1;
      }
      if (
        doc.margins?.right &&
        (doc.margins.right.strokes.length > 0 || doc.margins.right.textNotes.length > 0)
      ) {
        marginSheetCount += 1;
      }
      if (Array.isArray(doc.stickySheets)) {
        stickyPinCount += doc.stickySheets.filter(
          (s) => s.strokes.length > 0 || s.textNotes.length > 0
        ).length;
      }
      if (doc.pageNote && doc.pageNote.trim().length > 0) {
        pageNoteCount += 1;
      }
    }
    const mergedSolving = mergeLegacyAndUnifiedSheets(doc, pageSheets, false).filter(
      (s) => s.strokes.length > 0 || s.textNotes.length > 0
    );
    solvingSheetCount += mergedSolving.length;
    const companions = collectCompanionSheetsForPage(doc, pageSheets, t, pNum);
    estimatedCompanionPages += companions.length;
    const cs = accumulateCompanionStats(companions);
    estimatedTotalStrokes += cs.strokes;
    estimatedTotalNotes += cs.notes;
  }

  const highlightDigestCount = collectHighlightDigestItems(docsInRange).length;
  if (t.includeHighlightDigest && highlightDigestCount > 0) {
    estimatedCompanionPages += Math.max(1, Math.ceil(highlightDigestCount / 9));
  }

  return {
    sourcePageCount: Math.max(1, book.pageCount),
    annotatedPageCount,
    inkAndHighlightCount,
    textCardCount,
    marginSheetCount,
    stickyPinCount,
    solvingSheetCount,
    pageNoteCount,
    highlightDigestCount,
    estimatedCompanionPages,
    estimatedTotalStrokes,
    estimatedTotalNotes,
  };
}

/**
 * Pure line wrapper for Canvas 2D text rendering; handles Unicode, CJK, Arabic, and emojis.
 */
export function wrapCanvasTextLines(
  text: string,
  maxWidthPx: number,
  measureWidth: (s: string) => number
): string[] {
  const safeMax = Math.max(24, maxWidthPx);
  const rawParagraphs = (text || '').split('\n');
  const wrapped: string[] = [];

  for (const para of rawParagraphs) {
    if (para === '') {
      wrapped.push('');
      continue;
    }
    const tokens = para.split(/(\s+)/);
    let currentLine = '';

    for (const token of tokens) {
      if (token === '') continue;
      if (currentLine === '' && /^\s+$/.test(token)) continue;
      const candidate = currentLine + token;
      if (measureWidth(candidate) <= safeMax) {
        currentLine = candidate;
        continue;
      }

      if (currentLine.trim().length > 0) {
        wrapped.push(currentLine.trimEnd());
      }
      currentLine = token.trimStart();

      // Break single overly long tokens (e.g., URLs or continuous script) cleanly
      while (currentLine.length > 1 && measureWidth(currentLine) > safeMax) {
        let splitIdx = 1;
        for (let i = 2; i <= currentLine.length; i++) {
          if (measureWidth(currentLine.slice(0, i)) > safeMax) {
            splitIdx = i - 1;
            break;
          }
          splitIdx = i;
        }
        wrapped.push(currentLine.slice(0, Math.max(1, splitIdx)));
        currentLine = currentLine.slice(Math.max(1, splitIdx));
      }
    }

    if (currentLine.length > 0) {
      wrapped.push(currentLine);
    }
  }

  return wrapped;
}

function parseDashNumbers(dashArray: string | undefined): number[] {
  if (!dashArray) return [];
  return dashArray
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
}

function buildStraightCanvasPath(pts: Point2D[], width: number, height: number): Path2D {
  const path = new Path2D();
  if (pts.length === 0) return path;
  path.moveTo(pts[0].x * width, pts[0].y * height);
  for (let i = 1; i < pts.length; i++) {
    path.lineTo(pts[i].x * width, pts[i].y * height);
  }
  return path;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  rawStroke: StrokeAnnotation,
  width: number,
  height: number,
  onOpaquePaper: boolean,
  rotation: PageRotation = 0
) {
  const s = transformStrokeForRotation(rawStroke, rotation);
  ctx.save();
  try {
    if (s.tool === 'highlighter') {
      const style = s.markupStyle || 'highlight';
      const strokePx = Math.max(1.5, (s.width / 1000) * width);
      const linePx = Math.max(1.5, Math.min(4.5, width / 320));

      if (s.rects && s.rects.length > 0) {
        const rects = s.rects;
        const first = rects[0];
        for (const r of rects) {
          const rx = r.x * width;
          const ry = r.y * height;
          const rw = Math.max(1, r.w * width);
          const rh = Math.max(2, r.h * height);

          if (style === 'area') {
            ctx.save();
            ctx.globalCompositeOperation = onOpaquePaper ? 'multiply' : 'source-over';
            drawRoundedRectPath(ctx, rx, ry, rw, rh, 3);
            ctx.fillStyle = s.color;
            ctx.globalAlpha = s.opacity;
            ctx.fill();
            ctx.strokeStyle = s.color;
            ctx.globalAlpha = Math.min(1, s.opacity + 0.45);
            ctx.lineWidth = Math.max(1.5, width / 520);
            ctx.stroke();
            ctx.restore();
            continue;
          }

          if (style === 'underline') {
            const uy = ry + rh - 1;
            ctx.beginPath();
            ctx.moveTo(rx, uy);
            ctx.lineTo(rx + rw, uy);
            ctx.strokeStyle = s.color;
            ctx.globalAlpha = Math.max(0.45, s.opacity);
            ctx.lineWidth = linePx;
            ctx.lineCap = 'round';
            ctx.stroke();
            continue;
          }

          if (style === 'doubleUnderline') {
            const uy = ry + rh;
            ctx.strokeStyle = s.color;
            ctx.globalAlpha = Math.max(0.45, s.opacity);
            ctx.lineWidth = Math.max(1.2, linePx * 0.72);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(rx, uy - 3);
            ctx.lineTo(rx + rw, uy - 3);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(rx, uy + 1);
            ctx.lineTo(rx + rw, uy + 1);
            ctx.stroke();
            continue;
          }

          if (style === 'squiggly') {
            const pathD = buildSquigglyLinePath(
              rx,
              rx + rw,
              ry + rh,
              Math.max(1.6, linePx * 0.9),
              Math.max(6, linePx * 3.4)
            );
            ctx.strokeStyle = s.color;
            ctx.globalAlpha = Math.max(0.45, s.opacity);
            ctx.lineWidth = Math.max(1.3, linePx * 0.78);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke(new Path2D(pathD));
            continue;
          }

          if (style === 'strikethrough') {
            const my = ry + rh * 0.52;
            ctx.beginPath();
            ctx.moveTo(rx, my);
            ctx.lineTo(rx + rw, my);
            ctx.strokeStyle = s.color;
            ctx.globalAlpha = Math.max(0.45, s.opacity);
            ctx.lineWidth = linePx;
            ctx.lineCap = 'round';
            ctx.stroke();
            continue;
          }

          ctx.save();
          ctx.globalCompositeOperation = onOpaquePaper ? 'multiply' : 'source-over';
          drawRoundedRectPath(ctx, rx, ry, rw, rh, 2);
          ctx.fillStyle = s.color;
          ctx.globalAlpha = s.opacity;
          ctx.fill();
          ctx.restore();
        }

        if (s.comment && first) {
          ctx.beginPath();
          ctx.arc(
            (first.x + first.w) * width,
            first.y * height,
            Math.max(3.5, width / 210),
            0,
            Math.PI * 2
          );
          ctx.fillStyle = '#1F3F36';
          ctx.fill();
          ctx.strokeStyle = '#FAF8F4';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        return;
      }

      const pts = s.points;
      if (pts.length === 0) return;

      if (style === 'squiggly') {
        const d = buildSquigglyPolylinePath(
          pts,
          width,
          height,
          Math.max(1.6, linePx * 0.9),
          Math.max(6, linePx * 3.4)
        );
        if (d) {
          ctx.strokeStyle = s.color;
          ctx.globalAlpha = Math.max(0.45, s.opacity);
          ctx.lineWidth = Math.max(1.3, linePx * 0.78);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke(new Path2D(d));
        }
        return;
      }

      const p2d =
        s.shape === 'line'
          ? buildStraightCanvasPath(pts, width, height)
          : new Path2D(buildStrokeSvgPath(pts, width, height));

      if (style === 'doubleUnderline') {
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = Math.max(0.45, s.opacity);
        ctx.lineWidth = Math.max(1.2, linePx * 0.72);
        ctx.lineCap = 'round';
        ctx.save();
        ctx.translate(0, -2);
        ctx.stroke(p2d);
        ctx.restore();
        ctx.save();
        ctx.translate(0, 2);
        ctx.stroke(p2d);
        ctx.restore();
        return;
      }

      if (style === 'underline' || style === 'strikethrough') {
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = Math.max(0.45, s.opacity);
        ctx.lineWidth = linePx;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(p2d);
        return;
      }

      ctx.save();
      ctx.globalCompositeOperation = onOpaquePaper ? 'multiply' : 'source-over';
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = s.opacity;
      ctx.lineWidth = strokePx;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.stroke(p2d);
      ctx.restore();

      const last = pts[pts.length - 1];
      if (s.comment && last) {
        ctx.beginPath();
        ctx.arc(last.x * width, last.y * height, Math.max(3.5, width / 210), 0, Math.PI * 2);
        ctx.fillStyle = '#1F3F36';
        ctx.fill();
        ctx.strokeStyle = '#FAF8F4';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      return;
    }

    // Pen strokes
    const pts = s.points;
    if (pts.length === 0) return;
    const strokePx = Math.max(1, (s.width / 1000) * width);

    if (pts.length === 1) {
      const pFactor = typeof pts[0].p === 'number' && pts[0].p > 0 ? 0.55 + pts[0].p * 0.9 : 1;
      const r = Math.max(1, (strokePx * pFactor) / 2);
      ctx.beginPath();
      ctx.arc(pts[0].x * width, pts[0].y * height, r, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.globalAlpha = s.opacity;
      ctx.fill();
      return;
    }

    const isFreehandPen = !s.shape && s.penStyle !== 'dashed' && s.penStyle !== 'dotted';
    if (isFreehandPen && (s.penStyle === 'fountain' || hasPressureVariation(pts))) {
      const ribbonD = buildPressureRibbonPath(pts, width, height, strokePx, s.penStyle === 'fountain');
      ctx.fillStyle = s.color;
      ctx.globalAlpha = s.penStyle === 'pencil' ? Math.max(0.2, s.opacity * 0.72) : s.opacity;
      ctx.fill(new Path2D(ribbonD));
      return;
    }

    const dashArray = getStrokeDashArray(s.penStyle, strokePx);
    const isPencil = s.penStyle === 'pencil';
    const isStraightShape =
      s.shape === 'rect' || s.shape === 'line' || s.shape === 'arrow' || s.shape === 'doubleArrow';
    const path2d = isStraightShape
      ? buildStraightCanvasPath(pts, width, height)
      : new Path2D(buildStrokeSvgPath(pts, width, height));

    ctx.strokeStyle = s.color;
    ctx.globalAlpha = isPencil ? Math.max(0.18, s.opacity * 0.68) : s.opacity;
    ctx.lineWidth = strokePx;
    ctx.lineCap = s.shape === 'rect' ? 'square' : 'round';
    ctx.lineJoin = s.shape === 'rect' ? 'miter' : 'round';
    ctx.setLineDash(parseDashNumbers(dashArray));
    ctx.stroke(path2d);

    if (isPencil) {
      ctx.globalAlpha = Math.max(0.1, s.opacity * 0.25);
      ctx.lineWidth = Math.max(1.5, strokePx * 1.45);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([1.8, 2.4]);
      ctx.stroke(path2d);
    }

    if (s.shape === 'arrow' || s.shape === 'doubleArrow') {
      const arrowPaths = buildArrowHeadPaths(pts, width, height, strokePx, s.shape === 'doubleArrow');
      ctx.setLineDash([]);
      ctx.globalAlpha = s.opacity;
      ctx.lineWidth = strokePx;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ad of arrowPaths) {
        ctx.stroke(new Path2D(ad));
      }
    }
  } finally {
    ctx.restore();
  }
}

function resolveCanvasFontFamily(family?: TextAnnotation['fontFamily']): string {
  if (family === 'sans') return 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  if (family === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  return 'Georgia, "Times New Roman", serif';
}

export interface CanvasTextNoteLayout {
  x: number;
  y: number;
  boxW: number;
  boxH: number;
  fontPx: number;
  lineHeight: number;
  padX: number;
  padY: number;
  lines: string[];
  maxVisibleLines: number;
  clampedRight: boolean;
  clampedBottom: boolean;
  clippedBottom: boolean;
}

/**
 * Computes bounded canvas coordinates for an exported floating text note so
 * near-edge notes shift inward instead of overflowing past page margins, and
 * oversized notes clamp safely within the page height.
 */
export function computeCanvasTextNoteLayout(
  note: TextAnnotation,
  stageWidth: number,
  stageHeight: number,
  rotation: PageRotation,
  measureWidth: (text: string) => number
): CanvasTextNoteLayout {
  const margin = 4;
  const padX = 10;
  const padY = 8;
  const safeStageW = Math.max(1, stageWidth);
  const safeStageH = Math.max(1, stageHeight);

  const anchor =
    rotation === 0 ? { x: note.x, y: note.y } : rotatePointNorm({ x: note.x, y: note.y }, rotation);
  const rawX = Math.min(0.9, Math.max(0, anchor.x)) * safeStageW;
  const rawY = Math.min(0.92, Math.max(0, anchor.y)) * safeStageH;

  const maxBoxW = Math.max(40, safeStageW - margin * 2);
  const desiredBoxW = Math.min(maxBoxW, Math.max(120, Math.max(0.14, note.width) * safeStageW));

  let x = Math.max(margin, rawX);
  let clampedRight = false;
  if (x + desiredBoxW > safeStageW - margin) {
    x = Math.max(margin, safeStageW - margin - desiredBoxW);
    clampedRight = true;
  }
  const boxW = Math.max(1, Math.min(desiredBoxW, safeStageW - x - margin));

  const fontPx = Math.max(11, (note.fontSize / 1000) * Math.max(320, safeStageW));
  const lineHeight = fontPx * 1.35;
  const lines = wrapCanvasTextLines(note.text, Math.max(20, boxW - padX * 2), measureWidth);
  const contentHeight = Math.max(lineHeight * 1.4, lines.length * lineHeight) + padY * 2;
  const desiredBoxH = note.height
    ? Math.max(contentHeight, Math.min(0.85, note.height) * safeStageH)
    : contentHeight;

  const maxBoxH = Math.max(1, safeStageH - margin * 2);
  let y = Math.max(margin, rawY);
  let clampedBottom = false;
  if (y + desiredBoxH > safeStageH - margin) {
    y = Math.max(margin, safeStageH - margin - desiredBoxH);
    clampedBottom = true;
  }
  const boxH = Math.max(1, Math.min(desiredBoxH, maxBoxH, safeStageH - y - margin));
  const maxVisibleLines = Math.max(
    1,
    Math.floor((Math.max(0, boxH - padY * 2) + 1e-6) / lineHeight)
  );
  const clippedBottom = lines.length > maxVisibleLines;

  return {
    x,
    y,
    boxW,
    boxH,
    fontPx,
    lineHeight,
    padX,
    padY,
    lines,
    maxVisibleLines,
    clampedRight,
    clampedBottom,
    clippedBottom,
  };
}

function drawTextNotesOnCanvas(
  ctx: CanvasRenderingContext2D,
  notes: TextAnnotation[],
  stageWidth: number,
  stageHeight: number,
  rotation: PageRotation = 0
) {
  if (!notes || notes.length === 0) return;
  const sorted = [...notes].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

  for (const note of sorted) {
    if (!note.text || note.text.trim().length === 0) continue;

    ctx.save();
    const fontPx = Math.max(11, (note.fontSize / 1000) * Math.max(320, Math.max(1, stageWidth)));
    const fontWeight = note.fontWeight === 'bold' ? '700' : '400';
    const fontStyle = note.fontStyle === 'italic' ? 'italic' : 'normal';
    ctx.font = `${fontStyle} ${fontWeight} ${fontPx}px ${resolveCanvasFontFamily(note.fontFamily)}`;

    const layout = computeCanvasTextNoteLayout(note, stageWidth, stageHeight, rotation, (s) =>
      ctx.measureText(s).width
    );
    const { x, y, boxW, boxH, lineHeight, padX, padY, lines, maxVisibleLines } = layout;

    const bg = note.background || 'paper';
    if (bg !== 'none') {
      ctx.save();
      drawRoundedRectPath(ctx, x, y, boxW, boxH, 10);
      ctx.fillStyle = bg === 'tint' ? note.cardColor || '#FAF3DE' : 'rgba(252, 251, 248, 0.96)';
      ctx.shadowColor = 'rgba(38, 35, 32, 0.08)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = bg === 'tint' ? '#D8C597' : '#DDD6C9';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (bg === 'callout') {
        ctx.beginPath();
        ctx.fillStyle = '#1F3F36';
        ctx.fillRect(x, y + 2, 4, Math.max(0, boxH - 4));
      }
      ctx.restore();
    }

    ctx.save();
    drawRoundedRectPath(ctx, x, y, boxW, boxH, 10);
    ctx.clip();

    ctx.fillStyle = note.color || '#1B1917';
    ctx.textBaseline = 'top';
    const align = note.textAlign || 'left';
    ctx.textAlign = align;

    const textAnchorX =
      align === 'center' ? x + boxW / 2 : align === 'right' ? x + boxW - padX : x + padX;

    lines.slice(0, maxVisibleLines).forEach((line, idx) => {
      const ly = y + padY + idx * lineHeight;
      ctx.fillText(line, textAnchorX, ly);
      if (note.underline && line.length > 0) {
        const w = ctx.measureText(line).width;
        const ux =
          align === 'center' ? textAnchorX - w / 2 : align === 'right' ? textAnchorX - w : textAnchorX;
        ctx.beginPath();
        ctx.strokeStyle = note.color || '#1B1917';
        ctx.lineWidth = Math.max(1, layout.fontPx * 0.07);
        ctx.moveTo(ux, ly + layout.fontPx * 1.05);
        ctx.lineTo(ux + w, ly + layout.fontPx * 1.05);
        ctx.stroke();
      }
    });
    ctx.restore();
    ctx.restore();
  }
}

function drawPinAndCalloutMarkers(
  ctx: CanvasRenderingContext2D,
  stickySheets: StickySheetAnnotation[] | undefined,
  callouts: CalloutLink[] | undefined,
  stageWidth: number,
  stageHeight: number,
  rotation: PageRotation = 0
) {
  if (Array.isArray(stickySheets)) {
    stickySheets.forEach((sheet, idx) => {
      ctx.save();
      const pt = rotation === 0 ? { x: sheet.x, y: sheet.y } : rotatePointNorm({ x: sheet.x, y: sheet.y }, rotation);
      const px = pt.x * stageWidth;
      const py = pt.y * stageHeight;
      const r = Math.max(11, stageWidth * 0.014);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = sheet.color || '#8C6D3F';
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#FCFBF8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#FAF8F4';
      ctx.font = `600 ${Math.round(r * 0.95)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), px, py + 0.5);
      ctx.restore();
    });
  }

  if (Array.isArray(callouts)) {
    callouts.forEach((c) => {
      ctx.save();
      const pt = rotation === 0 ? { x: c.x, y: c.y } : rotatePointNorm({ x: c.x, y: c.y }, rotation);
      const px = pt.x * stageWidth;
      const py = pt.y * stageHeight;
      const label = (c.label || 'Note').slice(0, 12);
      ctx.font = '600 10px system-ui, sans-serif';
      const w = Math.max(32, ctx.measureText(label).width + 14);
      const h = 18;
      drawRoundedRectPath(ctx, px - w / 2, py - h / 2, w, h, 9);
      ctx.fillStyle = c.color || '#1F3F36';
      ctx.fill();
      ctx.strokeStyle = '#FCFBF8';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#FAF8F4';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px, py + 0.5);
      ctx.restore();
    });
  }
}

function drawPaperPattern(
  ctx: CanvasRenderingContext2D,
  paperStyle: PaperStyle,
  x: number,
  y: number,
  width: number,
  height: number
) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, width, height);

  if (paperStyle === 'lined') {
    ctx.strokeStyle = 'rgba(110, 102, 90, 0.22)';
    ctx.lineWidth = 1;
    for (let ly = y + 28; ly < y + height; ly += 28) {
      ctx.beginPath();
      ctx.moveTo(x, ly);
      ctx.lineTo(x + width, ly);
      ctx.stroke();
    }
  } else if (paperStyle === 'dotted') {
    ctx.fillStyle = 'rgba(98, 90, 78, 0.30)';
    for (let dy = y + 18; dy < y + height; dy += 20) {
      for (let dx = x + 18; dx < x + width; dx += 20) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (paperStyle === 'grid') {
    ctx.strokeStyle = 'rgba(110, 102, 90, 0.20)';
    ctx.lineWidth = 1;
    for (let gx = x + 22; gx < x + width; gx += 22) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + height);
      ctx.stroke();
    }
    for (let gy = y + 22; gy < y + height; gy += 22) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + width, gy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode annotation canvas to PNG.'));
          return;
        }
        blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(reject);
      },
      'image/png',
      1
    );
  });
}

async function renderPageOverlayPng(
  doc: PageAnnotationDoc,
  visualW: number,
  visualH: number,
  toggles: PdfExportContentToggles,
  userRotation: PageRotation = 0
): Promise<Uint8Array | null> {
  const stageW = Math.max(680, Math.min(1200, Math.round(visualW)));
  const stageH = Math.max(120, Math.round(stageW * (visualH / Math.max(1, visualW))));
  const scale = visualW > 900 ? 1.75 : 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(stageW * scale);
  canvas.height = Math.round(stageH * scale);

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    if (toggles.includeInkAndHighlights) {
      for (const s of doc.strokes) {
        drawStrokeOnCanvas(ctx, s, stageW, stageH, false, userRotation);
      }
    }
    if (toggles.includeTextCards) {
      drawTextNotesOnCanvas(ctx, doc.textNotes, stageW, stageH, userRotation);
    }
    drawPinAndCalloutMarkers(
      ctx,
      toggles.includeStickyPins ? doc.stickySheets : undefined,
      toggles.includeMargins ? doc.callouts : undefined,
      stageW,
      stageH,
      userRotation
    );

    return await canvasToPngBytes(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function renderCompanionSheetPng(
  sheet: CompanionExportSheet,
  bookTitle: string,
  pageWidthPt = 612
): Promise<{ png: Uint8Array; widthPt: number; heightPt: number }> {
  const stageW = 760;
  const headerH = 54;
  const baseBodyH = Math.round(stageW * 1.15);
  const bodyH =
    sheet.kind === 'page-note'
      ? Math.max(baseBodyH, 860)
      : Math.round(baseBodyH * Math.max(1, Math.min(4, sheet.heightScale)));
  const stageH = headerH + bodyH;
  // Clamp pixel height <= 4096 so tall 4x solving sheets export reliably on mobile Safari/iPad
  const scale = Math.max(0.85, Math.min(1.75, 4096 / Math.max(1, stageH)));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(stageW * scale);
  canvas.height = Math.round(stageH * scale);

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for PDF export.');
    }
    ctx.scale(scale, scale);

    // Crisp white archival sheet surface + paper pattern
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, stageW, stageH);

    // Subtle archival header strip
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, 0, stageW, headerH);
    ctx.fillStyle = sheet.accentColor || '#1F3F36';
    ctx.fillRect(0, 0, 5, headerH);

    ctx.strokeStyle = '#E5DFD3';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, headerH);
    ctx.lineTo(stageW, headerH);
    ctx.stroke();

    ctx.fillStyle = '#736C62';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(sheet.badge.toUpperCase(), 20, 19);

    ctx.fillStyle = '#262320';
    ctx.font = '600 17px Georgia, "Times New Roman", serif';
    ctx.fillText(sheet.title, 20, 38);

    ctx.fillStyle = '#8C8479';
    ctx.font = '400 11px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'right';
    ctx.fillText((bookTitle || '').slice(0, 48), stageW - 20, 28);
    ctx.textAlign = 'left';

    // Draw paper ruling + companion sheet body
    drawPaperPattern(ctx, sheet.paperStyle, 0, headerH + 1, stageW, bodyH);

    ctx.save();
    ctx.translate(0, headerH);
    if (sheet.kind === 'page-note' && sheet.plainText) {
      ctx.fillStyle = '#1B1917';
      ctx.font = '400 16px Georgia, "Times New Roman", serif';
      ctx.textBaseline = 'top';
      const lines = wrapCanvasTextLines(
        sheet.plainText,
        stageW - 64,
        (s) => ctx.measureText(s).width
      );
      const maxDrawableLines = Math.max(1, Math.floor((bodyH - 40) / 28));
      lines.slice(0, maxDrawableLines).forEach((line, idx) => {
        ctx.fillText(line, 32, 24 + idx * 28);
      });
    } else {
      for (const s of sheet.strokes) {
        drawStrokeOnCanvas(ctx, s, stageW, bodyH, true);
      }
      drawTextNotesOnCanvas(ctx, sheet.textNotes, stageW, bodyH);
    }
    ctx.restore();

    const png = await canvasToPngBytes(canvas);
    const heightPt = Math.round(pageWidthPt * (stageH / stageW));
    return { png, widthPt: pageWidthPt, heightPt };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function renderPacketIndexPages(
  bookTitle: string,
  subtitle: string,
  scopeSummary: string,
  entries: Array<{ label: string; badge: string; refPage: number }>,
  pageWidthPt = 612
): Promise<Array<{ png: Uint8Array; widthPt: number; heightPt: number }>> {
  const stageW = 760;
  const stageH = 984; // ~US Letter ratio
  const scale = 1.75;
  const pages: Array<{ png: Uint8Array; widthPt: number; heightPt: number }> = [];
  const rowsPerFirstPage = 19;
  const rowsPerNextPage = 26;

  const chunks: Array<Array<{ label: string; badge: string; refPage: number }>> = [];
  if (entries.length === 0) {
    chunks.push([]);
  } else {
    chunks.push(entries.slice(0, rowsPerFirstPage));
    let cursor = rowsPerFirstPage;
    while (cursor < entries.length) {
      chunks.push(entries.slice(cursor, cursor + rowsPerNextPage));
      cursor += rowsPerNextPage;
    }
  }

  for (let pIdx = 0; pIdx < chunks.length; pIdx++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(stageW * scale);
    canvas.height = Math.round(stageH * scale);
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.scale(scale, scale);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, stageW, stageH);
      ctx.fillStyle = '#1F3F36';
      ctx.fillRect(0, 0, stageW, 8);

      let y = 52;
      if (pIdx === 0) {
        ctx.fillStyle = '#8C6D3F';
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('THE LIBRARY · STUDY ARCHIVE PACKET', 48, y);
        y += 28;

        ctx.fillStyle = '#1F3F36';
        ctx.font = '600 28px Georgia, "Times New Roman", serif';
        const titleLines = wrapCanvasTextLines(
          bookTitle || 'Study Volume',
          stageW - 96,
          (s) => ctx.measureText(s).width
        ).slice(0, 2);
        for (const line of titleLines) {
          ctx.fillText(line, 48, y);
          y += 34;
        }
        y += 4;
        ctx.fillStyle = '#5F594F';
        ctx.font = '400 14px Georgia, "Times New Roman", serif';
        ctx.fillText(subtitle, 48, y);
        y += 24;

        const dateStr = new Date().toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
        ctx.fillStyle = '#8C8479';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(`${scopeSummary.toUpperCase()}  ·  EXPORTED ${dateStr.toUpperCase()}`, 48, y);
        y += 22;

        ctx.strokeStyle = '#DDD6C9';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(48, y);
        ctx.lineTo(stageW - 48, y);
        ctx.stroke();
        y += 28;

        ctx.fillStyle = '#262320';
        ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('CONTENTS INDEX', 48, y);
        y += 24;
      } else {
        ctx.fillStyle = '#736C62';
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(`${subtitle.toUpperCase()} · INDEX (CONT.)`, 48, y);
        y += 32;
      }

      const rows = chunks[pIdx];
      if (rows.length === 0) {
        ctx.fillStyle = '#736C62';
        ctx.font = 'italic 15px Georgia, "Times New Roman", serif';
        ctx.fillText('No companion solving sheets or notes were found in this scope.', 48, y + 12);
      } else {
        for (const row of rows) {
          ctx.fillStyle = '#262320';
          ctx.font = '500 13px Georgia, "Times New Roman", serif';
          ctx.fillText(row.label.slice(0, 62), 48, y);

          ctx.fillStyle = '#736C62';
          ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(row.badge.toUpperCase().slice(0, 32), 48, y + 15);

          ctx.fillStyle = '#1F3F36';
          ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`p. ${row.refPage}`, stageW - 48, y + 5);
          ctx.textAlign = 'left';

          ctx.strokeStyle = '#ECE7DD';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(48, y + 24);
          ctx.lineTo(stageW - 48, y + 24);
          ctx.stroke();

          y += 34;
        }
      }

      const png = await canvasToPngBytes(canvas);
      pages.push({ png, widthPt: pageWidthPt, heightPt: Math.round(pageWidthPt * (stageH / stageW)) });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return pages;
}

async function renderHighlightDigestPages(
  items: HighlightDigestItem[],
  bookTitle: string,
  pageWidthPt = 612
): Promise<Array<{ png: Uint8Array; widthPt: number; heightPt: number }>> {
  if (items.length === 0) return [];
  const stageW = 760;
  const stageH = 984;
  const headerH = 62;
  const maxBodyY = stageH - 44;
  const scale = 1.75;
  const results: Array<{ png: Uint8Array; widthPt: number; heightPt: number }> = [];

  let cursor = 0;
  let chunkIdx = 0;
  while (cursor < items.length) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(stageW * scale);
    canvas.height = Math.round(stageH * scale);
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.scale(scale, scale);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, stageW, stageH);

      ctx.fillStyle = '#FAF8F4';
      ctx.fillRect(0, 0, stageW, headerH);
      ctx.fillStyle = '#8C6D3F';
      ctx.fillRect(0, 0, 5, headerH);
      ctx.strokeStyle = '#E5DFD3';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, headerH);
      ctx.lineTo(stageW, headerH);
      ctx.stroke();

      ctx.fillStyle = '#736C62';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        chunkIdx === 0 ? 'HIGHLIGHT QUOTES & COMMENTS' : 'HIGHLIGHT QUOTES & COMMENTS (CONT.)',
        24,
        22
      );
      ctx.fillStyle = '#262320';
      ctx.font = '600 16px Georgia, "Times New Roman", serif';
      ctx.fillText((bookTitle || 'Study Volume').slice(0, 56), 24, 42);

      let y = headerH + 26;
      ctx.textBaseline = 'top';

      while (cursor < items.length) {
        const item = items[cursor];
        ctx.font = 'italic 13px Georgia, "Times New Roman", serif';
        const quoteLines = item.quote
          ? wrapCanvasTextLines(`“${item.quote}”`, stageW - 92, (s) => ctx.measureText(s).width).slice(0, 8)
          : [];
        ctx.font = '400 13px system-ui, -apple-system, sans-serif';
        const commentLines = item.comment
          ? wrapCanvasTextLines(item.comment, stageW - 92, (s) => ctx.measureText(s).width).slice(0, 6)
          : [];

        const cardH =
          28 +
          (quoteLines.length > 0 ? quoteLines.length * 19 + 6 : 0) +
          (commentLines.length > 0 ? commentLines.length * 18 + 6 : 0) +
          14;

        if (y + cardH > maxBodyY && y > headerH + 30) {
          break;
        }

        drawRoundedRectPath(ctx, 32, y, stageW - 64, cardH, 8);
        ctx.fillStyle = '#FAF8F4';
        ctx.fill();
        ctx.strokeStyle = '#E6E0D4';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Color swatch strip
        ctx.fillStyle = item.color || '#F4D35E';
        ctx.fillRect(32, y + 4, 5, cardH - 8);

        ctx.fillStyle = '#1F3F36';
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tagText = item.highlightTag ? `  ·  ${item.highlightTag.toUpperCase()}` : '';
        ctx.fillText(`PAGE ${item.pageNumber}${tagText}`, 48, y + 10);

        let cy = y + 30;
        if (quoteLines.length > 0) {
          ctx.fillStyle = '#262320';
          ctx.font = 'italic 13px Georgia, "Times New Roman", serif';
          for (const ql of quoteLines) {
            ctx.fillText(ql, 48, cy);
            cy += 19;
          }
          cy += 4;
        }
        if (commentLines.length > 0) {
          ctx.fillStyle = '#4A443C';
          ctx.font = '400 13px system-ui, -apple-system, sans-serif';
          for (const cl of commentLines) {
            ctx.fillText(cl, 48, cy);
            cy += 18;
          }
        }

        y += cardH + 14;
        cursor += 1;
      }

      const png = await canvasToPngBytes(canvas);
      results.push({ png, widthPt: pageWidthPt, heightPt: Math.round(pageWidthPt * (stageH / stageW)) });
      chunkIdx += 1;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return results;
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function accumulateCompanionStats(
  sheets: CompanionExportSheet[]
): { strokes: number; notes: number; solving: number } {
  let strokes = 0;
  let notes = 0;
  let solving = 0;
  for (const s of sheets) {
    strokes += s.strokes.length;
    notes += s.textNotes.length + (s.plainText ? 1 : 0);
    if (s.kind === 'solving-sheet' || s.kind === 'scratchpad' || s.kind === 'extra-page') {
      solving += 1;
    }
  }
  return { strokes, notes, solving };
}

function computeIndexPageCount(entryCount: number): number {
  if (entryCount <= 19) return 1;
  return 1 + Math.ceil((entryCount - 19) / 26);
}

/**
 * 100% offline, read-only Annotated PDF Exporter.
 * Reads original PDF bytes + all saved annotations + unified solving sheets from IndexedDB
 * without altering or deleting any saved data.
 */
export async function exportBookAsAnnotatedPdf(
  book: BookMetaRecord,
  options: PdfExportOptions = { includeAllBookPages: true },
  onProgress?: (progress: PdfExportProgress) => void
): Promise<PdfExportResult> {
  const layoutMode: PdfExportLayoutMode = options.layoutMode || 'interleaved';
  const scope: PdfExportScope =
    options.scope || (options.includeAllBookPages === false ? 'annotated-only' : 'full');
  const toggles = resolveExportToggles(options.toggles);

  onProgress?.({
    phase: 'loading',
    currentPage: 0,
    totalPages: Math.max(1, book.pageCount),
    message: 'Loading PDF, annotations, and solving sheets...',
  });

  const [pdfBlob, pageDocs, allSolvingSheets] = await Promise.all([
    getLocalPdfBlob(book.id),
    getLocalPagesForBook(book.id),
    getLocalSolvingSheetsForBook(book.id).catch(() => [] as SolvingSheetRecord[]),
  ]);

  if (!pdfBlob && layoutMode !== 'notes-only') {
    throw new Error(
      'The PDF file for this book is not on this device yet. Open or reconnect the PDF first.'
    );
  }

  const pageMap = new Map<number, PageAnnotationDoc>();
  for (const doc of pageDocs) {
    pageMap.set(doc.pageNumber, doc);
  }
  const sheetMap = groupSolvingSheetsByPage(allSolvingSheets);

  let sourceDoc: PDFDocument | null = null;
  let totalSourcePages = Math.max(1, book.pageCount);
  if (pdfBlob && layoutMode !== 'notes-only') {
    const originalBytes = await pdfBlob.arrayBuffer();
    sourceDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
    totalSourcePages = sourceDoc.getPageCount();
  }

  const range = resolveExportPageRange(scope, totalSourcePages, options.rangeStart, options.rangeEnd);
  const filename = buildAnnotatedPdfFilename(book.title, layoutMode);

  // Collect all candidate pages in the chosen scope
  const selectedSourceIndices: number[] = [];
  for (let i = range.start - 1; i < range.end; i++) {
    const pNum = i + 1;
    const doc = pageMap.get(pNum);
    const pageSheets = sheetMap.get(pNum) || [];
    if (scope !== 'annotated-only' || pageHasAnyAnnotations(doc, pageSheets, toggles)) {
      selectedSourceIndices.push(i);
    }
  }

  if (selectedSourceIndices.length === 0 && layoutMode !== 'notes-only') {
    selectedSourceIndices.push(Math.max(0, range.start - 1));
  }

  const digestDocs: PageAnnotationDoc[] = [];
  for (let pNum = range.start; pNum <= range.end; pNum++) {
    const d = pageMap.get(pNum);
    if (d) digestDocs.push(d);
  }
  const digestItems = toggles.includeHighlightDigest
    ? collectHighlightDigestItems(digestDocs, range)
    : [];

  let annotatedSourcePages = 0;
  let companionPagesAdded = 0;
  let solvingSheetsAdded = 0;
  let totalStrokes = 0;
  let totalNotes = 0;

  // Gather companion sheets in order for appendix / separate / notes-only modes
  const gatherAllCompanions = (): Array<{ sheet: CompanionExportSheet; widthPt: number }> => {
    const collected: Array<{ sheet: CompanionExportSheet; widthPt: number }> = [];
    for (let pNum = range.start; pNum <= range.end; pNum++) {
      const doc = pageMap.get(pNum);
      const pageSheets = sheetMap.get(pNum) || [];
      const companions = collectCompanionSheetsForPage(doc, pageSheets, toggles, pNum);
      for (const sheet of companions) {
        collected.push({ sheet, widthPt: 612 });
      }
    }
    return collected;
  };

  // Pure standalone notes-only packet
  if (layoutMode === 'notes-only') {
    const packetDoc = await PDFDocument.create();
    const companions = gatherAllCompanions();
    const notesIndexCount = computeIndexPageCount(companions.length);
    const indexEntries = companions.map((c, idx) => ({
      label: c.sheet.title,
      badge: c.sheet.badge,
      refPage: notesIndexCount + idx + 1,
    }));

    const seenAnnotated = new Set<number>();
    for (const c of companions) {
      seenAnnotated.add(c.sheet.pageNumber);
    }
    for (const item of digestItems) {
      seenAnnotated.add(item.pageNumber);
    }
    annotatedSourcePages = seenAnnotated.size;

    const totalWork = Math.max(1, companions.length + (digestItems.length > 0 ? 1 : 0));
    const coverPages = await renderPacketIndexPages(
      book.title,
      'Standalone Study Notes & Solving Sheets',
      range.summary,
      indexEntries
    );
    for (const cp of coverPages) {
      const embedded = await packetDoc.embedPng(cp.png);
      const p = packetDoc.addPage([cp.widthPt, cp.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: cp.widthPt, height: cp.heightPt });
    }

    for (let i = 0; i < companions.length; i++) {
      const { sheet, widthPt } = companions[i];
      onProgress?.({
        phase: 'rendering',
        currentPage: i + 1,
        totalPages: totalWork,
        message: `Rendering ${sheet.title} (p. ${sheet.pageNumber})...`,
      });
      await yieldToUi();
      const rendered = await renderCompanionSheetPng(sheet, book.title, widthPt);
      const embedded = await packetDoc.embedPng(rendered.png);
      const p = packetDoc.addPage([rendered.widthPt, rendered.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: rendered.widthPt, height: rendered.heightPt });
      companionPagesAdded += 1;
    }

    const cs = accumulateCompanionStats(companions.map((c) => c.sheet));
    totalStrokes = cs.strokes;
    totalNotes = cs.notes;
    solvingSheetsAdded = cs.solving;

    if (digestItems.length > 0) {
      const digestPages = await renderHighlightDigestPages(digestItems, book.title);
      for (const dp of digestPages) {
        const embedded = await packetDoc.embedPng(dp.png);
        const p = packetDoc.addPage([dp.widthPt, dp.heightPt]);
        p.drawImage(embedded, { x: 0, y: 0, width: dp.widthPt, height: dp.heightPt });
        companionPagesAdded += 1;
      }
    }

    onProgress?.({
      phase: 'saving',
      currentPage: totalWork,
      totalPages: totalWork,
      message: 'Packaging your study notes PDF...',
    });
    await yieldToUi();

    const savedBytes = await packetDoc.save();
    const blob = new Blob([new Uint8Array(savedBytes)], { type: 'application/pdf' });
    const stats: PdfExportStats = {
      totalOutputPages: packetDoc.getPageCount(),
      companionOutputPages: companionPagesAdded,
      annotatedSourcePages,
      solvingSheetsAdded,
      totalStrokes,
      totalNotes,
      totalHighlightsWithText: digestItems.length,
      byteSize: blob.size,
    };

    return {
      blob,
      filename,
      totalOutputPages: stats.totalOutputPages,
      annotatedSourcePages,
      companionPagesAdded,
      stats,
      layoutMode,
      scopeSummary: range.summary,
    };
  }

  // Standard PDF-backed modes: interleaved | separate | appendix
  const canReuseSource = scope === 'full' && layoutMode === 'interleaved';
  const outDoc = canReuseSource && sourceDoc ? sourceDoc : await PDFDocument.create();
  let insertCursor = 0;
  const deferredCompanions: Array<{ sheet: CompanionExportSheet; widthPt: number }> = [];

  for (let idx = 0; idx < selectedSourceIndices.length; idx++) {
    const sourceZeroIndex = selectedSourceIndices[idx];
    const pageNum = sourceZeroIndex + 1;
    const pageDocData = pageMap.get(pageNum);
    const pageSheets = sheetMap.get(pageNum) || [];

    if (idx % 12 === 0 || pageHasAnyAnnotations(pageDocData, pageSheets, toggles)) {
      onProgress?.({
        phase: 'rendering',
        currentPage: idx + 1,
        totalPages: selectedSourceIndices.length,
        message: `Processing page ${pageNum} of ${totalSourcePages}...`,
      });
      await yieldToUi();
    }

    let targetPage;
    if (canReuseSource) {
      targetPage = outDoc.getPage(insertCursor);
    } else {
      const [copied] = await outDoc.copyPages(sourceDoc!, [sourceZeroIndex]);
      targetPage = outDoc.addPage(copied);
    }

    const pageRot = resolvePageExportRotation(book, pageNum);
    if (pageRot !== 0) {
      const curRot = targetPage.getRotation().angle;
      targetPage.setRotation(degrees(normalizePdfRotationDeg(curRot + pageRot)));
    }

    if (pageHasAnyAnnotations(pageDocData, pageSheets, toggles)) {
      annotatedSourcePages += 1;
    }

    if (pageDocData) {
      if (toggles.includeInkAndHighlights) totalStrokes += pageDocData.strokes.length;
      if (toggles.includeTextCards) totalNotes += pageDocData.textNotes.length;
    }

    const box = targetPage.getCropBox() || targetPage.getMediaBox();
    const placement = computePdfOverlayPlacement(box, targetPage.getRotation().angle);

    if (pageDocData && pageHasPdfOverlayAnnotations(pageDocData, toggles)) {
      const overlayPng = await renderPageOverlayPng(
        pageDocData,
        placement.visualWidth,
        placement.visualHeight,
        toggles,
        pageRot
      );
      if (overlayPng) {
        const embedded = await outDoc.embedPng(overlayPng);
        targetPage.drawImage(embedded, {
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          rotate: degrees(placement.rotateDeg),
        });
      }
    }

    insertCursor += 1;

    const companions = collectCompanionSheetsForPage(pageDocData, pageSheets, toggles, pageNum);
    const companionWidthPt = Math.max(540, Math.min(720, Math.round(placement.visualWidth)));
    const cs = accumulateCompanionStats(companions);
    totalStrokes += cs.strokes;
    totalNotes += cs.notes;
    solvingSheetsAdded += cs.solving;

    if (layoutMode === 'interleaved') {
      for (const sheet of companions) {
        const rendered = await renderCompanionSheetPng(sheet, book.title, companionWidthPt);
        const embedded = await outDoc.embedPng(rendered.png);
        const newPage = canReuseSource
          ? outDoc.insertPage(insertCursor, [rendered.widthPt, rendered.heightPt])
          : outDoc.addPage([rendered.widthPt, rendered.heightPt]);
        newPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: rendered.widthPt,
          height: rendered.heightPt,
        });
        companionPagesAdded += 1;
        insertCursor += 1;
      }
    } else {
      for (const sheet of companions) {
        deferredCompanions.push({ sheet, widthPt: companionWidthPt });
      }
    }
  }

  let companionBlob: Blob | undefined;
  let companionFilename: string | undefined;

  if (layoutMode === 'interleaved' && digestItems.length > 0) {
    const digestPages = await renderHighlightDigestPages(digestItems, book.title);
    for (const dp of digestPages) {
      const embedded = await outDoc.embedPng(dp.png);
      const p = outDoc.addPage([dp.widthPt, dp.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: dp.widthPt, height: dp.heightPt });
      companionPagesAdded += 1;
    }
  }

  if (layoutMode === 'appendix' && (deferredCompanions.length > 0 || digestItems.length > 0)) {
    const appendixIndexCount = computeIndexPageCount(deferredCompanions.length);
    const startAppendixPage = outDoc.getPageCount() + appendixIndexCount + 1;
    const indexEntries = deferredCompanions.map((c, idx) => ({
      label: c.sheet.title,
      badge: c.sheet.badge,
      refPage: startAppendixPage + idx,
    }));
    const dividerPages = await renderPacketIndexPages(
      book.title,
      'Study Notes & Solving Sheets Appendix',
      range.summary,
      indexEntries
    );
    for (const dp of dividerPages) {
      const embedded = await outDoc.embedPng(dp.png);
      const p = outDoc.addPage([dp.widthPt, dp.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: dp.widthPt, height: dp.heightPt });
      companionPagesAdded += 1;
    }
    for (const { sheet, widthPt } of deferredCompanions) {
      const rendered = await renderCompanionSheetPng(sheet, book.title, widthPt);
      const embedded = await outDoc.embedPng(rendered.png);
      const p = outDoc.addPage([rendered.widthPt, rendered.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: rendered.widthPt, height: rendered.heightPt });
      companionPagesAdded += 1;
    }
    if (digestItems.length > 0) {
      const digestPages = await renderHighlightDigestPages(digestItems, book.title);
      for (const dp of digestPages) {
        const embedded = await outDoc.embedPng(dp.png);
        const p = outDoc.addPage([dp.widthPt, dp.heightPt]);
        p.drawImage(embedded, { x: 0, y: 0, width: dp.widthPt, height: dp.heightPt });
        companionPagesAdded += 1;
      }
    }
  }

  if (layoutMode === 'separate' && (deferredCompanions.length > 0 || digestItems.length > 0)) {
    const notesDoc = await PDFDocument.create();
    const separateIndexCount = computeIndexPageCount(deferredCompanions.length);
    const indexEntries = deferredCompanions.map((c, idx) => ({
      label: c.sheet.title,
      badge: c.sheet.badge,
      refPage: separateIndexCount + idx + 1,
    }));
    const coverPages = await renderPacketIndexPages(
      book.title,
      'Companion Study Notes & Solving Sheets',
      range.summary,
      indexEntries
    );
    for (const cp of coverPages) {
      const embedded = await notesDoc.embedPng(cp.png);
      const p = notesDoc.addPage([cp.widthPt, cp.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: cp.widthPt, height: cp.heightPt });
    }
    for (const { sheet, widthPt } of deferredCompanions) {
      const rendered = await renderCompanionSheetPng(sheet, book.title, widthPt);
      const embedded = await notesDoc.embedPng(rendered.png);
      const p = notesDoc.addPage([rendered.widthPt, rendered.heightPt]);
      p.drawImage(embedded, { x: 0, y: 0, width: rendered.widthPt, height: rendered.heightPt });
      companionPagesAdded += 1;
    }
    if (digestItems.length > 0) {
      const digestPages = await renderHighlightDigestPages(digestItems, book.title);
      for (const dp of digestPages) {
        const embedded = await notesDoc.embedPng(dp.png);
        const p = notesDoc.addPage([dp.widthPt, dp.heightPt]);
        p.drawImage(embedded, { x: 0, y: 0, width: dp.widthPt, height: dp.heightPt });
        companionPagesAdded += 1;
      }
    }
    const notesBytes = await notesDoc.save();
    companionBlob = new Blob([new Uint8Array(notesBytes)], { type: 'application/pdf' });
    companionFilename = buildCompanionPdfFilename(book.title);
  }

  onProgress?.({
    phase: 'saving',
    currentPage: selectedSourceIndices.length,
    totalPages: selectedSourceIndices.length,
    message: 'Packaging your annotated PDF file...',
  });
  await yieldToUi();

  const savedBytes = await outDoc.save();
  const safeBytes = new Uint8Array(savedBytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });

  const stats: PdfExportStats = {
    totalOutputPages: outDoc.getPageCount(),
    companionOutputPages: companionPagesAdded,
    annotatedSourcePages,
    solvingSheetsAdded,
    totalStrokes,
    totalNotes,
    totalHighlightsWithText: digestItems.length,
    byteSize: blob.size + (companionBlob?.size || 0),
  };

  return {
    blob,
    filename,
    companionBlob,
    companionFilename,
    totalOutputPages: stats.totalOutputPages,
    annotatedSourcePages,
    companionPagesAdded,
    stats,
    layoutMode,
    scopeSummary: range.summary,
  };
}

export function triggerBrowserPdfDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 15000);
}

function drawEnhancedNotebookPaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scaleFactor: number,
  params: {
    paperStyle: PaperStyle;
    paperColor?: PaperColor;
    lineSpacing?: PaperSpacing;
    showMarginLine?: boolean;
  }
) {
  const palette = getPaperColorPalette(params.paperColor);
  const spacing = getPaperSpacingSpec(params.lineSpacing);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (params.paperStyle === 'lined') {
    const step = spacing.linePx * scaleFactor;
    const topOffset = 28 * scaleFactor;
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = Math.max(1, scaleFactor * 0.9);
    ctx.beginPath();
    for (let y = topOffset; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    if (params.showMarginLine) {
      const mx = 68 * scaleFactor;
      ctx.strokeStyle = palette.margin;
      ctx.lineWidth = Math.max(1, scaleFactor * 1.2);
      ctx.beginPath();
      ctx.moveTo(mx, 0);
      ctx.lineTo(mx, height);
      ctx.stroke();
    }
    return;
  }

  if (params.paperStyle === 'dotted') {
    const step = spacing.dotPx * scaleFactor;
    const radius = Math.max(1, 1.3 * scaleFactor);
    ctx.fillStyle = palette.dot;
    for (let y = step * 0.5; y < height; y += step) {
      for (let x = step * 0.5; x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (params.paperStyle === 'grid') {
    const minor = spacing.gridPx * scaleFactor;
    const major = spacing.gridMajorPx * scaleFactor;

    ctx.strokeStyle = palette.line;
    ctx.lineWidth = Math.max(0.75, scaleFactor * 0.75);
    ctx.beginPath();
    for (let x = minor; x < width; x += minor) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = minor; y < height; y += minor) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    ctx.strokeStyle = palette.majorLine;
    ctx.lineWidth = Math.max(1, scaleFactor * 1.05);
    ctx.beginPath();
    for (let x = major; x < width; x += major) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = major; y < height; y += major) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }
}

export async function exportNotebookToPdf(
  notebook: BookMetaRecord,
  sheets?: SolvingSheetRecord[]
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  const sourceSheets = sheets ?? (await getLocalSolvingSheetsForBook(notebook.id));
  const activeSheets = sourceSheets
    .filter((s) => !s.archived)
    .slice()
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  if (activeSheets.length === 0) {
    throw new Error('This notebook has no active sheets to export yet.');
  }

  const pdfDoc = await PDFDocument.create();
  const safeBase =
    notebook.title
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'Notebook';

  const renderScale = 2;
  for (const sheet of activeSheets) {
    const orientation = sheet.orientation ?? notebook.notebookMeta?.defaultOrientation ?? 'portrait';
    const basePtWidth = orientation === 'landscape' ? 792 : 612;
    const dims = computeNotebookSheetDimensions({
      orientation,
      heightScale: sheet.heightScale,
      baseWidthPx: basePtWidth,
    });
    const ptW = dims.widthPx;
    const ptH = dims.heightPx;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(ptW * renderScale);
    canvas.height = Math.round(ptH * renderScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    drawEnhancedNotebookPaper(ctx, canvas.width, canvas.height, renderScale, {
      paperStyle: sheet.paperStyle,
      paperColor: sheet.paperColor ?? notebook.notebookMeta?.defaultPaperColor ?? 'cream',
      lineSpacing: sheet.lineSpacing ?? notebook.notebookMeta?.defaultLineSpacing ?? 'normal',
      showMarginLine: sheet.showMarginLine ?? notebook.notebookMeta?.defaultShowMarginLine ?? false,
    });

    for (const stroke of sheet.strokes) {
      drawStrokeOnCanvas(ctx, stroke, canvas.width, canvas.height, true, 0);
    }
    drawTextNotesOnCanvas(ctx, sheet.textNotes, canvas.width, canvas.height, 0);

    // Subtle archival footer label
    const palette = getPaperColorPalette(sheet.paperColor ?? notebook.notebookMeta?.defaultPaperColor);
    ctx.save();
    ctx.font = `${10 * renderScale}px Georgia, serif`;
    ctx.fillStyle = palette.isDark ? 'rgba(250,248,244,0.45)' : 'rgba(90,82,72,0.5)';
    ctx.fillText(
      `${notebook.title} — ${sheet.title}`,
      20 * renderScale,
      canvas.height - 14 * renderScale
    );
    ctx.restore();

    const pngBytes = await canvasToPngBytes(canvas);
    const embedded = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([ptW, ptH]);
    page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
  }

  const bytes = await pdfDoc.save();
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  return {
    blob,
    filename: `${safeBase}.pdf`,
    pageCount: pdfDoc.getPageCount(),
  };
}


