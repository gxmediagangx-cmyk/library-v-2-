'use client';

import type {
  BookMetaRecord,
  LessonRecord,
  PageAnnotationDoc,
  SavedExportRecord,
  SolvingSheetRecord,
  StorageStats,
  StudyWorkspaceSnapshot,
  SubjectRecord,
  UnitRecord,
} from './types';
import { pageDocId } from './format';
import { sanitizeExportFilename } from './exportVault';
import {
  coalesceOutboxEntry,
  createOutboxEntry,
  type SyncEntityType,
  type SyncOp,
  type SyncOutboxEntry,
} from './syncOutbox';

const DB_NAME = 'foliodesk_db_v1';
const DB_VERSION = 4;

const STORES = {
  subjects: 'subjects',
  units: 'units',
  lessons: 'lessons',
  books: 'books',
  pages: 'pages',
  solvingSheets: 'solvingSheets',
  savedExports: 'savedExports',
  pdfBlobs: 'pdfBlobs',
  meta: 'meta',
  syncOutbox: 'syncOutbox',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openLocalDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.subjects)) {
        db.createObjectStore(STORES.subjects, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.units)) {
        const units = db.createObjectStore(STORES.units, { keyPath: 'id' });
        units.createIndex('by_subject', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.lessons)) {
        const lessons = db.createObjectStore(STORES.lessons, { keyPath: 'id' });
        lessons.createIndex('by_unit', 'unitId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.books)) {
        const books = db.createObjectStore(STORES.books, { keyPath: 'id' });
        books.createIndex('by_subject', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.pages)) {
        const pages = db.createObjectStore(STORES.pages, { keyPath: 'id' });
        pages.createIndex('by_book', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.solvingSheets)) {
        const sheets = db.createObjectStore(STORES.solvingSheets, { keyPath: 'id' });
        sheets.createIndex('by_book', 'bookId', { unique: false });
        sheets.createIndex('by_book_page', ['bookId', 'pageNumber'], { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.savedExports)) {
        const exportsStore = db.createObjectStore(STORES.savedExports, { keyPath: 'id' });
        exportsStore.createIndex('by_book', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.pdfBlobs)) {
        db.createObjectStore(STORES.pdfBlobs, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.syncOutbox)) {
        const outbox = db.createObjectStore(STORES.syncOutbox, { keyPath: 'key' });
        outbox.createIndex('by_owner', 'ownerId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open local IndexedDB database.'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

export async function getMeta<T>(key: string): Promise<T | null> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.meta, 'readonly');
  const row = await reqToPromise<{ key: string; value: T } | undefined>(
    tx.objectStore(STORES.meta).get(key)
  );
  return row ? row.value : null;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.meta, 'readwrite');
  tx.objectStore(STORES.meta).put({ key, value });
  await txDone(tx);
}

export async function getAllLocalSubjects(): Promise<SubjectRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<SubjectRecord[]>(
    db.transaction(STORES.subjects, 'readonly').objectStore(STORES.subjects).getAll()
  );
  return rows.sort((a, b) => a.order - b.order);
}

export async function putLocalSubject(subject: SubjectRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.subjects, 'readwrite');
  tx.objectStore(STORES.subjects).put(subject);
  await txDone(tx);
}

export async function deleteLocalSubject(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.subjects, 'readwrite');
  tx.objectStore(STORES.subjects).delete(id);
  await txDone(tx);
}

export async function getAllLocalUnits(): Promise<UnitRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<UnitRecord[]>(
    db.transaction(STORES.units, 'readonly').objectStore(STORES.units).getAll()
  );
  return rows.sort((a, b) => a.order - b.order);
}

export async function putLocalUnit(unit: UnitRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.units, 'readwrite');
  tx.objectStore(STORES.units).put(unit);
  await txDone(tx);
}

export async function deleteLocalUnit(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.units, 'readwrite');
  tx.objectStore(STORES.units).delete(id);
  await txDone(tx);
}

export async function getAllLocalLessons(): Promise<LessonRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<LessonRecord[]>(
    db.transaction(STORES.lessons, 'readonly').objectStore(STORES.lessons).getAll()
  );
  return rows.sort((a, b) => a.order - b.order);
}

export async function putLocalLesson(lesson: LessonRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.lessons, 'readwrite');
  tx.objectStore(STORES.lessons).put(lesson);
  await txDone(tx);
}

export async function deleteLocalLesson(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.lessons, 'readwrite');
  tx.objectStore(STORES.lessons).delete(id);
  await txDone(tx);
}

export async function getAllLocalBooks(): Promise<BookMetaRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<BookMetaRecord[]>(
    db.transaction(STORES.books, 'readonly').objectStore(STORES.books).getAll()
  );
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putLocalBook(book: BookMetaRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.books, 'readwrite');
  tx.objectStore(STORES.books).put(book);
  await txDone(tx);
}

export async function deleteLocalBook(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    [STORES.books, STORES.pdfBlobs, STORES.pages, STORES.solvingSheets],
    'readwrite'
  );
  tx.objectStore(STORES.books).delete(id);
  tx.objectStore(STORES.pdfBlobs).delete(id);
  const pageStore = tx.objectStore(STORES.pages);
  const pageKeys = await reqToPromise<IDBValidKey[]>(
    pageStore.index('by_book').getAllKeys(IDBKeyRange.only(id))
  );
  for (const key of pageKeys) {
    pageStore.delete(key);
  }
  const sheetStore = tx.objectStore(STORES.solvingSheets);
  const sheetKeys = await reqToPromise<IDBValidKey[]>(
    sheetStore.index('by_book').getAllKeys(IDBKeyRange.only(id))
  );
  for (const key of sheetKeys) {
    sheetStore.delete(key);
  }
  await txDone(tx);
}

/**
 * Removes book metadata and cached page annotations while keeping the PDF blob
 * so restoring from Recently Deleted immediately restores the full volume.
 */
export async function deleteLocalBookMetadataOnly(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction([STORES.books, STORES.pages, STORES.solvingSheets], 'readwrite');
  tx.objectStore(STORES.books).delete(id);
  const pageStore = tx.objectStore(STORES.pages);
  const pageKeys = await reqToPromise<IDBValidKey[]>(
    pageStore.index('by_book').getAllKeys(IDBKeyRange.only(id))
  );
  for (const key of pageKeys) {
    pageStore.delete(key);
  }
  const sheetStore = tx.objectStore(STORES.solvingSheets);
  const sheetKeys = await reqToPromise<IDBValidKey[]>(
    sheetStore.index('by_book').getAllKeys(IDBKeyRange.only(id))
  );
  for (const key of sheetKeys) {
    sheetStore.delete(key);
  }
  await txDone(tx);
}

/**
 * Stores massive 2,000-page PDF Blobs directly in IndexedDB (gigabytes free, zero upload).
 */
export async function putLocalPdfBlob(bookId: string, blob: Blob): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.pdfBlobs, 'readwrite');
  tx.objectStore(STORES.pdfBlobs).put({ bookId, blob, savedAt: Date.now() });
  await txDone(tx);
}

export async function getLocalPdfBlob(bookId: string): Promise<Blob | null> {
  const db = await openLocalDb();
  const row = await reqToPromise<{ bookId: string; blob: Blob } | undefined>(
    db.transaction(STORES.pdfBlobs, 'readonly').objectStore(STORES.pdfBlobs).get(bookId)
  );
  return row ? row.blob : null;
}

export async function hasLocalPdfBlob(bookId: string): Promise<boolean> {
  const db = await openLocalDb();
  const key = await reqToPromise<IDBValidKey | undefined>(
    db.transaction(STORES.pdfBlobs, 'readonly').objectStore(STORES.pdfBlobs).getKey(bookId)
  );
  return key !== undefined;
}

export async function getAllLocalPdfIds(): Promise<Set<string>> {
  const db = await openLocalDb();
  const keys = await reqToPromise<IDBValidKey[]>(
    db.transaction(STORES.pdfBlobs, 'readonly').objectStore(STORES.pdfBlobs).getAllKeys()
  );
  return new Set(keys.map((k) => String(k)));
}

/**
 * Deletes ONLY the heavy local PDF binary for a book while preserving
 * its catalog metadata, annotations, solving sheets, bookmarks, and Drive link.
 */
export async function deleteLocalPdfBlob(bookId: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.pdfBlobs, 'readwrite');
  tx.objectStore(STORES.pdfBlobs).delete(bookId);
  await txDone(tx);
}

/**
 * Measures stored PDF blob byte sizes one cursor row at a time so huge textbooks
 * are never loaded into RAM simultaneously.
 */
export async function getLocalPdfBlobSizes(): Promise<Map<string, number>> {
  const db = await openLocalDb();
  return new Promise<Map<string, number>>((resolve, reject) => {
    const sizes = new Map<string, number>();
    const tx = db.transaction(STORES.pdfBlobs, 'readonly');
    const req = tx.objectStore(STORES.pdfBlobs).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(sizes);
        return;
      }
      const val = cursor.value as { bookId?: string; blob?: Blob } | undefined;
      if (val && typeof val.bookId === 'string' && val.blob && typeof val.blob.size === 'number') {
        sizes.set(val.bookId, val.blob.size);
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error || new Error('Failed to measure local PDF sizes.'));
  });
}

export async function getLocalPageAnnotation(
  bookId: string,
  pageNumber: number
): Promise<PageAnnotationDoc | null> {
  const db = await openLocalDb();
  const id = pageDocId(bookId, pageNumber);
  const row = await reqToPromise<PageAnnotationDoc | undefined>(
    db.transaction(STORES.pages, 'readonly').objectStore(STORES.pages).get(id)
  );
  return row || null;
}

export async function getLocalAnnotatedPageNumbers(bookId: string): Promise<number[]> {
  const db = await openLocalDb();
  const [rows, sheetRows] = await Promise.all([
    reqToPromise<PageAnnotationDoc[]>(
      db
        .transaction(STORES.pages, 'readonly')
        .objectStore(STORES.pages)
        .index('by_book')
        .getAll(IDBKeyRange.only(bookId))
    ),
    reqToPromise<SolvingSheetRecord[]>(
      db
        .transaction(STORES.solvingSheets, 'readonly')
        .objectStore(STORES.solvingSheets)
        .index('by_book')
        .getAll(IDBKeyRange.only(bookId))
    ),
  ]);
  const pageSet = new Set<number>();
  for (const r of rows) {
    if (
      r.strokes.length > 0 ||
      r.textNotes.length > 0 ||
      (r.pageNote && r.pageNote.trim().length > 0) ||
      (r.stickySheets && r.stickySheets.length > 0) ||
      (r.callouts && r.callouts.length > 0) ||
      (r.extraPages && r.extraPages.length > 0) ||
      (r.margins?.left &&
        (r.margins.left.strokes.length > 0 || r.margins.left.textNotes.length > 0)) ||
      (r.margins?.right &&
        (r.margins.right.strokes.length > 0 || r.margins.right.textNotes.length > 0)) ||
      (r.scratchpad &&
        (r.scratchpad.strokes.length > 0 ||
          r.scratchpad.textNotes.length > 0 ||
          (Array.isArray(r.scratchpad.sheets) &&
            r.scratchpad.sheets.some(
              (s) => s.strokes.length > 0 || s.textNotes.length > 0
            ))))
    ) {
      pageSet.add(r.pageNumber);
    }
  }
  for (const s of sheetRows) {
    if (!s.archived) {
      pageSet.add(s.pageNumber);
    }
  }
  return Array.from(pageSet).sort((a, b) => a - b);
}

export async function putLocalPageAnnotation(doc: PageAnnotationDoc): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.pages, 'readwrite');
  tx.objectStore(STORES.pages).put(doc);
  await txDone(tx);
}

export async function getAllLocalPages(): Promise<PageAnnotationDoc[]> {
  const db = await openLocalDb();
  return reqToPromise<PageAnnotationDoc[]>(
    db.transaction(STORES.pages, 'readonly').objectStore(STORES.pages).getAll()
  );
}

export async function getLocalSolvingSheetsForPage(
  bookId: string,
  pageNumber: number
): Promise<SolvingSheetRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<SolvingSheetRecord[]>(
    db
      .transaction(STORES.solvingSheets, 'readonly')
      .objectStore(STORES.solvingSheets)
      .index('by_book_page')
      .getAll(IDBKeyRange.only([bookId, pageNumber]))
  );
  return rows.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export async function getLocalSolvingSheetsForBook(
  bookId: string
): Promise<SolvingSheetRecord[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<SolvingSheetRecord[]>(
    db
      .transaction(STORES.solvingSheets, 'readonly')
      .objectStore(STORES.solvingSheets)
      .index('by_book')
      .getAll(IDBKeyRange.only(bookId))
  );
  return rows.sort(
    (a, b) => a.pageNumber - b.pageNumber || a.order - b.order || a.createdAt - b.createdAt
  );
}

export async function getAllLocalSolvingSheets(): Promise<SolvingSheetRecord[]> {
  const db = await openLocalDb();
  return reqToPromise<SolvingSheetRecord[]>(
    db.transaction(STORES.solvingSheets, 'readonly').objectStore(STORES.solvingSheets).getAll()
  );
}

export async function putLocalSolvingSheet(sheet: SolvingSheetRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.solvingSheets, 'readwrite');
  tx.objectStore(STORES.solvingSheets).put(sheet);
  await txDone(tx);
}

export async function putLocalSolvingSheetsBatch(sheets: SolvingSheetRecord[]): Promise<void> {
  if (sheets.length === 0) return;
  const db = await openLocalDb();
  const tx = db.transaction(STORES.solvingSheets, 'readwrite');
  const store = tx.objectStore(STORES.solvingSheets);
  for (const s of sheets) {
    store.put(s);
  }
  await txDone(tx);
}

export async function deleteLocalSolvingSheet(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.solvingSheets, 'readwrite');
  tx.objectStore(STORES.solvingSheets).delete(id);
  await txDone(tx);
}

export async function exportWorkspaceSnapshot(): Promise<StudyWorkspaceSnapshot> {
  const [subjects, units, lessons, books, pages, sheets] = await Promise.all([
    getAllLocalSubjects(),
    getAllLocalUnits(),
    getAllLocalLessons(),
    getAllLocalBooks(),
    getAllLocalPages(),
    getAllLocalSolvingSheets(),
  ]);
  return {
    version: 2,
    exportedAt: Date.now(),
    subjects,
    units,
    lessons,
    books,
    pages,
    sheets,
  };
}

export async function importWorkspaceSnapshot(snapshot: StudyWorkspaceSnapshot): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    [
      STORES.subjects,
      STORES.units,
      STORES.lessons,
      STORES.books,
      STORES.pages,
      STORES.solvingSheets,
    ],
    'readwrite'
  );
  for (const s of snapshot.subjects || []) tx.objectStore(STORES.subjects).put(s);
  for (const u of snapshot.units || []) tx.objectStore(STORES.units).put(u);
  for (const l of snapshot.lessons || []) tx.objectStore(STORES.lessons).put(l);
  for (const b of snapshot.books || []) tx.objectStore(STORES.books).put(b);
  for (const p of snapshot.pages || []) tx.objectStore(STORES.pages).put(p);
  for (const sh of snapshot.sheets || []) tx.objectStore(STORES.solvingSheets).put(sh);
  await txDone(tx);
}

export async function getStorageStats(): Promise<StorageStats> {
  let usageBytes = 0;
  let quotaBytes = 0;
  let persisted = false;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage || 0;
      quotaBytes = est.quota || 0;
    } catch {
      // Ignore if unsupported
    }
    try {
      persisted = await navigator.storage.persisted();
    } catch {
      // Ignore if unsupported
    }
  }
  let localPdfCount = 0;
  try {
    const ids = await getAllLocalPdfIds();
    localPdfCount = ids.size;
  } catch {
    localPdfCount = 0;
  }
  return { usageBytes, quotaBytes, persisted, localPdfCount };
}

export async function getLocalPagesForBook(bookId: string): Promise<PageAnnotationDoc[]> {
  const db = await openLocalDb();
  return reqToPromise<PageAnnotationDoc[]>(
    db
      .transaction(STORES.pages, 'readonly')
      .objectStore(STORES.pages)
      .index('by_book')
      .getAll(IDBKeyRange.only(bookId))
  );
}

/**
 * Safely assigns unowned local records (created before signing in) to the signed-in user
 * without deleting or modifying records owned by another account on the same device.
 */
export async function claimUnownedLocalRecords(uid: string): Promise<boolean> {
  const db = await openLocalDb();
  const tx = db.transaction(
    [
      STORES.subjects,
      STORES.units,
      STORES.lessons,
      STORES.books,
      STORES.pages,
      STORES.solvingSheets,
    ],
    'readwrite'
  );
  let changed = false;

  const claimStore = async (storeName: string) => {
    const store = tx.objectStore(storeName);
    const rows = await reqToPromise<Array<{ id: string; ownerId?: string }>>(store.getAll());
    for (const row of rows) {
      if (!row.ownerId) {
        store.put({ ...row, ownerId: uid });
        changed = true;
      }
    }
  };

  await Promise.all([
    claimStore(STORES.subjects),
    claimStore(STORES.units),
    claimStore(STORES.lessons),
    claimStore(STORES.books),
    claimStore(STORES.pages),
    claimStore(STORES.solvingSheets),
  ]);
  await txDone(tx);
  return changed;
}

const TRASH_META_KEY = 'recently_deleted_v1';
const MAX_TRASH_ENTRIES = 20;

export async function getTrashEntries(ownerId?: string | null): Promise<import('./types').TrashEntry[]> {
  const all = (await getMeta<import('./types').TrashEntry[]>(TRASH_META_KEY)) || [];
  if (!ownerId) return all.filter((item) => !item.ownerId);
  return all.filter((item) => !item.ownerId || item.ownerId === ownerId);
}

export async function addTrashEntry(entry: import('./types').TrashEntry): Promise<void> {
  const all = (await getMeta<import('./types').TrashEntry[]>(TRASH_META_KEY)) || [];
  const next = [entry, ...all.filter((item) => item.id !== entry.id)].slice(0, MAX_TRASH_ENTRIES);
  await setMeta(TRASH_META_KEY, next);
}

export async function removeTrashEntry(entryId: string): Promise<void> {
  const all = (await getMeta<import('./types').TrashEntry[]>(TRASH_META_KEY)) || [];
  await setMeta(
    TRASH_META_KEY,
    all.filter((item) => item.id !== entryId)
  );
}

export async function restoreTrashEntry(entry: import('./types').TrashEntry): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(
    [
      STORES.subjects,
      STORES.units,
      STORES.lessons,
      STORES.books,
      STORES.pages,
      STORES.solvingSheets,
    ],
    'readwrite'
  );
  for (const s of entry.subjects) tx.objectStore(STORES.subjects).put(s);
  for (const u of entry.units) tx.objectStore(STORES.units).put(u);
  for (const l of entry.lessons) tx.objectStore(STORES.lessons).put(l);
  for (const b of entry.books) tx.objectStore(STORES.books).put(b);
  for (const p of entry.pages) tx.objectStore(STORES.pages).put(p);
  for (const sh of entry.sheets || []) tx.objectStore(STORES.solvingSheets).put(sh);
  await txDone(tx);
  await removeTrashEntry(entry.id);
}

export async function getLastExportedAt(): Promise<number | null> {
  return getMeta<number>('last_exported_at');
}

export async function setLastExportedAt(ts: number): Promise<void> {
  await setMeta('last_exported_at', ts);
}

export async function getLastPageSyncAt(uid: string): Promise<number> {
  return (await getMeta<number>(`last_page_sync_${uid}`)) || 0;
}

export async function setLastPageSyncAt(uid: string, ts: number): Promise<void> {
  await setMeta(`last_page_sync_${uid}`, ts);
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getSavedExportsForBook(bookId: string): Promise<SavedExportRecord[]> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.savedExports, 'readonly');
  const idx = tx.objectStore(STORES.savedExports).index('by_book');
  const rows = await reqToPromise<SavedExportRecord[]>(idx.getAll(bookId));
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getAllSavedExports(): Promise<SavedExportRecord[]> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.savedExports, 'readonly');
  const rows = await reqToPromise<SavedExportRecord[]>(tx.objectStore(STORES.savedExports).getAll());
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getSavedExportById(id: string): Promise<SavedExportRecord | undefined> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.savedExports, 'readonly');
  return reqToPromise<SavedExportRecord | undefined>(tx.objectStore(STORES.savedExports).get(id));
}

export async function putSavedExport(record: SavedExportRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.savedExports, 'readwrite');
  tx.objectStore(STORES.savedExports).put(record);
  await txDone(tx);
}

export async function renameSavedExport(
  id: string,
  newFilename: string
): Promise<SavedExportRecord | null> {
  const existing = await getSavedExportById(id);
  if (!existing) return null;
  const updated: SavedExportRecord = {
    ...existing,
    filename: sanitizeExportFilename(newFilename, existing.filename),
    updatedAt: Date.now(),
  };
  await putSavedExport(updated);
  return updated;
}

export async function deleteSavedExport(id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.savedExports, 'readwrite');
  tx.objectStore(STORES.savedExports).delete(id);
  await txDone(tx);
}

export async function enqueueSyncOp(params: {
  ownerId: string;
  entity: SyncEntityType;
  entityId: string;
  op: SyncOp;
  bookId?: string;
  pageNumber?: number;
  updatedAt?: number;
}): Promise<SyncOutboxEntry> {
  const incoming = createOutboxEntry(params);
  const db = await openLocalDb();
  const tx = db.transaction(STORES.syncOutbox, 'readwrite');
  const store = tx.objectStore(STORES.syncOutbox);
  const existing = await reqToPromise<SyncOutboxEntry | undefined>(store.get(incoming.key));
  const merged = coalesceOutboxEntry(existing, incoming);
  store.put(merged);
  await txDone(tx);
  return merged;
}

export async function enqueueSyncOpsBatch(
  ops: ReadonlyArray<{
    ownerId: string;
    entity: SyncEntityType;
    entityId: string;
    op: SyncOp;
    bookId?: string;
    pageNumber?: number;
    updatedAt?: number;
  }>
): Promise<void> {
  if (ops.length === 0) return;
  const db = await openLocalDb();
  const tx = db.transaction(STORES.syncOutbox, 'readwrite');
  const store = tx.objectStore(STORES.syncOutbox);
  for (const params of ops) {
    const incoming = createOutboxEntry(params);
    const existing = await reqToPromise<SyncOutboxEntry | undefined>(store.get(incoming.key));
    store.put(coalesceOutboxEntry(existing, incoming));
  }
  await txDone(tx);
}

export async function getSyncOutboxForOwner(ownerId: string): Promise<SyncOutboxEntry[]> {
  const db = await openLocalDb();
  const rows = await reqToPromise<SyncOutboxEntry[]>(
    db
      .transaction(STORES.syncOutbox, 'readonly')
      .objectStore(STORES.syncOutbox)
      .index('by_owner')
      .getAll(IDBKeyRange.only(ownerId))
  );
  return rows;
}

export async function getSyncOutboxCount(ownerId: string): Promise<number> {
  const db = await openLocalDb();
  return reqToPromise<number>(
    db
      .transaction(STORES.syncOutbox, 'readonly')
      .objectStore(STORES.syncOutbox)
      .index('by_owner')
      .count(IDBKeyRange.only(ownerId))
  );
}

export async function getSyncOutboxEntry(key: string): Promise<SyncOutboxEntry | null> {
  const db = await openLocalDb();
  const row = await reqToPromise<SyncOutboxEntry | undefined>(
    db.transaction(STORES.syncOutbox, 'readonly').objectStore(STORES.syncOutbox).get(key)
  );
  return row || null;
}

export async function removeSyncOutboxKeys(keys: ReadonlyArray<string>): Promise<void> {
  if (keys.length === 0) return;
  const db = await openLocalDb();
  const tx = db.transaction(STORES.syncOutbox, 'readwrite');
  const store = tx.objectStore(STORES.syncOutbox);
  for (const key of keys) {
    store.delete(key);
  }
  await txDone(tx);
}

export async function removeSyncOutboxKeyIfUnchanged(
  key: string,
  expectedUpdatedAt: number
): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.syncOutbox, 'readwrite');
  const store = tx.objectStore(STORES.syncOutbox);
  const existing = await reqToPromise<SyncOutboxEntry | undefined>(store.get(key));
  if (existing && existing.updatedAt <= expectedUpdatedAt) {
    store.delete(key);
  }
  await txDone(tx);
}

export async function bumpSyncOutboxAttempt(key: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORES.syncOutbox, 'readwrite');
  const store = tx.objectStore(STORES.syncOutbox);
  const existing = await reqToPromise<SyncOutboxEntry | undefined>(store.get(key));
  if (existing) {
    store.put({ ...existing, attempts: (existing.attempts || 0) + 1 });
  }
  await txDone(tx);
}

export async function getLocalRecordForOutbox(
  entry: SyncOutboxEntry
): Promise<
  SubjectRecord | UnitRecord | LessonRecord | BookMetaRecord | PageAnnotationDoc | SolvingSheetRecord | null
> {
  const db = await openLocalDb();
  switch (entry.entity) {
    case 'subject':
      return (
        (await reqToPromise<SubjectRecord | undefined>(
          db.transaction(STORES.subjects, 'readonly').objectStore(STORES.subjects).get(entry.entityId)
        )) || null
      );
    case 'unit':
      return (
        (await reqToPromise<UnitRecord | undefined>(
          db.transaction(STORES.units, 'readonly').objectStore(STORES.units).get(entry.entityId)
        )) || null
      );
    case 'lesson':
      return (
        (await reqToPromise<LessonRecord | undefined>(
          db.transaction(STORES.lessons, 'readonly').objectStore(STORES.lessons).get(entry.entityId)
        )) || null
      );
    case 'book':
      return (
        (await reqToPromise<BookMetaRecord | undefined>(
          db.transaction(STORES.books, 'readonly').objectStore(STORES.books).get(entry.entityId)
        )) || null
      );
    case 'page':
      return (
        (await reqToPromise<PageAnnotationDoc | undefined>(
          db.transaction(STORES.pages, 'readonly').objectStore(STORES.pages).get(entry.entityId)
        )) || null
      );
    case 'sheet':
      return (
        (await reqToPromise<SolvingSheetRecord | undefined>(
          db
            .transaction(STORES.solvingSheets, 'readonly')
            .objectStore(STORES.solvingSheets)
            .get(entry.entityId)
        )) || null
      );
  }
}
