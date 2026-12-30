import type {
  SavedExportContentToggles,
  SavedExportLayoutMode,
  SavedExportRecord,
  SavedExportStats,
} from './types';

export interface ExportPreflightStatsLike {
  annotatedSourcePages: number;
  solvingSheetsAdded: number;
  totalStrokes?: number;
  totalNotes?: number;
}

export interface ExportPreflightReport {
  hasDataDrop: boolean;
  warnings: string[];
  deltas: {
    annotatedSourcePages: number;
    solvingSheetsAdded: number;
    totalStrokes: number;
    totalNotes: number;
  };
}

/**
 * Compares a previously saved export copy against a candidate new export.
 * Flags a warning whenever the new export would contain fewer annotated pages,
 * solving sheets, strokes, or notes than the saved copy being replaced.
 */
export function compareExportPreflight(
  existing: ExportPreflightStatsLike,
  next: ExportPreflightStatsLike
): ExportPreflightReport {
  const prevStrokes = existing.totalStrokes ?? 0;
  const nextStrokes = next.totalStrokes ?? 0;
  const prevNotes = existing.totalNotes ?? 0;
  const nextNotes = next.totalNotes ?? 0;

  const deltas = {
    annotatedSourcePages: next.annotatedSourcePages - existing.annotatedSourcePages,
    solvingSheetsAdded: next.solvingSheetsAdded - existing.solvingSheetsAdded,
    totalStrokes: nextStrokes - prevStrokes,
    totalNotes: nextNotes - prevNotes,
  };

  const warnings: string[] = [];

  if (deltas.annotatedSourcePages < 0) {
    warnings.push(
      `Annotated pages would drop from ${existing.annotatedSourcePages} to ${next.annotatedSourcePages} (${deltas.annotatedSourcePages}).`
    );
  }
  if (deltas.solvingSheetsAdded < 0) {
    warnings.push(
      `Solving sheets would drop from ${existing.solvingSheetsAdded} to ${next.solvingSheetsAdded} (${deltas.solvingSheetsAdded}).`
    );
  }
  if (typeof existing.totalStrokes === 'number' && typeof next.totalStrokes === 'number' && deltas.totalStrokes < 0) {
    warnings.push(
      `Pen & highlight marks would drop from ${prevStrokes} to ${nextStrokes} (${deltas.totalStrokes}).`
    );
  }
  if (typeof existing.totalNotes === 'number' && typeof next.totalNotes === 'number' && deltas.totalNotes < 0) {
    warnings.push(
      `Notes & text cards would drop from ${prevNotes} to ${nextNotes} (${deltas.totalNotes}).`
    );
  }

  return {
    hasDataDrop: warnings.length > 0,
    warnings,
    deltas,
  };
}

export function computeNextVersionNumber(
  existingForBook: Array<{ versionNumber: number }>
): number {
  let max = 0;
  for (const item of existingForBook) {
    if (Number.isFinite(item.versionNumber) && item.versionNumber > max) {
      max = Math.floor(item.versionNumber);
    }
  }
  return max + 1;
}

export function sanitizeExportFilename(raw: string, fallback = 'Study Export.pdf'): string {
  const cleaned = (raw || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!cleaned) return fallback;
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export function buildVersionedExportFilename(
  baseFilename: string,
  versionNumber: number,
  isNewCopy: boolean
): string {
  const safe = sanitizeExportFilename(baseFilename);
  if (!isNewCopy || versionNumber <= 1) return safe;
  const stem = safe.replace(/\.pdf$/i, '');
  if (/\sv\d+$/i.test(stem)) {
    return `${stem.replace(/\sv\d+$/i, ` v${versionNumber}`)}.pdf`;
  }
  return `${stem} v${versionNumber}.pdf`;
}

export function formatExportBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatExportModeLabel(mode: SavedExportLayoutMode): string {
  if (mode === 'separate') return 'Two PDFs';
  if (mode === 'notes-only') return 'Notes Packet';
  if (mode === 'appendix') return 'Book + Appendix';
  return 'All-in-One';
}

export interface NewExportPayload {
  bookId: string;
  bookTitle: string;
  filename: string;
  exportMode: SavedExportLayoutMode;
  scopeSummary: string;
  toggles: SavedExportContentToggles;
  stats: SavedExportStats;
  blob: Blob;
  companionBlob?: Blob;
  companionFilename?: string;
}

export function createSavedExportRecord(
  id: string,
  payload: NewExportPayload,
  versionNumber: number,
  now = Date.now()
): SavedExportRecord {
  const filename = buildVersionedExportFilename(payload.filename, versionNumber, true);
  const companionFilename = payload.companionFilename
    ? buildVersionedExportFilename(payload.companionFilename, versionNumber, true)
    : undefined;
  return {
    id,
    bookId: payload.bookId,
    bookTitle: payload.bookTitle,
    filename,
    exportMode: payload.exportMode,
    scopeSummary: payload.scopeSummary,
    toggles: { ...payload.toggles },
    createdAt: now,
    updatedAt: now,
    versionNumber,
    stats: { ...payload.stats },
    blob: payload.blob,
    companionBlob: payload.companionBlob,
    companionFilename,
  };
}

/**
 * Replaces an existing saved export while always tucking the old copy into
 * `previousVersion` so accidental loss is reversible with one tap.
 */
export function buildReplacedExportRecord(
  existing: SavedExportRecord,
  payload: NewExportPayload,
  now = Date.now()
): SavedExportRecord {
  return {
    ...existing,
    filename: sanitizeExportFilename(existing.filename || payload.filename),
    exportMode: payload.exportMode,
    scopeSummary: payload.scopeSummary,
    toggles: { ...payload.toggles },
    updatedAt: now,
    versionNumber: Math.max(1, existing.versionNumber) + 1,
    stats: { ...payload.stats },
    blob: payload.blob,
    companionBlob: payload.companionBlob,
    companionFilename: payload.companionFilename,
    previousVersion: {
      filename: existing.filename,
      companionFilename: existing.companionFilename,
      exportMode: existing.exportMode,
      scopeSummary: existing.scopeSummary,
      stats: { ...existing.stats },
      blob: existing.blob,
      companionBlob: existing.companionBlob,
      savedAt: existing.updatedAt,
    },
  };
}

/**
 * Restores `previousVersion` back into the active slot while keeping the displaced
 * copy inside `previousVersion` so even restore is reversible.
 */
export function restorePreviousExportVersion(
  record: SavedExportRecord,
  now = Date.now()
): SavedExportRecord {
  if (!record.previousVersion) return record;
  const prev = record.previousVersion;
  return {
    ...record,
    filename: prev.filename,
    companionFilename: prev.companionFilename,
    exportMode: prev.exportMode,
    scopeSummary: prev.scopeSummary,
    stats: { ...prev.stats },
    blob: prev.blob,
    companionBlob: prev.companionBlob,
    updatedAt: now,
    previousVersion: {
      filename: record.filename,
      companionFilename: record.companionFilename,
      exportMode: record.exportMode,
      scopeSummary: record.scopeSummary,
      stats: { ...record.stats },
      blob: record.blob,
      companionBlob: record.companionBlob,
      savedAt: record.updatedAt,
    },
  };
}

export function isSaveFilePickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

export async function trySavePdfWithFilePicker(
  blob: Blob,
  suggestedName: string
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  if (!isSaveFilePickerSupported()) return 'unsupported';
  try {
    const picker = (
      window as unknown as {
        showSaveFilePicker: (opts: {
          suggestedName: string;
          types: Array<{ description: string; accept: Record<string, string[]> }>;
        }) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;
    const handle = await picker({
      suggestedName: sanitizeExportFilename(suggestedName),
      types: [
        {
          description: 'PDF Document',
          accept: { 'application/pdf': ['.pdf'] },
        },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return 'saved';
  } catch (err) {
    if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
