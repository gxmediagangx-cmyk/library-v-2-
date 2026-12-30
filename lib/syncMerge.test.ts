import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BookMetaRecord, PageAnnotationDoc, SolvingSheetRecord } from './types';
import {
  applyBookPatch,
  getBookDriveBadgeState,
  hasPageAnnotationContent,
  mergeBookRecords,
  shouldAcceptCloudPageDoc,
  shouldAcceptCloudSheet,
} from './syncMerge';

function makeBook(overrides: Partial<BookMetaRecord> = {}): BookMetaRecord {
  return {
    id: 'book-1',
    title: 'Organic Chemistry',
    fileName: 'chem.pdf',
    fileSize: 1024,
    pageCount: 120,
    scope: 'subject',
    subjectId: 'subj-1',
    lastPage: 5,
    bookmarks: [],
    updatedAt: 1000,
    ...overrides,
  };
}

function makePage(overrides: Partial<PageAnnotationDoc> = {}): PageAnnotationDoc {
  return {
    id: 'book-1__p1',
    bookId: 'book-1',
    pageNumber: 1,
    strokes: [],
    textNotes: [],
    pageNote: '',
    updatedAt: 1000,
    ...overrides,
  };
}

function makeSheet(overrides: Partial<SolvingSheetRecord> = {}): SolvingSheetRecord {
  return {
    id: 'sheet-1',
    bookId: 'book-1',
    pageNumber: 1,
    title: 'Sheet 1',
    order: 0,
    paperStyle: 'lined',
    heightScale: 2,
    sourceKind: 'unified',
    strokes: [],
    textNotes: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('syncMerge — applyBookPatch', () => {
  it('preserves driveFileId when updating lastPage and bumps updatedAt monotonically', () => {
    const base = makeBook({ driveFileId: 'drive-abc', driveSyncedAt: 900, lastPage: 5, updatedAt: 2000 });
    const patched = applyBookPatch(base, { lastPage: 12 }, 2000);
    assert.equal(patched.driveFileId, 'drive-abc');
    assert.equal(patched.driveSyncedAt, 900);
    assert.equal(patched.lastPage, 12);
    assert.equal(patched.id, 'book-1');
    assert.equal(patched.updatedAt, 2001);
  });

  it('preserves lastPage and bookmarks when a background Drive upload completes', () => {
    const latest = makeBook({ lastPage: 42, bookmarks: [3, 18], updatedAt: 5000 });
    const patched = applyBookPatch(latest, { driveFileId: 'drive-xyz', driveSyncedAt: 5100 }, 5100);
    assert.equal(patched.lastPage, 42);
    assert.deepEqual(patched.bookmarks, [3, 18]);
    assert.equal(patched.driveFileId, 'drive-xyz');
    assert.equal(patched.driveSyncedAt, 5100);
  });
});

describe('syncMerge — mergeBookRecords', () => {
  it('preserves driveFileId from older record when newer record only updated lastPage', () => {
    const local = makeBook({ driveFileId: 'drive-123', driveSyncedAt: 1500, lastPage: 4, updatedAt: 1500 });
    const remote = makeBook({ lastPage: 28, driveFileId: undefined, updatedAt: 3000 });
    const merged = mergeBookRecords(local, remote);
    assert.equal(merged.lastPage, 28);
    assert.equal(merged.driveFileId, 'drive-123');
    assert.equal(merged.driveSyncedAt, 1500);
    assert.equal(merged.updatedAt, 3000);
  });

  it('preserves real pageCount over placeholder pageCount of 1 from Drive scan', () => {
    const local = makeBook({ pageCount: 642, updatedAt: 1000 });
    const remote = makeBook({ pageCount: 1, driveFileId: 'drive-9', updatedAt: 5000 });
    const merged = mergeBookRecords(local, remote);
    assert.equal(merged.pageCount, 642);
    assert.equal(merged.driveFileId, 'drive-9');
  });

  it('keeps newer local bookmarks and title when local is newer than remote', () => {
    const local = makeBook({ title: 'Updated Title', bookmarks: [10, 20], updatedAt: 9000 });
    const remote = makeBook({ title: 'Old Title', driveFileId: 'drive-77', updatedAt: 4000 });
    const merged = mergeBookRecords(local, remote);
    assert.equal(merged.title, 'Updated Title');
    assert.deepEqual(merged.bookmarks, [10, 20]);
    assert.equal(merged.driveFileId, 'drive-77');
  });
});

describe('syncMerge — shouldAcceptCloudPageDoc', () => {
  it('never overwrites when local page has unsaved or queued outbox edits', () => {
    const local = makePage({ pageNote: 'Local draft', updatedAt: 1000 });
    const cloud = makePage({ pageNote: 'Cloud older', updatedAt: 9000 });
    assert.equal(
      shouldAcceptCloudPageDoc({ local, cloud, localIsDirty: true, hasPendingOutbox: false }),
      false
    );
    assert.equal(
      shouldAcceptCloudPageDoc({ local, cloud, localIsDirty: false, hasPendingOutbox: true }),
      false
    );
  });

  it('loads real cloud annotations over an empty local page even if tablet clock is ahead', () => {
    const localEmpty = makePage({ pageNote: '', updatedAt: 999_999 });
    const cloudWithNote = makePage({ pageNote: 'Exam formula', updatedAt: 1000 });
    assert.equal(
      shouldAcceptCloudPageDoc({
        local: localEmpty,
        cloud: cloudWithNote,
        localIsDirty: false,
        hasPendingOutbox: false,
      }),
      true
    );
  });

  it('refuses to wipe non-empty local notes with an older empty cloud doc', () => {
    const local = makePage({ pageNote: 'Saved notes', updatedAt: 5000 });
    const cloudEmpty = makePage({ pageNote: '', updatedAt: 4000 });
    assert.equal(
      shouldAcceptCloudPageDoc({ local, cloud: cloudEmpty, localIsDirty: false, hasPendingOutbox: false }),
      false
    );
  });

  it('accepts strictly newer cloud doc when clean', () => {
    const local = makePage({ pageNote: 'v1', updatedAt: 1000 });
    const cloud = makePage({ pageNote: 'v2', updatedAt: 2000 });
    assert.equal(
      shouldAcceptCloudPageDoc({ local, cloud, localIsDirty: false, hasPendingOutbox: false }),
      true
    );
  });
});

describe('syncMerge — shouldAcceptCloudSheet & hasPageAnnotationContent', () => {
  it('protects sheets with pending local or outbox changes', () => {
    const local = makeSheet({ title: 'Edited', updatedAt: 1000 });
    const cloud = makeSheet({ title: 'Remote', updatedAt: 5000 });
    assert.equal(
      shouldAcceptCloudSheet({ local, cloud, hasPendingLocalSave: true, hasPendingOutbox: false }),
      false
    );
    assert.equal(
      shouldAcceptCloudSheet({ local, cloud, hasPendingLocalSave: false, hasPendingOutbox: true }),
      false
    );
    assert.equal(
      shouldAcceptCloudSheet({ local, cloud, hasPendingLocalSave: false, hasPendingOutbox: false }),
      true
    );
    assert.equal(
      shouldAcceptCloudSheet({ local: undefined, cloud, hasPendingLocalSave: false, hasPendingOutbox: false }),
      true
    );
  });

  it('detects nested scratchpad sheets as page content', () => {
    const doc = makePage({
      scratchpad: {
        paperStyle: 'lined',
        strokes: [],
        textNotes: [],
        sheets: [
          {
            id: 's1',
            title: 'S1',
            paperStyle: 'lined',
            strokes: [
              {
                id: 'st1',
                tool: 'pen',
                color: '#000',
                width: 2,
                opacity: 1,
                points: [{ x: 0.1, y: 0.1 }],
                createdAt: 1,
              },
            ],
            textNotes: [],
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        updatedAt: 1,
      },
    });
    assert.equal(hasPageAnnotationContent(doc), true);
    assert.equal(hasPageAnnotationContent(makePage()), false);
  });
});

describe('syncMerge — getBookDriveBadgeState', () => {
  it('reports honest statuses for local-only, uploading, backed-up, cloud-only, and missing', () => {
    assert.equal(
      getBookDriveBadgeState({ hasLocalFile: true, hasDriveFile: false }).kind,
      'local-only'
    );
    assert.equal(
      getBookDriveBadgeState({ hasLocalFile: true, hasDriveFile: false, jobPhase: 'uploading', jobProgress: 42 })
        .label,
      'Drive ↑ 42%'
    );
    assert.equal(
      getBookDriveBadgeState({ hasLocalFile: true, hasDriveFile: true }).kind,
      'backed-up'
    );
    assert.equal(
      getBookDriveBadgeState({ hasLocalFile: false, hasDriveFile: true }).kind,
      'cloud-only'
    );
    assert.equal(
      getBookDriveBadgeState({ hasLocalFile: false, hasDriveFile: false }).kind,
      'missing'
    );
  });
});
