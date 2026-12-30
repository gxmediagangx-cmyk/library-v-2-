import assert from 'node:assert/strict';
import test from 'node:test';
import type { BookMetaRecord } from './types.ts';
import {
  canSafelyOffloadBook,
  computeReclaimableStorage,
  decideAutoRestoreOnOpen,
} from './deviceStorage.ts';

function makeBook(overrides: Partial<BookMetaRecord>): BookMetaRecord {
  return {
    id: overrides.id || 'bk_1',
    title: overrides.title || 'Sample',
    fileName: overrides.fileName || 'sample.pdf',
    fileSize: overrides.fileSize ?? 1000,
    pageCount: overrides.pageCount ?? 10,
    scope: 'subject',
    subjectId: 'subj_1',
    lastPage: 1,
    bookmarks: [],
    updatedAt: 1,
    ...overrides,
  };
}

test('canSafelyOffloadBook refuses offload unless local blob exists and Drive copy is verified', () => {
  assert.equal(
    canSafelyOffloadBook({ hasLocalBlob: true, driveFileId: 'drv_1', driveVerified: true }),
    true
  );
  assert.equal(
    canSafelyOffloadBook({ hasLocalBlob: true, driveFileId: 'drv_1', driveVerified: false }),
    false
  );
  assert.equal(
    canSafelyOffloadBook({ hasLocalBlob: true, driveFileId: '', driveVerified: true }),
    false
  );
  assert.equal(
    canSafelyOffloadBook({ hasLocalBlob: false, driveFileId: 'drv_1', driveVerified: true }),
    false
  );
});

test('computeReclaimableStorage separates backed-up, local-only, and offloaded books accurately', () => {
  const books: BookMetaRecord[] = [
    makeBook({ id: 'b1', fileSize: 5_000_000, driveFileId: 'd1' }),
    makeBook({ id: 'b2', fileSize: 2_000_000 }),
    makeBook({ id: 'b3', fileSize: 8_000_000, driveFileId: 'd3' }),
  ];
  const localIds = new Set(['b1', 'b2']);
  const measured = new Map<string, number>([['b1', 5_500_000]]);

  const summary = computeReclaimableStorage(books, localIds, measured);
  assert.equal(summary.reclaimableBytes, 5_500_000);
  assert.equal(summary.reclaimableCount, 1);
  assert.equal(summary.localOnlyBytes, 2_000_000);
  assert.equal(summary.localOnlyCount, 1);
  assert.equal(summary.offloadedCount, 1);
  assert.equal(summary.totalLocalBytes, 7_500_000);
});

test('decideAutoRestoreOnOpen routes online/offline/Drive-token states safely', () => {
  assert.equal(
    decideAutoRestoreOnOpen({ hasDriveBackup: true, hasDriveToken: true, isOnline: true }),
    'auto-download'
  );
  assert.equal(
    decideAutoRestoreOnOpen({ hasDriveBackup: true, hasDriveToken: false, isOnline: true }),
    'connect-drive'
  );
  assert.equal(
    decideAutoRestoreOnOpen({ hasDriveBackup: true, hasDriveToken: true, isOnline: false }),
    'offline-unavailable'
  );
  assert.equal(
    decideAutoRestoreOnOpen({ hasDriveBackup: false, hasDriveToken: false, isOnline: true }),
    'choose-local'
  );
});
