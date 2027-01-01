import type { CSSProperties } from 'react';
import type {
  BookMetaRecord,
  BookScope,
  CloudSyncBadgeStatus,
  NotebookMeta,
  PaperColor,
  PaperSpacing,
  PaperStyle,
  SheetOrientation,
  SolvingSheetRecord,
} from './types';
import { sanitizeId } from './validation';

export interface PaperColorPalette {
  id: PaperColor;
  label: string;
  bg: string;
  line: string;
  dot: string;
  majorLine: string;
  margin: string;
  inkDefault: string;
  swatchBorder: string;
  isDark: boolean;
}

export const PAPER_COLOR_OPTIONS: ReadonlyArray<PaperColorPalette> = [
  {
    id: 'white',
    label: 'Paper White',
    bg: '#FFFFFF',
    line: 'rgba(148, 163, 184, 0.34)',
    dot: 'rgba(100, 116, 139, 0.42)',
    majorLine: 'rgba(100, 116, 139, 0.28)',
    margin: 'rgba(185, 28, 28, 0.28)',
    inkDefault: '#1B1917',
    swatchBorder: '#D6D0C4',
    isDark: false,
  },
  {
    id: 'cream',
    label: 'Warm Cream',
    bg: '#FAF6EC',
    line: 'rgba(162, 138, 98, 0.32)',
    dot: 'rgba(128, 108, 76, 0.42)',
    majorLine: 'rgba(128, 108, 76, 0.28)',
    margin: 'rgba(153, 56, 48, 0.28)',
    inkDefault: '#1B1917',
    swatchBorder: '#DFD5C2',
    isDark: false,
  },
  {
    id: 'sepia',
    label: 'Archival Sepia',
    bg: '#F2E7D3',
    line: 'rgba(133, 102, 64, 0.30)',
    dot: 'rgba(110, 84, 52, 0.42)',
    majorLine: 'rgba(110, 84, 52, 0.26)',
    margin: 'rgba(140, 48, 40, 0.30)',
    inkDefault: '#231C16',
    swatchBorder: '#D4C2A5',
    isDark: false,
  },
  {
    id: 'sage',
    label: 'Soft Sage',
    bg: '#EDF3EC',
    line: 'rgba(72, 108, 86, 0.26)',
    dot: 'rgba(64, 96, 76, 0.38)',
    majorLine: 'rgba(64, 96, 76, 0.24)',
    margin: 'rgba(145, 76, 68, 0.26)',
    inkDefault: '#19231D',
    swatchBorder: '#C7D6C4',
    isDark: false,
  },
  {
    id: 'mist',
    label: 'Cool Mist',
    bg: '#EDF2F7',
    line: 'rgba(71, 98, 130, 0.26)',
    dot: 'rgba(64, 88, 118, 0.38)',
    majorLine: 'rgba(64, 88, 118, 0.24)',
    margin: 'rgba(162, 74, 78, 0.26)',
    inkDefault: '#18212B',
    swatchBorder: '#C5D2DF',
    isDark: false,
  },
  {
    id: 'slate',
    label: 'Night Slate',
    bg: '#1F242B',
    line: 'rgba(148, 163, 184, 0.20)',
    dot: 'rgba(203, 213, 225, 0.30)',
    majorLine: 'rgba(203, 213, 225, 0.20)',
    margin: 'rgba(248, 113, 113, 0.32)',
    inkDefault: '#FAF8F4',
    swatchBorder: '#3B424D',
    isDark: true,
  },
] as const;

export interface PaperSpacingSpec {
  id: PaperSpacing;
  label: string;
  linePx: number;
  dotPx: number;
  gridPx: number;
  gridMajorPx: number;
}

export const PAPER_SPACING_OPTIONS: ReadonlyArray<PaperSpacingSpec> = [
  {
    id: 'compact',
    label: 'Compact',
    linePx: 24,
    dotPx: 18,
    gridPx: 18,
    gridMajorPx: 90,
  },
  {
    id: 'normal',
    label: 'Standard',
    linePx: 32,
    dotPx: 24,
    gridPx: 24,
    gridMajorPx: 120,
  },
  {
    id: 'wide',
    label: 'Wide',
    linePx: 42,
    dotPx: 32,
    gridPx: 32,
    gridMajorPx: 128,
  },
] as const;

export type NotebookStarterId = 'mixed' | 'lined' | 'dotted' | 'grid' | 'blank';
export type NotebookStarterTemplate = NotebookStarterId;

export interface NotebookStarterOption {
  id: NotebookStarterId;
  label: string;
  description: string;
  defaultPaperStyle: PaperStyle;
  sheetStyles: PaperStyle[];
}

export const NOTEBOOK_STARTER_OPTIONS: ReadonlyArray<NotebookStarterOption> = [
  {
    id: 'mixed',
    label: 'Mixed Pack',
    description: 'Starts with Dots, Lined, and Graph sheets ready to mix.',
    defaultPaperStyle: 'lined',
    sheetStyles: ['dotted', 'lined', 'grid'],
  },
  {
    id: 'lined',
    label: 'Lined Notes',
    description: 'Classic ruled paper for lectures and reading summaries.',
    defaultPaperStyle: 'lined',
    sheetStyles: ['lined'],
  },
  {
    id: 'dotted',
    label: 'Dot Grid',
    description: 'Subtle dots for bullet notes, sketches, and layouts.',
    defaultPaperStyle: 'dotted',
    sheetStyles: ['dotted'],
  },
  {
    id: 'grid',
    label: 'Graph Paper',
    description: 'Major & minor squares for math, diagrams, and charts.',
    defaultPaperStyle: 'grid',
    sheetStyles: ['grid'],
  },
  {
    id: 'blank',
    label: 'Blank Canvas',
    description: 'Unruled archival sheet for freehand mind maps and drafts.',
    defaultPaperStyle: 'blank',
    sheetStyles: ['blank'],
  },
] as const;

export const NOTEBOOK_COVER_COLORS = [
  '#1B3A32',
  '#6E2B2A',
  '#1E2D45',
  '#8C6D3F',
  '#4A443C',
  '#3F3147',
] as const;

export function getPaperColorPalette(color: PaperColor | undefined): PaperColorPalette {
  const found = PAPER_COLOR_OPTIONS.find((opt) => opt.id === color);
  return found ?? PAPER_COLOR_OPTIONS[1]; // Warm Cream default
}

export function getPaperSpacingSpec(spacing: PaperSpacing | undefined): PaperSpacingSpec {
  const found = PAPER_SPACING_OPTIONS.find((opt) => opt.id === spacing);
  return found ?? PAPER_SPACING_OPTIONS[1]; // Standard default
}

export function isNotebookRecord(book: Pick<BookMetaRecord, 'kind'> | null | undefined): boolean {
  return book?.kind === 'notebook';
}

export function getNotebookDefaultStyleLabel(style: PaperStyle | undefined): string {
  switch (style) {
    case 'blank':
      return 'Blank';
    case 'dotted':
      return 'Dots';
    case 'grid':
      return 'Graph';
    case 'lined':
    default:
      return 'Lined';
  }
}

export function makeNotebookId(prefix = 'nb'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now().toString(36)}_${rand}`);
}

export function makeNotebookSheetId(prefix = 'nbs'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now().toString(36)}_${rand}`);
}

export function createNotebookRecord(params: {
  id?: string;
  title: string;
  scope: BookScope;
  subjectId: string;
  unitId?: string;
  lessonId?: string;
  initialSheetCount?: number;
  notebookMeta: NotebookMeta;
  ownerId?: string;
  now?: number;
}): BookMetaRecord {
  const now = params.now ?? Date.now();
  const safeScope = params.scope;
  return {
    id: sanitizeId(params.id || makeNotebookId()),
    title: params.title.trim() || 'Untitled Notebook',
    kind: 'notebook',
    notebookMeta: {
      defaultPaperStyle: params.notebookMeta.defaultPaperStyle,
      defaultPaperColor: params.notebookMeta.defaultPaperColor,
      defaultLineSpacing: params.notebookMeta.defaultLineSpacing,
      defaultOrientation: params.notebookMeta.defaultOrientation,
      ...(typeof params.notebookMeta.defaultShowMarginLine === 'boolean'
        ? { defaultShowMarginLine: params.notebookMeta.defaultShowMarginLine }
        : {}),
      ...(params.notebookMeta.coverColor ? { coverColor: params.notebookMeta.coverColor } : {}),
    },
    fileName: '',
    fileSize: 0,
    pageCount: Math.max(1, params.initialSheetCount ?? 1),
    scope: safeScope,
    subjectId: params.subjectId,
    ...(safeScope !== 'subject' && params.unitId ? { unitId: params.unitId } : {}),
    ...(safeScope === 'lesson' && params.lessonId ? { lessonId: params.lessonId } : {}),
    lastPage: 1,
    bookmarks: [],
    ...(params.ownerId ? { ownerId: params.ownerId } : {}),
    updatedAt: now,
  };
}

export function createNotebookSheet(params: {
  id?: string;
  bookId: string;
  order: number;
  title?: string;
  paperStyle: PaperStyle;
  paperColor?: PaperColor;
  lineSpacing?: PaperSpacing;
  orientation?: SheetOrientation;
  showMarginLine?: boolean;
  heightScale?: number;
  ownerId?: string;
  now?: number;
}): SolvingSheetRecord {
  const now = params.now ?? Date.now();
  const safeOrder = Math.max(0, Math.floor(params.order));
  const styleLabel = getNotebookDefaultStyleLabel(params.paperStyle);
  const clampedHeight = Math.max(1, Math.min(4, Number(params.heightScale) || 1.4));
  return {
    id: sanitizeId(params.id || makeNotebookSheetId()),
    bookId: sanitizeId(params.bookId),
    pageNumber: 1,
    title: params.title?.trim() || `${styleLabel} Sheet ${safeOrder + 1}`,
    order: safeOrder,
    paperStyle: params.paperStyle,
    heightScale: clampedHeight,
    paperColor: params.paperColor ?? 'cream',
    lineSpacing: params.lineSpacing ?? 'normal',
    orientation: params.orientation ?? 'portrait',
    showMarginLine:
      params.showMarginLine !== undefined
        ? params.showMarginLine
        : params.paperStyle === 'lined',
    sourceKind: 'notebook',
    strokes: [],
    textNotes: [],
    archived: false,
    ...(params.ownerId ? { ownerId: params.ownerId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function createNotebookStarterSheets(params: {
  bookId: string;
  starterId?: NotebookStarterId;
  template?: NotebookStarterTemplate;
  paperColor: PaperColor;
  lineSpacing: PaperSpacing;
  orientation: SheetOrientation;
  showMarginLine?: boolean;
  ownerId?: string;
  now?: number;
}): SolvingSheetRecord[] {
  const resolvedId = params.starterId ?? params.template ?? 'mixed';
  const showMargin = Boolean(params.showMarginLine);
  const option =
    NOTEBOOK_STARTER_OPTIONS.find((item) => item.id === resolvedId) ??
    NOTEBOOK_STARTER_OPTIONS[0];
  const baseNow = params.now ?? Date.now();
  return option.sheetStyles.map((style, idx) =>
    createNotebookSheet({
      bookId: params.bookId,
      order: idx,
      title:
        option.id === 'mixed'
          ? `${getNotebookDefaultStyleLabel(style)} Sheet`
          : `${getNotebookDefaultStyleLabel(style)} Sheet ${idx + 1}`,
      paperStyle: style,
      paperColor: params.paperColor,
      lineSpacing: params.lineSpacing,
      orientation: params.orientation,
      showMarginLine: style === 'lined' ? showMargin : false,
      heightScale: 1.4,
      ownerId: params.ownerId,
      now: baseNow + idx,
    })
  );
}

export function duplicateNotebookSheet(
  source: SolvingSheetRecord,
  allSheets: SolvingSheetRecord[],
  now = Date.now()
): { created: SolvingSheetRecord; updated: SolvingSheetRecord[] } {
  const activeSorted = allSheets
    .filter((s) => !s.archived)
    .slice()
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const archived = allSheets.filter((s) => s.archived);

  const insertIdx = activeSorted.findIndex((s) => s.id === source.id);
  const safeInsertIdx = insertIdx >= 0 ? insertIdx + 1 : activeSorted.length;

  const copyId = makeNotebookSheetId();
  const created: SolvingSheetRecord = {
    ...source,
    id: copyId,
    title: `${source.title} (Copy)`,
    order: safeInsertIdx,
    archived: false,
    strokes: source.strokes.map((st, idx) => ({
      ...st,
      id: sanitizeId(`${st.id.slice(0, 48)}_c${idx}_${now.toString(36).slice(-4)}`),
      points: st.points.map((pt) => ({ ...pt })),
      ...(st.rects ? { rects: st.rects.map((r) => ({ ...r })) } : {}),
    })),
    textNotes: source.textNotes.map((tn, idx) => ({
      ...tn,
      id: sanitizeId(`${tn.id.slice(0, 48)}_c${idx}_${now.toString(36).slice(-4)}`),
      createdAt: now,
      updatedAt: now,
    })),
    createdAt: now,
    updatedAt: now,
  };

  const nextActive = [
    ...activeSorted.slice(0, safeInsertIdx),
    created,
    ...activeSorted.slice(safeInsertIdx),
  ].map((sheet, idx) =>
    sheet.order === idx ? sheet : { ...sheet, order: idx, updatedAt: now }
  );

  return { created, updated: [...nextActive, ...archived] };
}

export function reorderNotebookSheets(
  allSheets: SolvingSheetRecord[],
  sheetId: string,
  direction: 'up' | 'down',
  now = Date.now()
): { updated: SolvingSheetRecord[]; changed: SolvingSheetRecord[] } {
  const activeSorted = allSheets
    .filter((s) => !s.archived)
    .slice()
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const archived = allSheets.filter((s) => s.archived);

  const index = activeSorted.findIndex((s) => s.id === sheetId);
  if (index < 0) return { updated: allSheets, changed: [] };

  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= activeSorted.length) {
    return { updated: allSheets, changed: [] };
  }

  const nextActive = activeSorted.slice();
  const [moved] = nextActive.splice(index, 1);
  nextActive.splice(target, 0, moved);

  const changed: SolvingSheetRecord[] = [];
  const normalized = nextActive.map((sheet, idx) => {
    if (sheet.order === idx) return sheet;
    const patched: SolvingSheetRecord = { ...sheet, order: idx, updatedAt: now };
    changed.push(patched);
    return patched;
  });

  return { updated: [...normalized, ...archived], changed };
}

export function computeNotebookSheetDimensions(params: {
  orientation?: SheetOrientation;
  heightScale?: number;
  baseWidthPx?: number;
}): { widthPx: number; heightPx: number; aspectRatio: number } {
  const orientation = params.orientation ?? 'portrait';
  const heightScale = Math.max(1, Math.min(4, Number(params.heightScale) || 1.4));
  const baseWidth = Math.max(
    420,
    params.baseWidthPx ?? (orientation === 'landscape' ? 1040 : 820)
  );
  const baseUnitHeight = orientation === 'landscape' ? baseWidth * 0.62 : baseWidth * 0.72;
  const heightPx = Math.round(baseUnitHeight * heightScale);
  return {
    widthPx: Math.round(baseWidth),
    heightPx,
    aspectRatio: baseWidth / heightPx,
  };
}

export function getEnhancedPaperBackgroundStyle(params: {
  paperStyle: PaperStyle;
  paperColor?: PaperColor;
  lineSpacing?: PaperSpacing;
  showMarginLine?: boolean;
  zoom?: number;
}): CSSProperties {
  const palette = getPaperColorPalette(params.paperColor);
  const spacing = getPaperSpacingSpec(params.lineSpacing);
  const scale = params.zoom && Number.isFinite(params.zoom) && params.zoom > 0 ? params.zoom : 1;
  const linePx = Math.max(8, Math.round(spacing.linePx * scale));
  const dotPx = Math.max(8, Math.round(spacing.dotPx * scale));
  const gridPx = Math.max(8, Math.round(spacing.gridPx * scale));
  const gridMajorPx = Math.max(gridPx * 2, Math.round(spacing.gridMajorPx * scale));
  const marginX = Math.round(67 * scale);
  const topOffset = Math.round(28 * scale);
  const style: CSSProperties = {
    backgroundColor: palette.bg,
  };

  if (params.paperStyle === 'lined') {
    const layers: string[] = [];
    const sizes: string[] = [];
    const positions: string[] = [];
    const repeats: string[] = [];

    if (params.showMarginLine) {
      layers.push(`linear-gradient(to right, transparent ${marginX}px, ${palette.margin} ${marginX}px, ${palette.margin} ${marginX + 1.5}px, transparent ${marginX + 1.5}px)`);
      sizes.push('100% 100%');
      positions.push('0 0');
      repeats.push('no-repeat');
    }

    layers.push(`repeating-linear-gradient(to bottom, transparent 0, transparent ${linePx - 1}px, ${palette.line} ${linePx - 1}px, ${palette.line} ${linePx}px)`);
    sizes.push(`100% ${linePx}px`);
    positions.push(`0 ${topOffset}px`);
    repeats.push('repeat');

    style.backgroundImage = layers.join(', ');
    style.backgroundSize = sizes.join(', ');
    style.backgroundPosition = positions.join(', ');
    style.backgroundRepeat = repeats.join(', ');
    return style;
  }

  if (params.paperStyle === 'dotted') {
    style.backgroundImage = `radial-gradient(${palette.dot} 1.3px, transparent 1.3px)`;
    style.backgroundSize = `${dotPx}px ${dotPx}px`;
    style.backgroundPosition = `${Math.round(dotPx / 2)}px ${Math.round(dotPx / 2)}px`;
    return style;
  }

  if (params.paperStyle === 'grid') {
    style.backgroundImage = [
      `linear-gradient(to right, ${palette.majorLine} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${palette.majorLine} 1px, transparent 1px)`,
      `linear-gradient(to right, ${palette.line} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${palette.line} 1px, transparent 1px)`,
    ].join(', ');
    style.backgroundSize = [
      `${gridMajorPx}px ${gridMajorPx}px`,
      `${gridMajorPx}px ${gridMajorPx}px`,
      `${gridPx}px ${gridPx}px`,
      `${gridPx}px ${gridPx}px`,
    ].join(', ');
    return style;
  }

  return style;
}

export interface SheetConflictResolution {
  action: 'keep-local' | 'accept-remote' | 'fork-conflict';
  winner: SolvingSheetRecord;
  conflictCopy?: SolvingSheetRecord;
}

/**
 * Resolves a sheet update arriving from another device while protecting offline work.
 * If both local (unsynced) and remote versions contain different ink/text edits,
 * accepts remote at the canonical ID and forks the local draft into a recovery sheet.
 */
export function decideCloudSheetSync(params: {
  local: SolvingSheetRecord | undefined;
  remote: SolvingSheetRecord;
  hasPendingLocalWrite: boolean;
  now?: number;
}): SheetConflictResolution {
  const { local, remote, hasPendingLocalWrite } = params;
  const now = params.now ?? Date.now();

  if (!local) {
    return { action: 'accept-remote', winner: remote };
  }

  if (!hasPendingLocalWrite) {
    if (remote.updatedAt >= local.updatedAt) {
      return { action: 'accept-remote', winner: remote };
    }
    return { action: 'keep-local', winner: local };
  }

  // Pending local edit exists — check if the remote content meaningfully diverges
  const localContentKey = JSON.stringify({
    s: local.strokes.length,
    sl: local.strokes[local.strokes.length - 1]?.id ?? '',
    t: local.textNotes.length,
    tl: local.textNotes.map((n) => `${n.id}:${n.updatedAt}`).join(','),
    p: local.paperStyle,
    h: local.heightScale,
    c: local.paperColor ?? 'cream',
    a: Boolean(local.archived),
  });
  const remoteContentKey = JSON.stringify({
    s: remote.strokes.length,
    sl: remote.strokes[remote.strokes.length - 1]?.id ?? '',
    t: remote.textNotes.length,
    tl: remote.textNotes.map((n) => `${n.id}:${n.updatedAt}`).join(','),
    p: remote.paperStyle,
    h: remote.heightScale,
    c: remote.paperColor ?? 'cream',
    a: Boolean(remote.archived),
  });

  if (localContentKey === remoteContentKey) {
    return { action: 'keep-local', winner: local };
  }

  // If remote isn't newer, keep our pending local version to push next
  if (remote.updatedAt <= local.updatedAt) {
    return { action: 'keep-local', winner: local };
  }

  // Both devices changed different content while offline -> preserve local copy safely
  const alreadyForked = local.title.includes('(Other device)');
  const conflictCopy: SolvingSheetRecord = {
    ...local,
    id: makeNotebookSheetId('nbf'),
    title: alreadyForked ? local.title : `${local.title} (Other device)`,
    order: remote.order + 1,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };

  return {
    action: 'fork-conflict',
    winner: remote,
    conflictCopy,
  };
}

export function computeNotebookSyncState(params: {
  bookId: string;
  isSignedIn: boolean;
  isOnline: boolean;
  isPullingCloud?: boolean;
  isSyncing?: boolean;
  pendingCount?: number;
  failedCount?: number;
  outboxEntries?: ReadonlyArray<{
    key: string;
    entity: string;
    entityId: string;
    bookId?: string;
  }>;
  failedMessagesByKey?: ReadonlyMap<string, string>;
}): { status: CloudSyncBadgeStatus; label: string; detail: string } {
  let pendingCount = params.pendingCount ?? 0;
  let failedCount = params.failedCount ?? 0;

  if (params.outboxEntries) {
    const matching = params.outboxEntries.filter(
      (entry) =>
        (entry.entity === 'book' && entry.entityId === params.bookId) ||
        entry.bookId === params.bookId
    );
    pendingCount = matching.length;
    if (params.failedMessagesByKey) {
      failedCount = matching.filter((entry) => params.failedMessagesByKey!.has(entry.key)).length;
    }
  }

  if (!params.isSignedIn) {
    return {
      status: 'local-only',
      label: 'Sign in to sync',
      detail: 'Saved safely on this device only. Sign in with Google to sync across your devices.',
    };
  }
  if (!params.isOnline) {
    return {
      status: 'offline',
      label: pendingCount > 0 ? `Offline · ${pendingCount} pending` : 'Offline',
      detail:
        pendingCount > 0
          ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} queued on this device until you reconnect.`
          : 'Working offline. Changes will sync automatically when you reconnect.',
    };
  }
  if (failedCount > 0) {
    return {
      status: 'error',
      label: 'Sync error · Retry',
      detail: `${failedCount} change${failedCount === 1 ? '' : 's'} could not sync yet. Click to retry now.`,
    };
  }
  if (params.isPullingCloud || params.isSyncing) {
    return {
      status: 'syncing',
      label: 'Syncing…',
      detail: 'Checking for updates from your other devices.',
    };
  }
  if (pendingCount > 0) {
    return {
      status: 'pending',
      label: `${pendingCount} pending`,
      detail: `${pendingCount} local change${pendingCount === 1 ? '' : 's'} waiting to upload.`,
    };
  }
  return {
    status: 'synced',
    label: 'Synced',
    detail: 'All notebook sheets are backed up and up to date across your devices.',
  };
}

export function computeSheetSyncState(params: {
  sheetId: string;
  isSignedIn: boolean;
  isOnline: boolean;
  pendingSheetIds: ReadonlySet<string>;
  failedSheetIds: ReadonlySet<string>;
}): { status: CloudSyncBadgeStatus; label: string } {
  if (!params.isSignedIn) {
    return { status: 'local-only', label: 'Local' };
  }
  if (!params.isOnline) {
    return params.pendingSheetIds.has(params.sheetId)
      ? { status: 'offline', label: 'Offline · pending' }
      : { status: 'offline', label: 'Offline' };
  }
  if (params.failedSheetIds.has(params.sheetId)) {
    return { status: 'error', label: 'Retry' };
  }
  if (params.pendingSheetIds.has(params.sheetId)) {
    return { status: 'pending', label: 'Pending' };
  }
  return { status: 'synced', label: 'Synced' };
}

export interface NotebookTextHistoryState {
  sheetId: string;
  noteId: string | null;
  at: number;
}

function isSingleNoteTextOnlyChange(
  prevNote: Record<string, unknown>,
  nextNote: Record<string, unknown>
): boolean {
  if (prevNote.text === nextNote.text) return false;
  const keys = new Set([...Object.keys(prevNote), ...Object.keys(nextNote)]);
  for (const key of keys) {
    if (key === 'text' || key === 'updatedAt') continue;
    if (!Object.is(prevNote[key], nextNote[key])) return false;
  }
  return true;
}

/**
 * Returns the single note ID whose change between prevNotes and nextNotes is
 * strictly a text (and updatedAt) edit with identical geometry, styling, and
 * ordering. Returns null for moves, resizes, style changes, additions,
 * deletions, multi-note edits, or no-op updates.
 */
export function findSingleTextOnlyEditId(
  prevNotes: readonly { id: string; text: string; updatedAt: number }[],
  nextNotes: readonly { id: string; text: string; updatedAt: number }[]
): string | null {
  if (prevNotes.length !== nextNotes.length) return null;
  let changedId: string | null = null;
  for (let i = 0; i < prevNotes.length; i++) {
    const prev = prevNotes[i];
    const next = nextNotes[i];
    if (prev.id !== next.id) return null;
    if (prev === next) continue;
    if (
      !isSingleNoteTextOnlyChange(
        prev as unknown as Record<string, unknown>,
        next as unknown as Record<string, unknown>
      )
    ) {
      return null;
    }
    if (changedId !== null) return null;
    changedId = prev.id;
  }
  return changedId;
}

/**
 * Decides whether a notebook surface update should coalesce into the previous
 * undo snapshot (consecutive typing in the same text note on the same sheet
 * within the coalescing window).
 */
export function sameRecordOutsideKeys(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
  excludeKeys: readonly string[]
): boolean {
  const excluded = new Set(excludeKeys);
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    if (excluded.has(key)) continue;
    if (!Object.is(prev[key], next[key])) return false;
  }
  return true;
}

export function shouldCoalesceNotebookTextHistory(params: {
  sheetId: string;
  prevStrokes: readonly unknown[];
  nextStrokes: readonly unknown[];
  prevNotes: readonly { id: string; text: string; updatedAt: number }[];
  nextNotes: readonly { id: string; text: string; updatedAt: number }[];
  last: NotebookTextHistoryState;
  now: number;
  windowMs?: number;
}): { coalesce: boolean; nextLast: NotebookTextHistoryState } {
  const windowMs = params.windowMs ?? 900;
  if (params.prevStrokes !== params.nextStrokes) {
    return { coalesce: false, nextLast: { sheetId: '', noteId: null, at: 0 } };
  }
  const noteId = findSingleTextOnlyEditId(params.prevNotes, params.nextNotes);
  if (!noteId) {
    return { coalesce: false, nextLast: { sheetId: '', noteId: null, at: 0 } };
  }
  const elapsed = params.now - params.last.at;
  const coalesce =
    params.last.sheetId === params.sheetId &&
    params.last.noteId === noteId &&
    elapsed >= 0 &&
    elapsed < windowMs;
  return {
    coalesce,
    nextLast: { sheetId: params.sheetId, noteId, at: params.now },
  };
}

/**
 * Performs a single immutable undo or redo step on a notebook history stack pair,
 * capping the destination stack at maxSize so rapid sequences never drift or leak.
 */
export function stepNotebookHistoryStack<T>(
  source: readonly T[],
  target: readonly T[],
  current: T,
  maxSize = 40
): { restored: T | null; nextSource: T[]; nextTarget: T[] } {
  if (source.length === 0) {
    return {
      restored: null,
      nextSource: [...source],
      nextTarget: [...target],
    };
  }
  const nextSource = source.slice(0, -1);
  const restored = source[source.length - 1];
  const nextTarget = [...target, current];
  return {
    restored,
    nextSource,
    nextTarget:
      nextTarget.length > maxSize ? nextTarget.slice(nextTarget.length - maxSize) : nextTarget,
  };
}

