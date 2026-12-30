import { generateId } from './format';
import { normalizeScratchpadSheets } from './studySpaceEngine';
import type {
  PageAnnotationDoc,
  PaperStyle,
  SolvingSheetRecord,
} from './types';

function roundNorm(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
}

export function hasSheetContent(sheet: Pick<SolvingSheetRecord, 'strokes' | 'textNotes'>): boolean {
  if (sheet.strokes.length > 0) return true;
  return sheet.textNotes.some((n) => typeof n.text === 'string' && n.text.trim().length > 0);
}

/**
 * Deterministic ID for legacy scratchpad/extra-page projections so repeated merges
 * never duplicate records across devices or offline sessions.
 */
export function buildLegacyScratchpadSheetId(pageNumber: number, rawId: string): string {
  const safe = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80) || 'default';
  return `lsp_p${Math.max(1, Math.floor(pageNumber))}_${safe}`;
}

export function buildLegacyExtraPageSheetId(pageNumber: number, rawId: string): string {
  const safe = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80) || 'page';
  return `lep_p${Math.max(1, Math.floor(pageNumber))}_${safe}`;
}

export function projectLegacySolvingSheets(
  pageDoc: PageAnnotationDoc | null | undefined
): SolvingSheetRecord[] {
  if (!pageDoc) return [];
  const bookId = pageDoc.bookId;
  const pageNumber = Math.max(1, Math.floor(pageDoc.pageNumber || 1));
  const projected: SolvingSheetRecord[] = [];
  let order = 0;

  if (pageDoc.scratchpad) {
    const padSheets = normalizeScratchpadSheets(pageDoc.scratchpad);
    for (const s of padSheets) {
      if (s.strokes.length === 0 && s.textNotes.length === 0 && padSheets.length === 1) {
        // Skip empty default legacy placeholder scratchpad so pages stay uncluttered
        continue;
      }
      projected.push({
        id: buildLegacyScratchpadSheetId(pageNumber, s.id),
        bookId,
        pageNumber,
        title: s.title?.trim() || `Q${order + 1}`,
        order,
        paperStyle: s.paperStyle || 'lined',
        heightScale: Math.max(1, Math.min(4, s.heightScale || pageDoc.scratchpad.heightScale || 1.5)),
        sourceKind: 'scratchpad',
        strokes: Array.isArray(s.strokes) ? s.strokes : [],
        textNotes: Array.isArray(s.textNotes) ? s.textNotes : [],
        archived: false,
        ...(pageDoc.ownerId ? { ownerId: pageDoc.ownerId } : {}),
        createdAt: s.createdAt || pageDoc.scratchpad.updatedAt || pageDoc.updatedAt || 0,
        updatedAt: s.updatedAt || pageDoc.scratchpad.updatedAt || pageDoc.updatedAt || 0,
      });
      order += 1;
    }
  }

  if (Array.isArray(pageDoc.extraPages)) {
    pageDoc.extraPages.forEach((ep, idx) => {
      projected.push({
        id: buildLegacyExtraPageSheetId(pageNumber, ep.id),
        bookId,
        pageNumber,
        title: ep.title?.trim() || `Study Sheet ${idx + 1}`,
        order,
        paperStyle: ep.paperStyle || 'lined',
        heightScale: 1.25,
        sourceKind: 'extra-page',
        strokes: Array.isArray(ep.strokes) ? ep.strokes : [],
        textNotes: Array.isArray(ep.textNotes) ? ep.textNotes : [],
        archived: false,
        ...(pageDoc.ownerId ? { ownerId: pageDoc.ownerId } : {}),
        createdAt: ep.createdAt || pageDoc.updatedAt || 0,
        updatedAt: ep.updatedAt || pageDoc.updatedAt || 0,
      });
      order += 1;
    });
  }

  return projected;
}

/**
 * Non-destructively merges legacy inline scratchpad/extraPages with independent
 * SolvingSheetRecord items stored in IndexedDB / Firestore's `sheets` subcollection.
 * Newer `updatedAt` wins on ID collision so edits and soft-archives always stick.
 */
export function mergeLegacyAndUnifiedSheets(
  pageDoc: PageAnnotationDoc | null | undefined,
  unifiedSheets: ReadonlyArray<SolvingSheetRecord>,
  includeArchived = false
): SolvingSheetRecord[] {
  const byId = new Map<string, SolvingSheetRecord>();

  for (const legacy of projectLegacySolvingSheets(pageDoc)) {
    byId.set(legacy.id, legacy);
  }

  for (const sheet of unifiedSheets) {
    const existing = byId.get(sheet.id);
    if (!existing || (sheet.updatedAt || 0) >= (existing.updatedAt || 0)) {
      byId.set(sheet.id, sheet);
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });

  if (includeArchived) return merged;
  return merged.filter((s) => !s.archived);
}

export function createUnifiedSolvingSheet(params: {
  bookId: string;
  pageNumber: number;
  existingSheets: ReadonlyArray<SolvingSheetRecord>;
  title?: string;
  paperStyle?: PaperStyle;
  heightScale?: number;
  ownerId?: string;
}): SolvingSheetRecord {
  const now = Date.now();
  const activeCount = params.existingSheets.filter((s) => !s.archived).length;
  const maxOrder = params.existingSheets.reduce(
    (max, s) => (Number.isFinite(s.order) && s.order > max ? s.order : max),
    -1
  );

  return {
    id: generateId('sht'),
    bookId: params.bookId,
    pageNumber: Math.max(1, Math.floor(params.pageNumber)),
    title: params.title?.trim() || `Sheet ${activeCount + 1}`,
    order: maxOrder + 1,
    paperStyle: params.paperStyle || 'lined',
    heightScale: Math.max(1, Math.min(4, params.heightScale || 1.5)),
    sourceKind: 'unified',
    strokes: [],
    textNotes: [],
    archived: false,
    ...(params.ownerId ? { ownerId: params.ownerId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function duplicateSolvingSheet(
  source: SolvingSheetRecord,
  nextOrder: number,
  ownerId?: string
): SolvingSheetRecord {
  const now = Date.now();
  const baseTitle = source.title.replace(/\s*\(copy\)$/i, '').trim() || 'Sheet';
  return {
    ...source,
    id: generateId('sht'),
    title: `${baseTitle} (copy)`,
    order: Math.max(0, Math.floor(nextOrder)),
    sourceKind: 'unified',
    strokes: source.strokes.map((s) => ({
      ...s,
      id: generateId('stk'),
      points: s.points.map((p) => ({ ...p })),
      ...(s.rects ? { rects: s.rects.map((r) => ({ ...r })) } : {}),
    })),
    textNotes: source.textNotes.map((n) => ({
      ...n,
      id: generateId('txt'),
      createdAt: now,
      updatedAt: now,
    })),
    archived: false,
    ...(ownerId || source.ownerId ? { ownerId: ownerId || source.ownerId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Assigns clean sequential `order` values matching `orderedIds`, returning only the
 * sheets whose order actually changed so cloud sync writes stay minimal.
 */
export function reorderSolvingSheets(
  sheets: ReadonlyArray<SolvingSheetRecord>,
  orderedIds: ReadonlyArray<string>
): { all: SolvingSheetRecord[]; changed: SolvingSheetRecord[] } {
  const byId = new Map<string, SolvingSheetRecord>();
  for (const s of sheets) byId.set(s.id, s);

  const seen = new Set<string>();
  const ordered: SolvingSheetRecord[] = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  for (const s of sheets) {
    if (!seen.has(s.id)) ordered.push(s);
  }

  const now = Date.now();
  const changed: SolvingSheetRecord[] = [];
  const all = ordered.map((sheet, index) => {
    if (sheet.order === index) return sheet;
    const updated: SolvingSheetRecord = {
      ...sheet,
      order: index,
      updatedAt: now,
    };
    changed.push(updated);
    return updated;
  });

  return { all, changed };
}

export { analyzeSheetHeightShrink, type SheetHeightShrinkAnalysis } from './studySpaceEngine';

/**
 * Anchor-safe height multiplier change (1x..4x) so strokes, highlight rects, and
 * text notes stay locked at the exact same vertical writing position.
 */
export function rescaleUnifiedSheetHeight(
  sheet: SolvingSheetRecord,
  nextHeightScale: number
): SolvingSheetRecord {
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
      ...(typeof note.height === 'number' ? { height: roundNorm(note.height * ratio) } : {}),
    })),
    updatedAt: Date.now(),
  };
}

export const SHEET_HEIGHT_PRESETS = [1, 2, 3, 4] as const;
export type SheetHeightPreset = (typeof SHEET_HEIGHT_PRESETS)[number];

/**
 * Maps any stored height multiplier (including legacy 1.5x defaults) cleanly onto
 * the unified 1x..4x UI presets so every bar and drawer highlights the same button.
 */
export function normalizeSheetHeightPreset(scale: number | undefined): SheetHeightPreset {
  const safe = Number.isFinite(scale) ? Math.max(1, Math.min(4, Number(scale))) : 2;
  if (safe === 1.5) return 2;
  const rounded = Math.round(safe);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  if (rounded === 3) return 3;
  return 4;
}

/**
 * Determines whether selecting or creating a solving sheet updates the side-by-side
 * Split drawer or opens full-page in the main PDF stage. Never hijacks the PDF stage
 * while Split Scratchpad is open unless explicitly requested as 'full'.
 */
export function resolveSheetSelectionTarget(
  requested: 'split' | 'full' | 'auto',
  splitOpen: boolean
): 'split' | 'full' {
  if (requested === 'split') return 'split';
  if (requested === 'full') return 'full';
  return splitOpen ? 'split' : 'full';
}

export interface SheetHistorySnapshot {
  paperStyle: PaperStyle;
  heightScale: number;
  strokes: SolvingSheetRecord['strokes'];
  textNotes: SolvingSheetRecord['textNotes'];
}

export function createSheetHistorySnapshot(sheet: SolvingSheetRecord): SheetHistorySnapshot {
  return {
    paperStyle: sheet.paperStyle,
    heightScale: sheet.heightScale,
    strokes: sheet.strokes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
      ...(s.rects ? { rects: s.rects.map((r) => ({ ...r })) } : {}),
    })),
    textNotes: sheet.textNotes.map((n) => ({ ...n })),
  };
}

export function applySheetHistorySnapshot(
  sheet: SolvingSheetRecord,
  snapshot: SheetHistorySnapshot,
  now = Date.now()
): SolvingSheetRecord {
  return {
    ...sheet,
    paperStyle: snapshot.paperStyle,
    heightScale: snapshot.heightScale,
    strokes: snapshot.strokes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
      ...(s.rects ? { rects: s.rects.map((r) => ({ ...r })) } : {}),
    })),
    textNotes: snapshot.textNotes.map((n) => ({ ...n })),
    updatedAt: now,
  };
}

export function pushSheetHistorySnapshot(
  stack: ReadonlyArray<SheetHistorySnapshot>,
  snapshot: SheetHistorySnapshot,
  maxLen = 40
): SheetHistorySnapshot[] {
  const safeMax = Math.max(1, maxLen);
  return [...stack.slice(-(safeMax - 1)), snapshot];
}

