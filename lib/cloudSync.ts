'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  type CollectionReference,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type {
  BookMetaRecord,
  LessonRecord,
  PageAnnotationDoc,
  SolvingSheetRecord,
  SubjectRecord,
  UnitRecord,
} from './types';
import {
  estimatePayloadBytes,
  sanitizeBookKind,
  sanitizeCallouts,
  sanitizeExtraPages,
  sanitizeId,
  sanitizeMargins,
  sanitizeNotebookMeta,
  sanitizeScratchpad,
  sanitizeSolvingSheet,
  sanitizeStickySheets,
  sanitizeStrokes,
  sanitizeTextNotes,
  truncateUtf8,
  VALIDATION_LIMITS,
} from './validation';
import { firestorePageKey, pageDocId } from './format';
import {
  bumpSyncOutboxAttempt,
  getLocalRecordForOutbox,
  getSyncOutboxForOwner,
  removeSyncOutboxKeyIfUnchanged,
  removeSyncOutboxKeys,
} from './localDb';
import { canAttemptCloudSync, sortOutboxForReplay } from './syncOutbox';

function toMillis(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value) {
    try {
      return (value as Timestamp).toMillis();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/**
 * Fetches all documents owned by `uid` inside a subcollection using cursor-based
 * `startAfter(lastDoc)` pagination. Keeping only `where('ownerId', '==', uid)`
 * satisfies Firestore list rules without requiring custom composite indexes.
 */
async function listOwnedDocsPaginated(
  colRef: CollectionReference<DocumentData>,
  uid: string,
  pageSize: number,
  maxPages = 20
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const q: Query<DocumentData> = cursor
      ? query(colRef, where('ownerId', '==', uid), startAfter(cursor), limit(pageSize))
      : query(colRef, where('ownerId', '==', uid), limit(pageSize));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) break;
    allDocs.push(...snap.docs);
    if (snap.docs.length < pageSize) break;
    cursor = snap.docs[snap.docs.length - 1];
  }

  return allDocs;
}

export async function upsertUserProfile(uid: string, displayName?: string | null): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ownerId: uid,
        displayName: displayName ? truncateUtf8(displayName, 400) : null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushSubject(uid: string, subject: SubjectRecord): Promise<void> {
  const id = sanitizeId(subject.id);
  const path = `users/${uid}/subjects/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'subjects', id),
      {
        ownerId: uid,
        title: truncateUtf8(subject.title.trim() || 'Untitled Subject', VALIDATION_LIMITS.maxTitleBytes),
        color: subject.color.slice(0, 32) || '#2563EB',
        description: truncateUtf8(subject.description || '', VALIDATION_LIMITS.maxDescriptionBytes),
        order: Number.isFinite(subject.order) ? subject.order : 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSubject(uid: string, subjectId: string): Promise<void> {
  const id = sanitizeId(subjectId);
  const path = `users/${uid}/subjects/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'subjects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushUnit(uid: string, unit: UnitRecord): Promise<void> {
  const id = sanitizeId(unit.id);
  const path = `users/${uid}/units/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'units', id),
      {
        ownerId: uid,
        subjectId: sanitizeId(unit.subjectId),
        title: truncateUtf8(unit.title.trim() || 'Untitled Unit', VALIDATION_LIMITS.maxTitleBytes),
        description: truncateUtf8(unit.description || '', VALIDATION_LIMITS.maxDescriptionBytes),
        order: Number.isFinite(unit.order) ? unit.order : 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeUnit(uid: string, unitId: string): Promise<void> {
  const id = sanitizeId(unitId);
  const path = `users/${uid}/units/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'units', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushLesson(uid: string, lesson: LessonRecord): Promise<void> {
  const id = sanitizeId(lesson.id);
  const path = `users/${uid}/lessons/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'lessons', id),
      {
        ownerId: uid,
        subjectId: sanitizeId(lesson.subjectId),
        unitId: sanitizeId(lesson.unitId),
        title: truncateUtf8(lesson.title.trim() || 'Untitled Lesson', VALIDATION_LIMITS.maxTitleBytes),
        summary: truncateUtf8(lesson.summary || '', VALIDATION_LIMITS.maxSummaryBytes),
        order: Number.isFinite(lesson.order) ? lesson.order : 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeLesson(uid: string, lessonId: string): Promise<void> {
  const id = sanitizeId(lessonId);
  const path = `users/${uid}/lessons/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'lessons', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushBookMeta(uid: string, book: BookMetaRecord): Promise<void> {
  const id = sanitizeId(book.id);
  const path = `users/${uid}/books/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'books', id),
      {
        ownerId: uid,
        title: truncateUtf8(book.title.trim() || 'Untitled Book', VALIDATION_LIMITS.maxBookTitleBytes),
        kind: sanitizeBookKind(book.kind, 'pdf'),
        ...(book.notebookMeta ? { notebookMeta: sanitizeNotebookMeta(book.notebookMeta) } : {}),
        fileName: truncateUtf8(book.fileName || '', VALIDATION_LIMITS.maxBookTitleBytes),
        fileSize: Math.max(0, Math.floor(Number(book.fileSize) || 0)),
        pageCount: Math.max(0, Math.floor(Number(book.pageCount) || 0)),
        scope: book.scope,
        subjectId: sanitizeId(book.subjectId),
        unitId: book.unitId ? sanitizeId(book.unitId) : '',
        lessonId: book.lessonId ? sanitizeId(book.lessonId) : '',
        lastPage: Math.max(0, Math.floor(Number(book.lastPage) || 1)),
        bookmarks: Array.isArray(book.bookmarks)
          ? book.bookmarks
              .map((n) => Math.floor(Number(n)))
              .filter((n) => Number.isFinite(n) && n >= 1)
              .slice(0, VALIDATION_LIMITS.maxBookmarksPerBook)
          : [],
        pdfFingerprint: book.pdfFingerprint ? String(book.pdfFingerprint).slice(0, 200) : '',
        isSample: Boolean(book.isSample),
        globalRotation:
          book.globalRotation === 90 || book.globalRotation === 180 || book.globalRotation === 270
            ? book.globalRotation
            : 0,
        pageRotations: (() => {
          const clean: Record<string, number> = {};
          if (book.pageRotations && typeof book.pageRotations === 'object') {
            for (const [k, v] of Object.entries(book.pageRotations)) {
              const pNum = Math.floor(Number(k));
              if (Number.isFinite(pNum) && pNum >= 1 && (v === 0 || v === 90 || v === 180 || v === 270)) {
                clean[String(pNum)] = v;
              }
            }
          }
          return clean;
        })(),
        driveFileId:
          typeof book.driveFileId === 'string' && book.driveFileId
            ? book.driveFileId.slice(0, 200)
            : '',
        driveSyncedAt:
          typeof book.driveSyncedAt === 'number' &&
          Number.isFinite(book.driveSyncedAt) &&
          book.driveSyncedAt > 0
            ? Math.floor(book.driveSyncedAt)
            : 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export class PageTooLargeError extends Error {
  bookId: string;
  pageNumber: number;
  estimatedBytes: number;
  constructor(bookId: string, pageNumber: number, estimatedBytes: number) {
    const kb = Math.round(estimatedBytes / 1024);
    super(
      `Page ${pageNumber} is too large for cloud sync (${kb} KB / 950 KB limit). It stays safely saved on this device.`
    );
    this.name = 'PageTooLargeError';
    this.bookId = bookId;
    this.pageNumber = pageNumber;
    this.estimatedBytes = estimatedBytes;
  }
}

export async function removeBookMeta(uid: string, bookId: string): Promise<void> {
  const id = sanitizeId(bookId);
  const path = `users/${uid}/books/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'books', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Deletes nested pages and solving sheets for a book in bounded batches so
 * permanently removed books do not leave orphaned cloud subcollection records.
 */
export async function removeBookSubcollectionsInCloud(
  uid: string,
  bookId: string
): Promise<number> {
  const id = sanitizeId(bookId);
  const pagesCol = collection(db, 'users', uid, 'books', id, 'pages');
  const pageDocs = await listOwnedDocsPaginated(pagesCol, uid, 100, 10);
  let deleted = 0;

  for (const pageSnap of pageDocs) {
    const sheetsCol = collection(db, 'users', uid, 'books', id, 'pages', pageSnap.id, 'sheets');
    const sheetDocs = await listOwnedDocsPaginated(sheetsCol, uid, 100, 5);
    for (const shSnap of sheetDocs) {
      await deleteDoc(shSnap.ref).catch(() => undefined);
      deleted += 1;
    }
    await deleteDoc(pageSnap.ref).catch(() => undefined);
    deleted += 1;
  }

  return deleted;
}

export async function pushPageAnnotation(uid: string, pageDoc: PageAnnotationDoc): Promise<void> {
  const bookId = sanitizeId(pageDoc.bookId);
  const safePageNum = Math.max(1, Math.floor(Number(pageDoc.pageNumber) || 1));
  const pKey = firestorePageKey(safePageNum);
  const path = `users/${uid}/books/${bookId}/pages/${pKey}`;
  try {
    const cleanSticky = sanitizeStickySheets(pageDoc.stickySheets);
    const cleanMargins = sanitizeMargins(pageDoc.margins);
    const cleanCallouts = sanitizeCallouts(pageDoc.callouts);
    const cleanScratchpad = sanitizeScratchpad(pageDoc.scratchpad);
    const cleanExtraPages = sanitizeExtraPages(pageDoc.extraPages);
    const payloadData = {
      ownerId: uid,
      bookId,
      pageNumber: safePageNum,
      strokes: sanitizeStrokes(pageDoc.strokes),
      textNotes: sanitizeTextNotes(pageDoc.textNotes),
      pageNote: truncateUtf8(pageDoc.pageNote || '', VALIDATION_LIMITS.maxPageNoteBytes),
      stickySheets: cleanSticky,
      margins: cleanMargins || null,
      callouts: cleanCallouts,
      scratchpad: cleanScratchpad || null,
      extraPages: cleanExtraPages,
    };
    const estBytes = estimatePayloadBytes(payloadData);
    if (estBytes > VALIDATION_LIMITS.maxFirestoreDocBytes) {
      throw new PageTooLargeError(bookId, safePageNum, estBytes);
    }
    await setDoc(
      doc(db, 'users', uid, 'books', bookId, 'pages', pKey),
      {
        ...payloadData,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    if (error instanceof PageTooLargeError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removePageAnnotation(
  uid: string,
  bookId: string,
  pageNumber: number
): Promise<void> {
  const cleanBookId = sanitizeId(bookId);
  const pKey = firestorePageKey(Math.max(1, Math.floor(pageNumber)));
  const path = `users/${uid}/books/${cleanBookId}/pages/${pKey}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'books', cleanBookId, 'pages', pKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pullPageAnnotation(
  uid: string,
  bookId: string,
  pageNumber: number
): Promise<PageAnnotationDoc | null> {
  const cleanBookId = sanitizeId(bookId);
  const pKey = firestorePageKey(pageNumber);
  const path = `users/${uid}/books/${cleanBookId}/pages/${pKey}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'books', cleanBookId, 'pages', pKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: pageDocId(cleanBookId, pageNumber),
      bookId: cleanBookId,
      pageNumber: Number(d.pageNumber) || pageNumber,
      strokes: Array.isArray(d.strokes) ? d.strokes : [],
      textNotes: Array.isArray(d.textNotes) ? d.textNotes : [],
      pageNote: typeof d.pageNote === 'string' ? d.pageNote : '',
      ...(Array.isArray(d.stickySheets) ? { stickySheets: d.stickySheets } : {}),
      ...(d.margins && typeof d.margins === 'object' ? { margins: d.margins } : {}),
      ...(Array.isArray(d.callouts) ? { callouts: d.callouts } : {}),
      ...(d.scratchpad && typeof d.scratchpad === 'object' ? { scratchpad: d.scratchpad } : {}),
      ...(Array.isArray(d.extraPages) ? { extraPages: d.extraPages } : {}),
      ownerId: uid,
      updatedAt: toMillis(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function pullAllPagesForBook(
  uid: string,
  bookId: string
): Promise<PageAnnotationDoc[]> {
  const cleanBookId = sanitizeId(bookId);
  const path = `users/${uid}/books/${cleanBookId}/pages`;
  try {
    const pageDocs = await listOwnedDocsPaginated(
      collection(db, 'users', uid, 'books', cleanBookId, 'pages'),
      uid,
      500,
      20
    );
    return pageDocs.map((docSnap) => {
      const d = docSnap.data();
      const pageNum = Math.max(1, Number(d.pageNumber) || 1);
      return {
        id: pageDocId(cleanBookId, pageNum),
        bookId: cleanBookId,
        pageNumber: pageNum,
        strokes: Array.isArray(d.strokes) ? d.strokes : [],
        textNotes: Array.isArray(d.textNotes) ? d.textNotes : [],
        pageNote: typeof d.pageNote === 'string' ? d.pageNote : '',
        ...(Array.isArray(d.stickySheets) ? { stickySheets: d.stickySheets } : {}),
        ...(d.margins && typeof d.margins === 'object' ? { margins: d.margins } : {}),
        ...(Array.isArray(d.callouts) ? { callouts: d.callouts } : {}),
        ...(d.scratchpad && typeof d.scratchpad === 'object' ? { scratchpad: d.scratchpad } : {}),
        ...(Array.isArray(d.extraPages) ? { extraPages: d.extraPages } : {}),
        ownerId: uid,
        updatedAt: toMillis(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function pullWorkspaceCollections(uid: string): Promise<{
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  books: BookMetaRecord[];
}> {
  const basePath = `users/${uid}`;
  try {
    const [subjDocs, unitDocs, lessonDocs, bookDocs] = await Promise.all([
      listOwnedDocsPaginated(collection(db, 'users', uid, 'subjects'), uid, 200, 10),
      listOwnedDocsPaginated(collection(db, 'users', uid, 'units'), uid, 500, 10),
      listOwnedDocsPaginated(collection(db, 'users', uid, 'lessons'), uid, 500, 20),
      listOwnedDocsPaginated(collection(db, 'users', uid, 'books'), uid, 500, 10),
    ]);

    const subjects: SubjectRecord[] = subjDocs.map((snap) => {
      const d = snap.data();
      return {
        id: snap.id,
        title: String(d.title || 'Untitled Subject'),
        color: String(d.color || '#2563EB'),
        description: typeof d.description === 'string' ? d.description : '',
        order: Number(d.order) || 0,
        ownerId: uid,
        updatedAt: toMillis(d.updatedAt),
      };
    });

    const units: UnitRecord[] = unitDocs.map((snap) => {
      const d = snap.data();
      return {
        id: snap.id,
        subjectId: String(d.subjectId || ''),
        title: String(d.title || 'Untitled Unit'),
        description: typeof d.description === 'string' ? d.description : '',
        order: Number(d.order) || 0,
        ownerId: uid,
        updatedAt: toMillis(d.updatedAt),
      };
    });

    const lessons: LessonRecord[] = lessonDocs.map((snap) => {
      const d = snap.data();
      return {
        id: snap.id,
        subjectId: String(d.subjectId || ''),
        unitId: String(d.unitId || ''),
        title: String(d.title || 'Untitled Lesson'),
        summary: typeof d.summary === 'string' ? d.summary : '',
        order: Number(d.order) || 0,
        ownerId: uid,
        updatedAt: toMillis(d.updatedAt),
      };
    });

    const books: BookMetaRecord[] = bookDocs.map((snap) => mapFirestoreBookDoc(snap, uid));

    return {
      subjects: subjects.sort((a, b) => a.order - b.order),
      units: units.sort((a, b) => a.order - b.order),
      lessons: lessons.sort((a, b) => a.order - b.order),
      books: books.sort((a, b) => b.updatedAt - a.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, basePath);
  }
}

export async function pushSolvingSheet(
  uid: string,
  sheet: SolvingSheetRecord
): Promise<void> {
  const clean = sanitizeSolvingSheet(sheet);
  const pKey = firestorePageKey(clean.pageNumber);
  const path = `users/${uid}/books/${clean.bookId}/pages/${pKey}/sheets/${clean.id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'books', clean.bookId, 'pages', pKey, 'sheets', clean.id),
      {
        ownerId: uid,
        bookId: clean.bookId,
        pageNumber: clean.pageNumber,
        title: clean.title,
        order: clean.order,
        paperStyle: clean.paperStyle,
        heightScale: clean.heightScale,
        ...(clean.paperColor ? { paperColor: clean.paperColor } : {}),
        ...(clean.lineSpacing ? { lineSpacing: clean.lineSpacing } : {}),
        ...(clean.orientation ? { orientation: clean.orientation } : {}),
        ...(typeof clean.showMarginLine === 'boolean'
          ? { showMarginLine: clean.showMarginLine }
          : {}),
        sourceKind: clean.sourceKind,
        strokes: clean.strokes,
        textNotes: clean.textNotes,
        archived: Boolean(clean.archived),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSolvingSheet(
  uid: string,
  bookId: string,
  pageNumber: number,
  sheetId: string
): Promise<void> {
  const cleanBookId = sanitizeId(bookId);
  const cleanSheetId = sanitizeId(sheetId);
  const pKey = firestorePageKey(Math.max(1, Math.floor(pageNumber)));
  const path = `users/${uid}/books/${cleanBookId}/pages/${pKey}/sheets/${cleanSheetId}`;
  try {
    await deleteDoc(
      doc(db, 'users', uid, 'books', cleanBookId, 'pages', pKey, 'sheets', cleanSheetId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pullSolvingSheetsForPage(
  uid: string,
  bookId: string,
  pageNumber: number
): Promise<SolvingSheetRecord[]> {
  const cleanBookId = sanitizeId(bookId);
  const safePageNum = Math.max(1, Math.floor(pageNumber));
  const pKey = firestorePageKey(safePageNum);
  const path = `users/${uid}/books/${cleanBookId}/pages/${pKey}/sheets`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'books', cleanBookId, 'pages', pKey, 'sheets'),
        where('ownerId', '==', uid),
        limit(VALIDATION_LIMITS.maxSheetsPerQuery)
      )
    );
    return snap.docs
      .map((docSnap, idx) => mapFirestoreSheetDoc(docSnap, uid, cleanBookId, safePageNum, idx))
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function pullSolvingSheetsForPages(
  uid: string,
  bookId: string,
  pageNumbers: ReadonlyArray<number>
): Promise<SolvingSheetRecord[]> {
  const uniquePages = Array.from(
    new Set(pageNumbers.map((n) => Math.max(1, Math.floor(n))).filter((n) => Number.isFinite(n)))
  );
  const results: SolvingSheetRecord[] = [];
  const batchSize = 6;
  for (let i = 0; i < uniquePages.length; i += batchSize) {
    const chunk = uniquePages.slice(i, i + batchSize);
    const fetched = await Promise.all(
      chunk.map((pageNum) => pullSolvingSheetsForPage(uid, bookId, pageNum))
    );
    for (const list of fetched) {
      results.push(...list);
    }
  }
  return results;
}

function mapFirestoreBookDoc(snap: QueryDocumentSnapshot<DocumentData>, uid: string): BookMetaRecord {
  const d = snap.data();
  const kind = sanitizeBookKind(d.kind, 'pdf');
  const notebookMeta = sanitizeNotebookMeta(d.notebookMeta);
  return {
    id: snap.id,
    title: String(d.title || (kind === 'notebook' ? 'Untitled Notebook' : 'Untitled Book')),
    ...(kind === 'notebook' ? { kind } : {}),
    ...(notebookMeta ? { notebookMeta } : {}),
    fileName: String(d.fileName || ''),
    fileSize: Number(d.fileSize) || 0,
    pageCount: Number(d.pageCount) || 0,
    scope: d.scope === 'unit' || d.scope === 'lesson' ? d.scope : 'subject',
    subjectId: String(d.subjectId || ''),
    unitId: typeof d.unitId === 'string' && d.unitId ? d.unitId : undefined,
    lessonId: typeof d.lessonId === 'string' && d.lessonId ? d.lessonId : undefined,
    lastPage: Number(d.lastPage) || 1,
    bookmarks: Array.isArray(d.bookmarks) ? d.bookmarks.map(Number).filter((n) => n >= 1) : [],
    pdfFingerprint: typeof d.pdfFingerprint === 'string' ? d.pdfFingerprint : undefined,
    isSample: Boolean(d.isSample),
    globalRotation:
      d.globalRotation === 90 || d.globalRotation === 180 || d.globalRotation === 270
        ? d.globalRotation
        : 0,
    ...(d.pageRotations && typeof d.pageRotations === 'object'
      ? {
          pageRotations: Object.entries(d.pageRotations as Record<string, unknown>).reduce<
            Record<number, 0 | 90 | 180 | 270>
          >((acc, [k, v]) => {
            const pNum = Math.floor(Number(k));
            if (
              Number.isFinite(pNum) &&
              pNum >= 1 &&
              (v === 0 || v === 90 || v === 180 || v === 270)
            ) {
              acc[pNum] = v;
            }
            return acc;
          }, {}),
        }
      : {}),
    ...(typeof d.driveFileId === 'string' && d.driveFileId
      ? { driveFileId: d.driveFileId.slice(0, 200) }
      : {}),
    ...(typeof d.driveSyncedAt === 'number' &&
    Number.isFinite(d.driveSyncedAt) &&
    d.driveSyncedAt > 0
      ? { driveSyncedAt: Math.floor(d.driveSyncedAt) }
      : {}),
    ownerId: uid,
    updatedAt: toMillis(d.updatedAt),
  };
}

function mapFirestoreSheetDoc(
  docSnap: QueryDocumentSnapshot<DocumentData>,
  uid: string,
  bookId: string,
  fallbackPageNumber: number,
  idx: number
): SolvingSheetRecord {
  const d = docSnap.data();
  return sanitizeSolvingSheet(
    {
      id: docSnap.id,
      bookId,
      pageNumber: Number(d.pageNumber) || fallbackPageNumber,
      title: typeof d.title === 'string' ? d.title : `Sheet ${idx + 1}`,
      order: Number.isFinite(Number(d.order)) ? Number(d.order) : idx,
      paperStyle: d.paperStyle,
      heightScale: Number(d.heightScale) || 1.5,
      ...(d.paperColor ? { paperColor: d.paperColor } : {}),
      ...(d.lineSpacing ? { lineSpacing: d.lineSpacing } : {}),
      ...(d.orientation ? { orientation: d.orientation } : {}),
      ...(typeof d.showMarginLine === 'boolean' ? { showMarginLine: d.showMarginLine } : {}),
      sourceKind: d.sourceKind,
      strokes: Array.isArray(d.strokes) ? d.strokes : [],
      textNotes: Array.isArray(d.textNotes) ? d.textNotes : [],
      archived: Boolean(d.archived),
      ownerId: uid,
      createdAt: toMillis(d.createdAt, toMillis(d.updatedAt)),
      updatedAt: toMillis(d.updatedAt),
    },
    { bookId, pageNumber: fallbackPageNumber, order: idx }
  );
}

/**
 * Real-time catalog subscription for PDFs and notebooks across devices on the same account.
 */
export function subscribeWorkspaceBooks(
  uid: string,
  onUpdate: (books: BookMetaRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'books'),
    where('ownerId', '==', uid),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const books = snap.docs
        .map((docSnap) => mapFirestoreBookDoc(docSnap, uid))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      onUpdate(books);
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

/**
 * Real-time sheet subscription for a notebook (stored under page `p1/sheets`)
 * so edits made on one device appear live on other signed-in devices.
 */
export function subscribeNotebookSheets(
  uid: string,
  bookId: string,
  onUpdate: (sheets: SolvingSheetRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanBookId = sanitizeId(bookId);
  const pKey = firestorePageKey(1);
  const q = query(
    collection(db, 'users', uid, 'books', cleanBookId, 'pages', pKey, 'sheets'),
    where('ownerId', '==', uid),
    limit(VALIDATION_LIMITS.maxSheetsPerQuery)
  );
  return onSnapshot(
    q,
    (snap) => {
      const sheets = snap.docs
        .map((docSnap, idx) => mapFirestoreSheetDoc(docSnap, uid, cleanBookId, 1, idx))
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
      onUpdate(sheets);
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export interface FailedOutboxItem {
  key: string;
  entity: string;
  entityId: string;
  bookId?: string;
  pageNumber?: number;
  message: string;
}

export interface FlushOutboxResult {
  flushed: number;
  remaining: number;
  failedItems: FailedOutboxItem[];
  error: Error | null;
}

function isLikelyOfflineError(err: unknown): boolean {
  if (!canAttemptCloudSync()) return true;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch')
  );
}

/**
 * Replays queued offline upserts and delete tombstones in safe dependency order.
 * Isolates per-item failures (such as an oversized page doc) so one bad entry
 * never freezes the rest of the user's sync queue.
 */
export async function flushSyncOutbox(uid: string): Promise<FlushOutboxResult> {
  const entries = await getSyncOutboxForOwner(uid);
  if (entries.length === 0) {
    return { flushed: 0, remaining: 0, failedItems: [], error: null };
  }
  if (!canAttemptCloudSync()) {
    return { flushed: 0, remaining: entries.length, failedItems: [], error: null };
  }

  const ordered = sortOutboxForReplay(entries);
  let flushed = 0;
  const failedItems: FailedOutboxItem[] = [];
  let firstError: Error | null = null;

  for (let i = 0; i < ordered.length; i += 1) {
    const entry = ordered[i];
    try {
      if (entry.op === 'upsert') {
        const record = await getLocalRecordForOutbox(entry);
        if (!record) {
          // Record was deleted locally before this upsert replayed; drop stale op
          await removeSyncOutboxKeys([entry.key]);
          flushed += 1;
          continue;
        }
        switch (entry.entity) {
          case 'subject':
            await pushSubject(uid, { ...(record as SubjectRecord), ownerId: uid });
            break;
          case 'unit':
            await pushUnit(uid, { ...(record as UnitRecord), ownerId: uid });
            break;
          case 'lesson':
            await pushLesson(uid, { ...(record as LessonRecord), ownerId: uid });
            break;
          case 'book':
            await pushBookMeta(uid, { ...(record as BookMetaRecord), ownerId: uid });
            break;
          case 'page':
            await pushPageAnnotation(uid, { ...(record as PageAnnotationDoc), ownerId: uid });
            break;
          case 'sheet':
            await pushSolvingSheet(uid, { ...(record as SolvingSheetRecord), ownerId: uid });
            break;
        }
      } else {
        switch (entry.entity) {
          case 'subject':
            await removeSubject(uid, entry.entityId);
            break;
          case 'unit':
            await removeUnit(uid, entry.entityId);
            break;
          case 'lesson':
            await removeLesson(uid, entry.entityId);
            break;
          case 'book':
            await removeBookMeta(uid, entry.entityId);
            break;
          case 'page':
            if (entry.bookId && entry.pageNumber) {
              await removePageAnnotation(uid, entry.bookId, entry.pageNumber);
            }
            break;
          case 'sheet':
            if (entry.bookId && entry.pageNumber) {
              await removeSolvingSheet(uid, entry.bookId, entry.pageNumber, entry.entityId);
            }
            break;
        }
      }

      await removeSyncOutboxKeyIfUnchanged(entry.key, entry.updatedAt);
      flushed += 1;
    } catch (err) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      if (!firstError) firstError = errorObj;
      await bumpSyncOutboxAttempt(entry.key).catch(() => undefined);
      failedItems.push({
        key: entry.key,
        entity: entry.entity,
        entityId: entry.entityId,
        bookId: entry.bookId,
        pageNumber: entry.pageNumber,
        message: errorObj.message,
      });

      // Only stop early if connectivity itself dropped; otherwise skip past the failing item
      // so every other valid note in the queue keeps syncing.
      if (isLikelyOfflineError(err)) {
        const remaining = ordered.length - i;
        return {
          flushed,
          remaining,
          failedItems,
          error: firstError,
        };
      }
    }
  }

  return {
    flushed,
    remaining: failedItems.length,
    failedItems,
    error: firstError,
  };
}

