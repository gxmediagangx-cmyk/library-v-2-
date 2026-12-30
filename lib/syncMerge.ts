import type { BookMetaRecord, PageAnnotationDoc, SolvingSheetRecord } from './types';

export const BOOK_LAST_PAGE_DEBOUNCE_MS = 1200;

export function hasPageAnnotationContent(doc: PageAnnotationDoc | null | undefined): boolean {
  if (!doc) return false;
  return Boolean(
    doc.strokes.length > 0 ||
      doc.textNotes.length > 0 ||
      (doc.pageNote && doc.pageNote.trim().length > 0) ||
      (doc.stickySheets && doc.stickySheets.length > 0) ||
      (doc.callouts && doc.callouts.length > 0) ||
      (doc.extraPages && doc.extraPages.length > 0) ||
      (doc.margins?.left &&
        (doc.margins.left.strokes.length > 0 || doc.margins.left.textNotes.length > 0)) ||
      (doc.margins?.right &&
        (doc.margins.right.strokes.length > 0 || doc.margins.right.textNotes.length > 0)) ||
      (doc.scratchpad &&
        (doc.scratchpad.strokes.length > 0 ||
          doc.scratchpad.textNotes.length > 0 ||
          (Array.isArray(doc.scratchpad.sheets) &&
            doc.scratchpad.sheets.some(
              (s) => s.strokes.length > 0 || s.textNotes.length > 0
            ))))
  );
}

/**
 * Merges a partial book metadata patch onto the latest known book record so
 * concurrent updates (e.g. turning pages while a Google Drive upload completes)
 * never overwrite unrelated fields. Always produces a strictly monotonic timestamp.
 */
export function applyBookPatch(
  current: BookMetaRecord,
  patch: Partial<BookMetaRecord>,
  now = Date.now()
): BookMetaRecord {
  const nextUpdatedAt = Math.max(
    now,
    typeof patch.updatedAt === 'number' && Number.isFinite(patch.updatedAt) ? patch.updatedAt : 0,
    (current.updatedAt || 0) + 1
  );
  return {
    ...current,
    ...patch,
    id: current.id,
    updatedAt: nextUpdatedAt,
  };
}

/**
 * Merges a local and remote book record without letting a newer reading-progress
 * update hide a valid Google Drive backup link or overwrite a real PDF page count
 * with a placeholder count (1).
 */
export function mergeBookRecords(
  local: BookMetaRecord,
  remote: BookMetaRecord
): BookMetaRecord {
  const winner = (remote.updatedAt || 0) > (local.updatedAt || 0) ? remote : local;
  const loser = winner === remote ? local : remote;

  const driveFileId = winner.driveFileId || loser.driveFileId;
  const driveSyncedAt =
    winner.driveFileId && winner.driveSyncedAt
      ? winner.driveSyncedAt
      : loser.driveFileId && loser.driveSyncedAt
        ? loser.driveSyncedAt
        : Math.max(winner.driveSyncedAt || 0, loser.driveSyncedAt || 0) || undefined;

  const winnerPages = Number(winner.pageCount) || 0;
  const loserPages = Number(loser.pageCount) || 0;
  const isNotebook = winner.kind === 'notebook' || loser.kind === 'notebook';
  const pageCount = isNotebook
    ? Math.max(winnerPages, 1)
    : winnerPages > 1
      ? winnerPages
      : loserPages > 1
        ? loserPages
        : Math.max(winnerPages, loserPages, 1);

  const notebookMeta = winner.notebookMeta || loser.notebookMeta;

  return {
    ...winner,
    ...(isNotebook ? { kind: 'notebook' as const } : {}),
    ...(notebookMeta ? { notebookMeta } : {}),
    pageCount,
    ...(driveFileId ? { driveFileId } : {}),
    ...(driveSyncedAt ? { driveSyncedAt } : {}),
  };
}

/**
 * Decides whether a freshly pulled cloud page annotation document should replace
 * the currently loaded local document. Protects unsynced local edits and avoids
 * letting an empty placeholder page with a fast device clock block real cloud notes.
 */
export function shouldAcceptCloudPageDoc(params: {
  local: PageAnnotationDoc;
  cloud: PageAnnotationDoc | null;
  localIsDirty: boolean;
  hasPendingOutbox: boolean;
}): boolean {
  const { local, cloud, localIsDirty, hasPendingOutbox } = params;
  if (!cloud) return false;
  if (localIsDirty || hasPendingOutbox) return false;

  const localHasContent = hasPageAnnotationContent(local);
  const cloudHasContent = hasPageAnnotationContent(cloud);

  if (!localHasContent && cloudHasContent) {
    return true;
  }
  if (localHasContent && !cloudHasContent && (cloud.updatedAt || 0) <= (local.updatedAt || 0)) {
    return false;
  }
  return (cloud.updatedAt || 0) > (local.updatedAt || 0);
}

/**
 * Decides whether a freshly pulled cloud solving sheet should replace a local copy.
 */
export function shouldAcceptCloudSheet(params: {
  local: SolvingSheetRecord | undefined;
  cloud: SolvingSheetRecord;
  hasPendingLocalSave: boolean;
  hasPendingOutbox: boolean;
}): boolean {
  const { local, cloud, hasPendingLocalSave, hasPendingOutbox } = params;
  if (hasPendingLocalSave || hasPendingOutbox) return false;
  if (!local) return true;
  return (cloud.updatedAt || 0) > (local.updatedAt || 0);
}

export type BookDriveBadgeKind =
  | 'uploading'
  | 'downloading'
  | 'backed-up'
  | 'cloud-only'
  | 'local-only'
  | 'missing';

export interface BookDriveBadgeState {
  kind: BookDriveBadgeKind;
  label: string;
  title: string;
}

export function getBookDriveBadgeState(params: {
  hasLocalFile: boolean;
  hasDriveFile: boolean;
  jobPhase?: 'uploading' | 'downloading';
  jobProgress?: number;
}): BookDriveBadgeState {
  const { hasLocalFile, hasDriveFile, jobPhase, jobProgress } = params;
  if (jobPhase === 'uploading') {
    const pct = Math.max(0, Math.min(100, Math.round(jobProgress ?? 0)));
    return {
      kind: 'uploading',
      label: `Drive ↑ ${pct}%`,
      title: 'Uploading PDF backup to Google Drive',
    };
  }
  if (jobPhase === 'downloading') {
    const pct = Math.max(0, Math.min(100, Math.round(jobProgress ?? 0)));
    return {
      kind: 'downloading',
      label: `Drive ↓ ${pct}%`,
      title: 'Downloading PDF from Google Drive',
    };
  }
  if (hasDriveFile && hasLocalFile) {
    return {
      kind: 'backed-up',
      label: 'Backed up',
      title: 'Backed up in Google Drive and saved on this device',
    };
  }
  if (hasDriveFile && !hasLocalFile) {
    return {
      kind: 'cloud-only',
      label: 'In cloud · Open to download',
      title: 'Stored in Google Drive — open to download for offline reading',
    };
  }
  if (hasLocalFile && !hasDriveFile) {
    return {
      kind: 'local-only',
      label: 'Local only',
      title: 'Saved only on this device — back up to Google Drive to access from other devices',
    };
  }
  return {
    kind: 'missing',
    label: 'Reconnect PDF',
    title: 'PDF file is missing on this device and not yet linked to Google Drive',
  };
}
