import type { BookMetaRecord } from './types';

export type AutoRestoreDecision =
  | 'auto-download'
  | 'connect-drive'
  | 'offline-unavailable'
  | 'choose-local';

export interface ReclaimableStorageSummary {
  reclaimableBytes: number;
  reclaimableCount: number;
  localOnlyBytes: number;
  localOnlyCount: number;
  offloadedCount: number;
  totalLocalBytes: number;
}

export function canSafelyOffloadBook(params: {
  hasLocalBlob: boolean;
  driveFileId?: string | null;
  driveVerified: boolean;
}): boolean {
  return Boolean(params.hasLocalBlob && params.driveFileId && params.driveFileId.trim() && params.driveVerified);
}

export function getBookStoredBytes(
  book: BookMetaRecord,
  localBlobSizes: ReadonlyMap<string, number>
): number {
  const measured = localBlobSizes.get(book.id);
  if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) {
    return measured;
  }
  return Math.max(0, Number(book.fileSize) || 0);
}

export function computeReclaimableStorage(
  books: ReadonlyArray<BookMetaRecord>,
  localPdfIds: ReadonlySet<string>,
  localBlobSizes: ReadonlyMap<string, number> = new Map()
): ReclaimableStorageSummary {
  let reclaimableBytes = 0;
  let reclaimableCount = 0;
  let localOnlyBytes = 0;
  let localOnlyCount = 0;
  let offloadedCount = 0;
  let totalLocalBytes = 0;

  for (const book of books) {
    const hasLocal = localPdfIds.has(book.id);
    if (!hasLocal) {
      if (book.driveFileId) offloadedCount += 1;
      continue;
    }
    const bytes = getBookStoredBytes(book, localBlobSizes);
    totalLocalBytes += bytes;
    if (book.driveFileId) {
      reclaimableBytes += bytes;
      reclaimableCount += 1;
    } else {
      localOnlyBytes += bytes;
      localOnlyCount += 1;
    }
  }

  return {
    reclaimableBytes,
    reclaimableCount,
    localOnlyBytes,
    localOnlyCount,
    offloadedCount,
    totalLocalBytes,
  };
}

export function decideAutoRestoreOnOpen(params: {
  hasDriveBackup: boolean;
  hasDriveToken: boolean;
  isOnline: boolean;
}): AutoRestoreDecision {
  if (!params.isOnline) return 'offline-unavailable';
  if (params.hasDriveBackup && params.hasDriveToken) return 'auto-download';
  if (params.hasDriveBackup && !params.hasDriveToken) return 'connect-drive';
  return 'choose-local';
}
