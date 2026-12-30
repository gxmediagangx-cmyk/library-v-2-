'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  FileText,
  FolderPlus,
  HardDrive,
  Library,
  MailWarning,
  Menu,
  Moon,
  NotebookPen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  BookMetaRecord,
  BookScope,
  LessonRecord,
  NotebookMeta,
  SubjectRecord,
  SyncState,
  TrashEntry,
  UnitRecord,
} from '@/lib/types';
import {
  addTrashEntry,
  claimUnownedLocalRecords,
  deleteLocalBookMetadataOnly,
  deleteLocalLesson,
  deleteLocalPdfBlob,
  deleteLocalSubject,
  deleteLocalUnit,
  enqueueSyncOp,
  enqueueSyncOpsBatch,
  getAllLocalBooks,
  getAllLocalLessons,
  getAllLocalPages,
  getAllLocalPdfIds,
  getAllLocalSolvingSheets,
  getAllLocalSubjects,
  getAllLocalUnits,
  getLastPageSyncAt,
  getLocalPagesForBook,
  getLocalPdfBlob,
  getLocalPdfBlobSizes,
  getLocalSolvingSheetsForBook,
  getSyncOutboxCount,
  getSyncOutboxForOwner,
  putLocalBook,
  putLocalLesson,
  putLocalPageAnnotation,
  putLocalPdfBlob,
  putLocalSolvingSheet,
  putLocalSolvingSheetsBatch,
  putLocalSubject,
  putLocalUnit,
  removeSyncOutboxKeyIfUnchanged,
  restoreTrashEntry,
  setLastPageSyncAt,
} from '@/lib/localDb';
import {
  downloadPdfFromDrive,
  DriveAuthError,
  ensureLibraryFolders,
  findDriveBookByAppProperty,
  listDriveFilesInFolder,
  uploadPdfToDriveResumable,
  verifyDriveFileExists,
} from '@/lib/googleDrive';
import { buildDriveBookAppProperties, reconcileDriveBooksWithCatalog } from '@/lib/driveSync';
import { canSafelyOffloadBook, getBookStoredBytes } from '@/lib/deviceStorage';
import {
  flushSyncOutbox,
  pullAllPagesForBook,
  pullSolvingSheetsForPages,
  pullWorkspaceCollections,
  pushBookMeta,
  pushLesson,
  pushPageAnnotation,
  pushSolvingSheet,
  pushSubject,
  pushUnit,
  removeBookMeta,
  removeBookSubcollectionsInCloud,
  removeLesson,
  removeSubject,
  removeUnit,
  subscribeWorkspaceBooks,
} from '@/lib/cloudSync';
import {
  applyOutboxTombstones,
  canAttemptCloudSync,
  makeOutboxKey,
  type SyncEntityType,
  type SyncOutboxEntry,
} from '@/lib/syncOutbox';
import {
  applyBookPatch,
  getBookDriveBadgeState,
  mergeBookRecords,
} from '@/lib/syncMerge';
import {
  computeNotebookSyncState,
  createNotebookRecord,
  createNotebookStarterSheets,
  getEnhancedPaperBackgroundStyle,
  getNotebookDefaultStyleLabel,
  isNotebookRecord,
  type NotebookStarterTemplate,
} from '@/lib/notebookEngine';
import { exportNotebookToPdf, triggerBrowserPdfDownload } from '@/lib/pdfExport';
import { formatBytes, formatRelativeTime, generateId, getScopeLabel } from '@/lib/format';
import { useFirebaseAuth } from './FirebaseProvider';
import type { SyncWorkspaceResult } from './StorageBackupModal';
import { PWAInstallButton } from './PWAInstallButton';
import { SyncStatusIndicator } from './SyncStatusIndicator';

const AuthModal = dynamic(() => import('./AuthModal').then((m) => m.AuthModal), { ssr: false });
const UploadBookModal = dynamic(() => import('./UploadBookModal').then((m) => m.UploadBookModal), {
  ssr: false,
});
const StorageBackupModal = dynamic(
  () => import('./StorageBackupModal').then((m) => m.StorageBackupModal),
  { ssr: false }
);
const BookEditModal = dynamic(() => import('./BookEditModal').then((m) => m.BookEditModal), {
  ssr: false,
});
const HierarchyModal = dynamic(() => import('./HierarchyModal').then((m) => m.HierarchyModal), {
  ssr: false,
});

const BookReader = dynamic(() => import('./BookReader').then((m) => m.BookReader), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh w-full flex-col items-center justify-center gap-2 bg-[#F5F2EB] text-xs text-[#6B645A] dark:bg-[#131210] dark:text-[#AEA69A]">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#C9A96E] border-t-transparent" />
      <span>Opening reader…</span>
    </div>
  ),
});

const ExportPdfModal = dynamic(() => import('./ExportPdfModal').then((m) => m.ExportPdfModal), {
  ssr: false,
});

const SavedExportsModal = dynamic(
  () => import('./SavedExportsModal').then((m) => m.SavedExportsModal),
  { ssr: false }
);

const NewNotebookModal = dynamic(
  () => import('./NewNotebookModal').then((m) => m.NewNotebookModal),
  { ssr: false }
);

const NotebookStudio = dynamic(
  () => import('./NotebookStudio').then((m) => m.NotebookStudio),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-dvh w-full flex-col items-center justify-center gap-2 bg-[#F5F2EB] text-xs text-[#6B645A] dark:bg-[#131210] dark:text-[#AEA69A]">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#C9A96E] border-t-transparent" />
        <span>Opening notebook…</span>
      </div>
    ),
  }
);

type SelectionState =
  | { type: 'all' }
  | { type: 'subject'; id: string }
  | { type: 'unit'; id: string }
  | { type: 'lesson'; id: string };

type ModalState =
  | null
  | { kind: 'auth' }
  | { kind: 'upload'; defaultScope: BookScope; subjectId?: string; unitId?: string; lessonId?: string }
  | { kind: 'newNotebook'; defaultScope: BookScope; subjectId?: string; unitId?: string; lessonId?: string }
  | { kind: 'storage' }
  | { kind: 'exportPdf'; book: BookMetaRecord }
  | { kind: 'savedExports'; book?: BookMetaRecord }
  | { kind: 'create'; target: 'subject' | 'unit' | 'lesson'; subjectId?: string; unitId?: string; parentLabel?: string }
  | {
      kind: 'edit';
      target: 'subject' | 'unit' | 'lesson';
      id: string;
      initialTitle: string;
      initialColor?: string;
      initialDescription?: string;
      parentLabel?: string;
    }
  | { kind: 'editBook'; book: BookMetaRecord };

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function createTrashRecord(
  params: Omit<TrashEntry, 'id' | 'deletedAt'>
): TrashEntry {
  return {
    ...params,
    id: generateId('trash'),
    deletedAt: Date.now(),
  };
}

export function StudyWorkspace() {
  const {
    user,
    authReady,
    authBusy,
    authError,
    emailVerified,
    driveAccessToken,
    driveAccountEmail,
    driveLinkedEmail,
    drivePreviouslyLinked,
    driveConnected,
    connectGoogleDrive,
    disconnectGoogleDrive,
    handleDriveUnauthorized,
    logOut,
    clearAuthError,
  } = useFirebaseAuth();

  const cloudUserId = user && emailVerified ? user.uid : null;

  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [lessons, setLessons] = useState<LessonRecord[]>([]);
  const [books, setBooks] = useState<BookMetaRecord[]>([]);
  const [localPdfIds, setLocalPdfIds] = useState<Set<string>>(new Set());
  const [localBlobSizes, setLocalBlobSizes] = useState<Map<string, number>>(new Map());

  const [selection, setSelection] = useState<SelectionState>({ type: 'all' });
  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(new Set());
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [libraryKindFilter, setLibraryKindFilter] = useState<'all' | 'pdf' | 'notebook'>('all');
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);
  const [confirmDeleteSubjectId, setConfirmDeleteSubjectId] = useState<string | null>(null);
  const [confirmOffloadBookId, setConfirmOffloadBookId] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('local');
  const [syncErrorDetail, setSyncErrorDetail] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [outboxEntries, setOutboxEntries] = useState<SyncOutboxEntry[]>([]);
  const [failedOutboxByKey, setFailedOutboxByKey] = useState<Map<string, string>>(new Map());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [undoToast, setUndoToast] = useState<TrashEntry | null>(null);
  const [driveNotice, setDriveNotice] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [driveJobs, setDriveJobs] = useState<
    Record<string, { phase: 'uploading' | 'downloading'; progress: number; label: string }>
  >({});
  const [driveStatusText, setDriveStatusText] = useState<string | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const lessonSaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const dirtyLessonsRef = useRef<Map<string, LessonRecord>>(new Map());
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const driveNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudSyncedUidRef = useRef<string | null>(null);
  const lastVisibilityPullRef = useRef<number>(0);
  const booksRef = useRef<BookMetaRecord[]>([]);
  const subjectsRef = useRef<SubjectRecord[]>([]);

  useEffect(() => {
    booksRef.current = books;
  }, [books]);

  useEffect(() => {
    subjectsRef.current = subjects;
  }, [subjects]);

  const showDriveNotice = useCallback((message: string, durationMs = 5500) => {
    setDriveNotice(message);
    if (driveNoticeTimerRef.current) clearTimeout(driveNoticeTimerRef.current);
    driveNoticeTimerRef.current = setTimeout(() => {
      setDriveNotice((curr) => (curr === message ? null : curr));
    }, durationMs);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('the_library_theme');
      const prefersDark =
        saved === 'dark' ||
        (saved !== 'light' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', prefersDark);
      queueMicrotask(() => setDarkMode(prefersDark));
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('the_library_theme', next ? 'dark' : 'light');
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const filterForAccount = useCallback(
    <T extends { ownerId?: string }>(items: T[], uid: string | null) =>
      uid ? items.filter((item) => !item.ownerId || item.ownerId === uid) : items.filter((item) => !item.ownerId),
    []
  );

  const loadLocalWorkspace = useCallback(
    async (uidOverride?: string | null) => {
      const targetUid = uidOverride !== undefined ? uidOverride : user?.uid || null;
      const [allSubjs, allUnts, allLes, allBks, pdfIds, blobSizes] = await Promise.all([
        getAllLocalSubjects(),
        getAllLocalUnits(),
        getAllLocalLessons(),
        getAllLocalBooks(),
        getAllLocalPdfIds(),
        getLocalPdfBlobSizes(),
      ]);
      const subjs = filterForAccount(allSubjs, targetUid);
      const unts = filterForAccount(allUnts, targetUid);
      const les = filterForAccount(allLes, targetUid);
      const bks = filterForAccount(allBks, targetUid);
      setSubjects(subjs);
      setUnits(unts);
      setLessons(les);
      setBooks(bks);
      setLocalPdfIds(pdfIds);
      setLocalBlobSizes(blobSizes);
      setExpandedSubjects((prev) => (prev.size > 0 ? prev : new Set(subjs.map((s) => s.id))));
      setExpandedUnits((prev) => (prev.size > 0 ? prev : new Set(unts.slice(0, 2).map((u) => u.id))));
      setLoading(false);
    },
    [filterForAccount, user?.uid]
  );

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    const activeUid = user?.uid || null;
    Promise.all([
      getAllLocalSubjects(),
      getAllLocalUnits(),
      getAllLocalLessons(),
      getAllLocalBooks(),
      getAllLocalPdfIds(),
      getLocalPdfBlobSizes(),
    ])
      .then(([allSubjs, allUnts, allLes, allBks, pdfIds, blobSizes]) => {
        if (!active) return;
        const subjs = filterForAccount(allSubjs, activeUid);
        const unts = filterForAccount(allUnts, activeUid);
        const les = filterForAccount(allLes, activeUid);
        const bks = filterForAccount(allBks, activeUid);
        setSubjects(subjs);
        setUnits(unts);
        setLessons(les);
        setBooks(bks);
        setLocalPdfIds(pdfIds);
        setLocalBlobSizes(blobSizes);
        setExpandedSubjects((prev) => (prev.size > 0 ? prev : new Set(subjs.map((s) => s.id))));
        setExpandedUnits((prev) => (prev.size > 0 ? prev : new Set(unts.slice(0, 2).map((u) => u.id))));
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, filterForAccount, user?.uid]);

  const refreshPendingSyncCount = useCallback(async (uid: string | null) => {
    if (!uid) {
      setPendingSyncCount(0);
      setOutboxEntries([]);
      return;
    }
    try {
      const entries = await getSyncOutboxForOwner(uid);
      setOutboxEntries(entries);
      setPendingSyncCount(entries.length);
    } catch {
      // Ignore count read errors
    }
  }, []);

  const queueAndPushUpsert = useCallback(
    (
      uid: string | null,
      entity: SyncEntityType,
      entityId: string,
      updatedAt: number,
      pushFn: () => Promise<void>,
      extra?: { bookId?: string; pageNumber?: number }
    ) => {
      if (!uid) return;
      const key = makeOutboxKey(uid, entity, entityId);
      void enqueueSyncOp({
        ownerId: uid,
        entity,
        entityId,
        op: 'upsert',
        updatedAt,
        ...extra,
      })
        .then(() => refreshPendingSyncCount(uid))
        .then(() => {
          if (!canAttemptCloudSync()) {
            setSyncState('local');
            return;
          }
          return pushFn()
            .then(() => removeSyncOutboxKeyIfUnchanged(key, updatedAt))
            .then(() => refreshPendingSyncCount(uid))
            .catch(() => setSyncState('error'));
        })
        .catch(() => undefined);
    },
    [refreshPendingSyncCount]
  );

  const queueAndPushDelete = useCallback(
    (
      uid: string | null,
      entity: SyncEntityType,
      entityId: string,
      deletedAt: number,
      removeFn: () => Promise<void>,
      extra?: { bookId?: string; pageNumber?: number }
    ) => {
      if (!uid) return;
      const key = makeOutboxKey(uid, entity, entityId);
      void enqueueSyncOp({
        ownerId: uid,
        entity,
        entityId,
        op: 'delete',
        updatedAt: deletedAt,
        ...extra,
      })
        .then(() => refreshPendingSyncCount(uid))
        .then(() => {
          if (!canAttemptCloudSync()) {
            setSyncState('local');
            return;
          }
          return removeFn()
            .then(() => removeSyncOutboxKeyIfUnchanged(key, deletedAt))
            .then(() => refreshPendingSyncCount(uid))
            .catch(() => setSyncState('error'));
        })
        .catch(() => undefined);
    },
    [refreshPendingSyncCount]
  );

  const syncWorkspaceWithCloud = useCallback(
    async (uid: string, forceFullPages = false): Promise<SyncWorkspaceResult> => {
      if (!canAttemptCloudSync()) {
        await refreshPendingSyncCount(uid);
        setSyncState('local');
        return { status: 'offline' };
      }
      setSyncState('syncing');
      setSyncErrorDetail(null);
      const failedItems: Array<{ label: string; reason: string }> = [];
      let pushedPages = 0;
      let pulledPages = 0;
      let pulledSheets = 0;

      try {
        // Assign any local offline items (ownerId unset) to this account safely
        await claimUnownedLocalRecords(uid);

        // 1. Replay durable outbox (upserts + delete tombstones) BEFORE pulling remote state.
        // Failing individual items never block the rest of the queue.
        const outboxResult = await flushSyncOutbox(uid);
        setPendingSyncCount(outboxResult.remaining);
        const nextFailedMap = new Map<string, string>();
        for (const f of outboxResult.failedItems) {
          nextFailedMap.set(f.key, f.message);
          failedItems.push({
            label: f.pageNumber ? `${f.entity} p.${f.pageNumber}` : f.entity,
            reason: f.message,
          });
        }
        setFailedOutboxByKey(nextFailedMap);

        const remainingOutbox = await getSyncOutboxForOwner(uid);
        const syncStartedAt = Date.now();
        const remote = await pullWorkspaceCollections(uid);
        const [
          allLocalSubjs,
          allLocalUnits,
          allLocalLessons,
          allLocalBooks,
          allLocalPages,
          allLocalSheets,
          lastPageSync,
        ] = await Promise.all([
          getAllLocalSubjects(),
          getAllLocalUnits(),
          getAllLocalLessons(),
          getAllLocalBooks(),
          getAllLocalPages(),
          getAllLocalSolvingSheets().catch(() => []),
          getLastPageSyncAt(uid),
        ]);

        // Suppress any remote records that still have a pending local delete tombstone
        const safeRemoteSubjects = applyOutboxTombstones(remote.subjects, 'subject', remainingOutbox);
        const safeRemoteUnits = applyOutboxTombstones(remote.units, 'unit', remainingOutbox);
        const safeRemoteLessons = applyOutboxTombstones(remote.lessons, 'lesson', remainingOutbox);
        const safeRemoteBooks = applyOutboxTombstones(remote.books, 'book', remainingOutbox);

        const localSubjs = filterForAccount(allLocalSubjs, uid);
        const localUnits = filterForAccount(allLocalUnits, uid);
        const localLessons = filterForAccount(allLocalLessons, uid);
        const localBooks = filterForAccount(allLocalBooks, uid);
        const localPages = filterForAccount(allLocalPages, uid);
        const localSheets = filterForAccount(allLocalSheets, uid);

        const merge = <T extends { id: string; updatedAt: number }>(loc: T[], rem: T[]) => {
          const map = new Map<string, T>();
          for (const item of loc) map.set(item.id, item);
          for (const item of rem) {
            const existing = map.get(item.id);
            if (!existing || item.updatedAt > existing.updatedAt) {
              map.set(item.id, item);
            }
          }
          return Array.from(map.values());
        };

        const mergedSubjs = merge(localSubjs, safeRemoteSubjects).sort((a, b) => a.order - b.order);
        const mergedUnits = merge(localUnits, safeRemoteUnits).sort((a, b) => a.order - b.order);
        const mergedLessons = merge(localLessons, safeRemoteLessons).sort((a, b) => a.order - b.order);
        const bookMergeMap = new Map<string, BookMetaRecord>();
        for (const item of localBooks) bookMergeMap.set(item.id, item);
        for (const item of safeRemoteBooks) {
          const existing = bookMergeMap.get(item.id);
          bookMergeMap.set(item.id, existing ? mergeBookRecords(existing, item) : item);
        }
        const mergedBooks = Array.from(bookMergeMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

        await Promise.all([
          ...mergedSubjs.map((s) => putLocalSubject({ ...s, ownerId: uid })),
          ...mergedUnits.map((u) => putLocalUnit({ ...u, ownerId: uid })),
          ...mergedLessons.map((l) => putLocalLesson({ ...l, ownerId: uid })),
          ...mergedBooks.map((b) => putLocalBook({ ...b, ownerId: uid })),
        ]);

        // Update UI state immediately after local merge so books added on another
        // device always appear even if a follow-up push fails.
        lastVisibilityPullRef.current = Date.now();
        setSubjects(mergedSubjs);
        setUnits(mergedUnits);
        setLessons(mergedLessons);
        setBooks(mergedBooks);
        setExpandedSubjects((prev) => (prev.size > 0 ? prev : new Set(mergedSubjs.map((s) => s.id))));

        const remSubjMap = new Map(safeRemoteSubjects.map((s) => [s.id, s]));
        const remUnitMap = new Map(safeRemoteUnits.map((u) => [u.id, u]));
        const remLesMap = new Map(safeRemoteLessons.map((l) => [l.id, l]));
        const remBookMap = new Map(safeRemoteBooks.map((b) => [b.id, b]));

        const metaTasks: Array<{ label: string; run: () => Promise<void> }> = [
          ...mergedSubjs
            .filter((s) => !remSubjMap.has(s.id) || s.updatedAt > (remSubjMap.get(s.id)?.updatedAt || 0))
            .map((s) => ({ label: `subject "${s.title}"`, run: () => pushSubject(uid, s) })),
          ...mergedUnits
            .filter((u) => !remUnitMap.has(u.id) || u.updatedAt > (remUnitMap.get(u.id)?.updatedAt || 0))
            .map((u) => ({ label: `unit "${u.title}"`, run: () => pushUnit(uid, u) })),
          ...mergedLessons
            .filter((l) => !remLesMap.has(l.id) || l.updatedAt > (remLesMap.get(l.id)?.updatedAt || 0))
            .map((l) => ({ label: `lesson "${l.title}"`, run: () => pushLesson(uid, l) })),
          ...mergedBooks
            .filter((b) => {
              const rem = remBookMap.get(b.id);
              if (!rem) return true;
              return (
                b.updatedAt > rem.updatedAt ||
                Boolean(b.driveFileId && !rem.driveFileId) ||
                (b.pageCount > 1 && rem.pageCount <= 1)
              );
            })
            .map((b) => ({ label: `book "${b.title}"`, run: () => pushBookMeta(uid, b) })),
        ];
        await Promise.all(
          metaTasks.map(async (t) => {
            try {
              await t.run();
            } catch (err) {
              failedItems.push({
                label: t.label,
                reason: err instanceof Error ? err.message : 'Write failed',
              });
            }
          })
        );

        // Push local page annotations updated since last sync — isolate errors per page
        const pagesToPush = forceFullPages
          ? localPages
          : localPages.filter((p) => p.updatedAt > lastPageSync);
        for (const page of pagesToPush) {
          try {
            await pushPageAnnotation(uid, { ...page, ownerId: uid });
            pushedPages += 1;
          } catch (err) {
            failedItems.push({
              label: `page ${page.pageNumber}`,
              reason: err instanceof Error ? err.message : 'Page sync failed',
            });
          }
        }

        // Push updated local solving sheets too so Device A's blank sheets reach cloud
        const sheetsToPush = forceFullPages
          ? localSheets
          : localSheets.filter((s) => s.updatedAt > lastPageSync);
        for (const sheet of sheetsToPush) {
          try {
            await pushSolvingSheet(uid, { ...sheet, ownerId: uid });
          } catch (err) {
            failedItems.push({
              label: `sheet "${sheet.title}"`,
              reason: err instanceof Error ? err.message : 'Sheet sync failed',
            });
          }
        }

        // Always pull remote pages incrementally so Device B receives Device A's updates
        // even when Device B already has local annotations stored.
        const localPageMap = new Map(localPages.map((p) => [p.id, p]));
        const localSheetMap = new Map(localSheets.map((s) => [s.id, s]));
        for (const book of safeRemoteBooks) {
          const remotePages = applyOutboxTombstones(
            await pullAllPagesForBook(uid, book.id),
            'page',
            remainingOutbox
          );
          const pageNumbersForSheets = new Set<number>();
          for (const rp of remotePages) {
            pageNumbersForSheets.add(rp.pageNumber);
            const existing = localPageMap.get(rp.id);
            if (!existing || rp.updatedAt > existing.updatedAt) {
              await putLocalPageAnnotation(rp);
              localPageMap.set(rp.id, rp);
              pulledPages += 1;
            }
          }
          for (const ls of localSheets) {
            if (ls.bookId === book.id) pageNumbersForSheets.add(ls.pageNumber);
          }
          if (pageNumbersForSheets.size > 0) {
            const remoteSheets = applyOutboxTombstones(
              await pullSolvingSheetsForPages(uid, book.id, Array.from(pageNumbersForSheets)),
              'sheet',
              remainingOutbox
            );
            for (const rs of remoteSheets) {
              const existingSheet = localSheetMap.get(rs.id);
              if (!existingSheet || rs.updatedAt > existingSheet.updatedAt) {
                await putLocalSolvingSheet(rs);
                localSheetMap.set(rs.id, rs);
                pulledSheets += 1;
              }
            }
          }
        }

        if (failedItems.length === 0) {
          await setLastPageSyncAt(uid, syncStartedAt);
          await refreshPendingSyncCount(uid);
          setSyncState('synced');
          return { status: 'synced', pushedPages, pulledPages, pulledSheets };
        }

        await refreshPendingSyncCount(uid);
        const firstReason = failedItems[0]?.reason || 'Some items could not sync.';
        const summaryMsg =
          failedItems.length === 1
            ? `Synced everything except ${failedItems[0].label}: ${firstReason}`
            : `Synced most notes, but ${failedItems.length} item(s) need attention (${failedItems[0].label}: ${firstReason}).`;
        setSyncState('error');
        setSyncErrorDetail(summaryMsg);
        return {
          status: 'partial',
          pushedPages,
          pulledPages,
          pulledSheets,
          failedCount: failedItems.length,
          message: summaryMsg,
        };
      } catch (err) {
        await refreshPendingSyncCount(uid);
        setSyncState('error');
        const raw = err instanceof Error ? err.message : '';
        let msg: string;
        if (raw.toLowerCase().includes('quota')) {
          msg = 'Daily cloud free-tier limit reached — notes stay safe locally and sync resets tomorrow.';
        } else if (raw.toLowerCase().includes('permission')) {
          msg = 'Cloud permission check blocked sync — verify your email and ensure Firestore rules are published for this project.';
        } else {
          msg = 'Could not reach cloud sync right now. Your work is still saved safely in this browser.';
        }
        setSyncErrorDetail(msg);
        return { status: 'error', message: msg };
      }
    },
    [filterForAccount, refreshPendingSyncCount]
  );

  useEffect(() => {
    if (!authReady || loading) return;
    if (!cloudUserId) {
      cloudSyncedUidRef.current = null;
      queueMicrotask(() => {
        setPendingSyncCount(0);
        setSyncState('local');
      });
      return;
    }
    if (!canAttemptCloudSync()) {
      queueMicrotask(() => {
        void refreshPendingSyncCount(cloudUserId);
        setSyncState('local');
      });
      return;
    }
    if (cloudSyncedUidRef.current === cloudUserId) {
      queueMicrotask(() => {
        void refreshPendingSyncCount(cloudUserId);
      });
      return;
    }
    cloudSyncedUidRef.current = cloudUserId;
    queueMicrotask(() => {
      void refreshPendingSyncCount(cloudUserId);
      void syncWorkspaceWithCloud(cloudUserId, false);
    });
  }, [authReady, cloudUserId, loading, refreshPendingSyncCount, syncWorkspaceWithCloud]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Real-time multi-device catalog listener so notebooks created or edited on one
  // device appear live across all 3 devices without needing a manual refresh.
  useEffect(() => {
    if (!cloudUserId || loading) return;
    const unsub = subscribeWorkspaceBooks(
      cloudUserId,
      async (remoteBooks) => {
        try {
          const outbox = await getSyncOutboxForOwner(cloudUserId);
          setOutboxEntries(outbox);
          setPendingSyncCount(outbox.length);
          const safeRemote = applyOutboxTombstones(remoteBooks, 'book', outbox);
          const localMap = new Map(booksRef.current.map((b) => [b.id, b]));
          let changed = false;

          for (const rem of safeRemote) {
            const loc = localMap.get(rem.id);
            if (!loc) {
              localMap.set(rem.id, rem);
              await putLocalBook(rem);
              changed = true;
            } else {
              const merged = mergeBookRecords(loc, rem);
              if (
                merged.updatedAt !== loc.updatedAt ||
                merged.title !== loc.title ||
                merged.pageCount !== loc.pageCount ||
                merged.scope !== loc.scope ||
                merged.subjectId !== loc.subjectId ||
                merged.unitId !== loc.unitId ||
                merged.lessonId !== loc.lessonId ||
                merged.kind !== loc.kind
              ) {
                localMap.set(rem.id, merged);
                await putLocalBook(merged);
                changed = true;
              }
            }
          }

          if (changed) {
            setBooks(
              Array.from(localMap.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
            );
          }
        } catch {
          // Keep current local state intact if live merge hits an error
        }
      },
      () => undefined
    );
    return () => unsub();
  }, [cloudUserId, loading]);

  useEffect(() => {
    if (!cloudUserId) return;
    const handleOnline = () => {
      cloudSyncedUidRef.current = cloudUserId;
      void syncWorkspaceWithCloud(cloudUserId, false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && canAttemptCloudSync()) {
        const shouldPullFresh = Date.now() - lastVisibilityPullRef.current > 30_000;
        void getSyncOutboxCount(cloudUserId)
          .then((count) => {
            setPendingSyncCount(count);
            if (count > 0 || shouldPullFresh) {
              void syncWorkspaceWithCloud(cloudUserId, false);
            }
          })
          .catch(() => {
            if (shouldPullFresh) void syncWorkspaceWithCloud(cloudUserId, false);
          });
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [cloudUserId, syncWorkspaceWithCloud]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const lessonMap = useMemo(() => new Map(lessons.map((l) => [l.id, l])), [lessons]);

  const getBookBreadcrumb = useCallback(
    (b: BookMetaRecord) => {
      const subj = subjectMap.get(b.subjectId)?.title || 'Subject';
      if (b.scope === 'subject') return `${subj} · Whole Subject`;
      const unt = b.unitId ? unitMap.get(b.unitId)?.title : '';
      if (b.scope === 'unit') return `${subj} / ${unt || 'Unit'}`;
      const les = b.lessonId ? lessonMap.get(b.lessonId)?.title : '';
      return `${subj} / ${unt || 'Unit'} / ${les || 'Lesson'}`;
    },
    [lessonMap, subjectMap, unitMap]
  );

  const activeBook = useMemo(
    () => (activeBookId ? books.find((b) => b.id === activeBookId) || null : null),
    [activeBookId, books]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((b) => {
      if (libraryKindFilter === 'pdf' && isNotebookRecord(b)) return false;
      if (libraryKindFilter === 'notebook' && !isNotebookRecord(b)) return false;
      if (selection.type === 'subject' && b.subjectId !== selection.id) return false;
      if (selection.type === 'unit') {
        const matchesUnit = b.unitId === selection.id;
        const matchesWholeSubject =
          b.scope === 'subject' && b.subjectId === unitMap.get(selection.id)?.subjectId;
        if (!matchesUnit && !matchesWholeSubject) return false;
      }
      if (selection.type === 'lesson') {
        const les = lessonMap.get(selection.id);
        const matchesLesson = b.lessonId === selection.id;
        const matchesParentUnit = b.scope === 'unit' && b.unitId === les?.unitId;
        const matchesWholeSubject = b.scope === 'subject' && b.subjectId === les?.subjectId;
        if (!matchesLesson && !matchesParentUnit && !matchesWholeSubject) return false;
      }
      if (!q) return true;
      const haystack = `${b.title} ${b.fileName} ${getBookBreadcrumb(b)} ${isNotebookRecord(b) ? 'notebook blank document' : 'pdf'}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [books, getBookBreadcrumb, lessonMap, libraryKindFilter, searchQuery, selection, unitMap]);

  const { directBooks, referenceBooks } = useMemo(() => {
    if (selection.type === 'all' || selection.type === 'subject') {
      return { directBooks: filteredBooks, referenceBooks: [] as BookMetaRecord[] };
    }
    const direct: BookMetaRecord[] = [];
    const refs: BookMetaRecord[] = [];
    for (const b of filteredBooks) {
      if (selection.type === 'unit' && b.scope === 'subject') refs.push(b);
      else if (selection.type === 'lesson' && b.scope !== 'lesson') refs.push(b);
      else direct.push(b);
    }
    return { directBooks: direct, referenceBooks: refs };
  }, [filteredBooks, selection]);

  const activeLesson = selection.type === 'lesson' ? lessonMap.get(selection.id) || null : null;

  const headerTitle = useMemo(() => {
    if (selection.type === 'all') return 'Complete Catalog';
    if (selection.type === 'subject') return subjectMap.get(selection.id)?.title || 'Subject';
    if (selection.type === 'unit') return unitMap.get(selection.id)?.title || 'Unit';
    return lessonMap.get(selection.id)?.title || 'Lesson';
  }, [lessonMap, selection, subjectMap, unitMap]);

  const headerSubtitle = useMemo(() => {
    if (selection.type === 'all') {
      return `${subjects.length} ${subjects.length === 1 ? 'subject' : 'subjects'} · ${books.length} ${books.length === 1 ? 'volume' : 'volumes'}`;
    }
    if (selection.type === 'subject') {
      const unitCount = units.filter((u) => u.subjectId === selection.id).length;
      const bookCount = books.filter((b) => b.subjectId === selection.id).length;
      return `${unitCount} ${unitCount === 1 ? 'unit' : 'units'} · ${bookCount} ${bookCount === 1 ? 'volume' : 'volumes'}`;
    }
    if (selection.type === 'unit') {
      const u = unitMap.get(selection.id);
      const subj = u ? subjectMap.get(u.subjectId)?.title : '';
      return subj ? `${subj} · Unit shelf` : 'Unit shelf';
    }
    const l = lessonMap.get(selection.id);
    const subj = l ? subjectMap.get(l.subjectId)?.title : '';
    const unt = l ? unitMap.get(l.unitId)?.title : '';
    return [subj, unt].filter(Boolean).join(' / ');
  }, [books, lessonMap, selection, subjectMap, subjects.length, unitMap, units]);

  const handleCreateHierarchy = async (
    target: 'subject' | 'unit' | 'lesson',
    data: { title: string; color: string; description: string },
    subjectId?: string,
    unitId?: string
  ) => {
    const now = Date.now();
    if (target === 'subject') {
      const record: SubjectRecord = {
        id: generateId('subj'),
        title: data.title,
        color: data.color,
        description: data.description,
        order: subjects.length,
        ownerId: user?.uid,
        updatedAt: now,
      };
      await putLocalSubject(record);
      setSubjects((prev) => [...prev, record]);
      setExpandedSubjects((prev) => new Set(prev).add(record.id));
      setSelection({ type: 'subject', id: record.id });
      queueAndPushUpsert(cloudUserId, 'subject', record.id, now, () => pushSubject(cloudUserId!, record));
    } else if (target === 'unit' && subjectId) {
      const record: UnitRecord = {
        id: generateId('unit'),
        subjectId,
        title: data.title,
        description: data.description,
        order: units.filter((u) => u.subjectId === subjectId).length,
        ownerId: user?.uid,
        updatedAt: now,
      };
      await putLocalUnit(record);
      setUnits((prev) => [...prev, record]);
      setExpandedSubjects((prev) => new Set(prev).add(subjectId));
      setExpandedUnits((prev) => new Set(prev).add(record.id));
      setSelection({ type: 'unit', id: record.id });
      queueAndPushUpsert(cloudUserId, 'unit', record.id, now, () => pushUnit(cloudUserId!, record));
    } else if (target === 'lesson' && subjectId && unitId) {
      const record: LessonRecord = {
        id: generateId('les'),
        subjectId,
        unitId,
        title: data.title,
        summary: data.description,
        order: lessons.filter((l) => l.unitId === unitId).length,
        ownerId: user?.uid,
        updatedAt: now,
      };
      await putLocalLesson(record);
      setLessons((prev) => [...prev, record]);
      setExpandedUnits((prev) => new Set(prev).add(unitId));
      setSelection({ type: 'lesson', id: record.id });
      queueAndPushUpsert(cloudUserId, 'lesson', record.id, now, () => pushLesson(cloudUserId!, record));
    }
  };

  const handleUpdateHierarchy = async (
    target: 'subject' | 'unit' | 'lesson',
    id: string,
    data: { title: string; color: string; description: string }
  ) => {
    const now = Date.now();
    if (target === 'subject') {
      const existing = subjects.find((s) => s.id === id);
      if (!existing) return;
      const updated: SubjectRecord = {
        ...existing,
        title: data.title,
        color: data.color,
        description: data.description,
        updatedAt: now,
      };
      await putLocalSubject(updated);
      setSubjects((prev) => prev.map((s) => (s.id === id ? updated : s)));
      queueAndPushUpsert(cloudUserId, 'subject', id, now, () => pushSubject(cloudUserId!, updated));
    } else if (target === 'unit') {
      const existing = units.find((u) => u.id === id);
      if (!existing) return;
      const updated: UnitRecord = {
        ...existing,
        title: data.title,
        description: data.description,
        updatedAt: now,
      };
      await putLocalUnit(updated);
      setUnits((prev) => prev.map((u) => (u.id === id ? updated : u)));
      queueAndPushUpsert(cloudUserId, 'unit', id, now, () => pushUnit(cloudUserId!, updated));
    } else if (target === 'lesson') {
      const existing = lessons.find((l) => l.id === id);
      if (!existing) return;
      const updated: LessonRecord = {
        ...existing,
        title: data.title,
        summary: data.description,
        updatedAt: now,
      };
      await putLocalLesson(updated);
      setLessons((prev) => prev.map((l) => (l.id === id ? updated : l)));
      queueAndPushUpsert(cloudUserId, 'lesson', id, now, () => pushLesson(cloudUserId!, updated));
    }
  };

  const handleUpdateBook = useCallback(
    (updated: BookMetaRecord) => {
      booksRef.current = booksRef.current.map((b) => (b.id === updated.id ? updated : b));
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      void putLocalBook(updated);
      queueAndPushUpsert(cloudUserId, 'book', updated.id, updated.updatedAt, () =>
        pushBookMeta(cloudUserId!, updated)
      );
    },
    [cloudUserId, queueAndPushUpsert]
  );

  const handlePatchBook = useCallback(
    (bookId: string, patch: Partial<BookMetaRecord>) => {
      const current = booksRef.current.find((b) => b.id === bookId);
      if (!current) return;
      const updated = applyBookPatch(current, patch);
      booksRef.current = booksRef.current.map((b) => (b.id === bookId ? updated : b));
      setBooks((prev) =>
        prev.map((b) => (b.id === bookId ? applyBookPatch(b, patch, updated.updatedAt) : b))
      );
      void putLocalBook(updated);
      queueAndPushUpsert(cloudUserId, 'book', updated.id, updated.updatedAt, () =>
        pushBookMeta(cloudUserId!, updated)
      );
    },
    [cloudUserId, queueAndPushUpsert]
  );

  const uploadBookPdfToDrive = useCallback(
    async (book: BookMetaRecord, blobOverride?: Blob, tokenOverride?: string): Promise<boolean> => {
      let token = tokenOverride || driveAccessToken;
      if (!token) return false;
      const blob = blobOverride || (await getLocalPdfBlob(book.id));
      if (!blob) return false;

      setDriveJobs((prev) => ({
        ...prev,
        [book.id]: { phase: 'uploading', progress: 0, label: book.title },
      }));
      try {
        const folders = await ensureLibraryFolders(token);
        let driveFileId: string | undefined;
        if (book.driveFileId) {
          const verified = await verifyDriveFileExists(token, book.driveFileId);
          if (verified.exists) {
            driveFileId = book.driveFileId;
          }
        }
        if (!driveFileId) {
          const found = await findDriveBookByAppProperty(token, book.id, folders.booksId);
          if (found?.id) {
            const verifiedFound = await verifyDriveFileExists(token, found.id);
            if (verifiedFound.exists) {
              driveFileId = found.id;
            }
          }
        }
        if (!driveFileId) {
          const uploaded = await uploadPdfToDriveResumable({
            token,
            blob,
            fileName: book.fileName || `${book.title}.pdf`,
            folderId: folders.booksId,
            appProperties: buildDriveBookAppProperties(book),
            onProgress: (fraction) => {
              setDriveJobs((prev) => ({
                ...prev,
                [book.id]: {
                  phase: 'uploading',
                  progress: Math.round(fraction * 100),
                  label: book.title,
                },
              }));
            },
          });
          driveFileId = uploaded.id;
        }
        handlePatchBook(book.id, {
          driveFileId,
          driveSyncedAt: Date.now(),
        });
        const msg = `Backed up "${book.title}" to Google Drive.`;
        setDriveStatusText(msg);
        showDriveNotice(msg);
        return true;
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveUnauthorized();
          setDriveStatusText('Google Drive session expired. Reconnect Drive to resume backup.');
        } else {
          setDriveStatusText(
            err instanceof Error ? err.message : `Could not back up "${book.title}" to Drive.`
          );
        }
        return false;
      } finally {
        setDriveJobs((prev) => {
          const next = { ...prev };
          delete next[book.id];
          return next;
        });
      }
    },
    [driveAccessToken, handleDriveUnauthorized, handlePatchBook, showDriveNotice]
  );

  const scanDriveForBooks = useCallback(
    async (tokenOverride?: string, silent = false): Promise<number> => {
      const token = tokenOverride || driveAccessToken;
      if (!token) {
        if (!silent) {
          setDriveStatusText('Connect Google Drive first to check for books from other devices.');
        }
        return 0;
      }
      setDriveBusy(true);
      if (!silent) {
        setDriveStatusText('Checking Google Drive ("The Library/Books") for books…');
      }
      try {
        const folders = await ensureLibraryFolders(token);
        const driveFiles = await listDriveFilesInFolder(token, folders.booksId);
        const { linkedUpdates, discoveredBooks, newSubject } = reconcileDriveBooksWithCatalog({
          driveFiles,
          existingBooks: booksRef.current,
          existingSubjects: subjectsRef.current,
          ownerId: user?.uid || null,
        });

        if (newSubject) {
          await putLocalSubject(newSubject);
          setSubjects((prev) => (prev.some((s) => s.id === newSubject.id) ? prev : [...prev, newSubject]));
          setExpandedSubjects((prev) => new Set(prev).add(newSubject.id));
          queueAndPushUpsert(cloudUserId, 'subject', newSubject.id, newSubject.updatedAt, () =>
            pushSubject(cloudUserId!, newSubject)
          );
        }

        if (linkedUpdates.length > 0 || discoveredBooks.length > 0) {
          await Promise.all([
            ...linkedUpdates.map((b) => putLocalBook(b)),
            ...discoveredBooks.map((b) => putLocalBook(b)),
          ]);
          const linkedMap = new Map(linkedUpdates.map((b) => [b.id, b]));
          setBooks((prev) => {
            const updated = prev.map((b) => linkedMap.get(b.id) || b);
            const seen = new Set(updated.map((b) => b.id));
            const additions = discoveredBooks.filter((b) => !seen.has(b.id));
            return [...additions, ...updated].sort((a, b) => b.updatedAt - a.updatedAt);
          });
          for (const b of [...linkedUpdates, ...discoveredBooks]) {
            queueAndPushUpsert(cloudUserId, 'book', b.id, b.updatedAt, () =>
              pushBookMeta(cloudUserId!, b)
            );
          }
        }

        const totalChanges = discoveredBooks.length + linkedUpdates.length;
        if (discoveredBooks.length > 0) {
          const msg = `Found and added ${discoveredBooks.length} book${discoveredBooks.length === 1 ? '' : 's'} from Google Drive.`;
          setDriveStatusText(msg);
          showDriveNotice(msg);
        } else if (linkedUpdates.length > 0) {
          const msg = `Linked ${linkedUpdates.length} existing book${linkedUpdates.length === 1 ? '' : 's'} with Google Drive.`;
          setDriveStatusText(msg);
          if (!silent) showDriveNotice(msg);
        } else if (!silent) {
          const msg = `Google Drive is up to date (${driveFiles.length} file${driveFiles.length === 1 ? '' : 's'} checked).`;
          setDriveStatusText(msg);
        }
        return totalChanges;
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveUnauthorized();
          setDriveStatusText('Google Drive session expired. Reconnect Drive to check for books.');
        } else if (!silent) {
          setDriveStatusText(
            err instanceof Error ? err.message : 'Could not scan Google Drive right now.'
          );
        }
        return 0;
      } finally {
        setDriveBusy(false);
      }
    },
    [cloudUserId, driveAccessToken, handleDriveUnauthorized, queueAndPushUpsert, showDriveNotice, user]
  );

  const handleConnectDriveAndSync = useCallback(async (): Promise<string | null> => {
    const token = await connectGoogleDrive();
    if (token) {
      showDriveNotice('Google Drive connected successfully! Checking for books…');
      void scanDriveForBooks(token, false);
    }
    return token;
  }, [connectGoogleDrive, scanDriveForBooks, showDriveNotice]);

  const handleSyncEverything = useCallback(async () => {
    if (!cloudUserId && !driveAccessToken) {
      setModal({ kind: 'storage' });
      return;
    }
    setSyncingAll(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (cloudUserId && canAttemptCloudSync()) {
        tasks.push(syncWorkspaceWithCloud(cloudUserId, true));
      }
      if (driveAccessToken && canAttemptCloudSync()) {
        tasks.push(scanDriveForBooks(driveAccessToken, false));
      }
      await Promise.all(tasks);
      if (cloudUserId && !driveAccessToken && drivePreviouslyLinked) {
        showDriveNotice('Cloud notes synced. Tap Reconnect Drive to check for new PDF files.');
      } else if (cloudUserId || driveAccessToken) {
        showDriveNotice('Library synced.');
      }
    } finally {
      setSyncingAll(false);
    }
  }, [cloudUserId, driveAccessToken, drivePreviouslyLinked, scanDriveForBooks, showDriveNotice, syncWorkspaceWithCloud]);

  const downloadBookPdfFromDrive = useCallback(
    async (book: BookMetaRecord, tokenOverride?: string): Promise<boolean> => {
      let token = tokenOverride || driveAccessToken;
      if (!token) {
        token = await connectGoogleDrive();
      }
      if (!token) {
        setDriveStatusText('Connect Google Drive to download missing PDFs.');
        return false;
      }
      setDriveJobs((prev) => ({
        ...prev,
        [book.id]: { phase: 'downloading', progress: 0, label: book.title },
      }));
      try {
        let fileId = book.driveFileId;
        if (!fileId) {
          const folders = await ensureLibraryFolders(token);
          const found = await findDriveBookByAppProperty(token, book.id, folders.booksId);
          fileId = found?.id;
        }
        if (!fileId) {
          setDriveStatusText(`No Google Drive backup found for "${book.title}".`);
          return false;
        }
        const blob = await downloadPdfFromDrive({
          token,
          fileId,
          expectedSize: book.fileSize || 0,
          onProgress: (fraction) => {
            setDriveJobs((prev) => ({
              ...prev,
              [book.id]: {
                phase: 'downloading',
                progress: Math.round(fraction * 100),
                label: book.title,
              },
            }));
          },
        });
        await putLocalPdfBlob(book.id, blob);
        setLocalPdfIds((prev) => new Set(prev).add(book.id));
        setLocalBlobSizes((prev) => {
          const next = new Map(prev);
          next.set(book.id, blob.size || 0);
          return next;
        });
        if (!book.driveFileId) {
          handlePatchBook(book.id, {
            driveFileId: fileId,
            driveSyncedAt: book.driveSyncedAt || Date.now(),
          });
        }
        setDriveStatusText(`Downloaded "${book.title}" for instant offline reading.`);
        return true;
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveUnauthorized();
          setDriveStatusText('Google Drive session expired. Reconnect Drive and try again.');
        } else {
          setDriveStatusText(
            err instanceof Error ? err.message : `Could not download "${book.title}" from Drive.`
          );
        }
        return false;
      } finally {
        setDriveJobs((prev) => {
          const next = { ...prev };
          delete next[book.id];
          return next;
        });
      }
    },
    [connectGoogleDrive, driveAccessToken, handleDriveUnauthorized, handlePatchBook]
  );

  const handleBookUploaded = async (book: BookMetaRecord, file: File) => {
    const withOwner = user ? { ...book, ownerId: user.uid } : book;
    await putLocalBook(withOwner);
    setBooks((prev) => [withOwner, ...prev]);
    setLocalPdfIds((prev) => new Set(prev).add(withOwner.id));
    setLocalBlobSizes((prev) => {
      const next = new Map(prev);
      next.set(withOwner.id, file.size || 0);
      return next;
    });
    queueAndPushUpsert(cloudUserId, 'book', withOwner.id, withOwner.updatedAt, () =>
      pushBookMeta(cloudUserId!, withOwner)
    );
    if (driveAccessToken && canAttemptCloudSync()) {
      void uploadBookPdfToDrive(withOwner, file, driveAccessToken);
    } else {
      showDriveNotice(
        'Book saved on this device. Connect Google Drive to back up and see this PDF on other devices.',
        6500
      );
    }
  };

  const handleUploadAllBooksToDrive = useCallback(async () => {
    let token = driveAccessToken;
    if (!token) token = await connectGoogleDrive();
    if (!token) return;
    const pending = books.filter((b) => localPdfIds.has(b.id) && !b.driveFileId);
    if (pending.length === 0) {
      setDriveStatusText('All local PDFs are already backed up to Google Drive.');
      return;
    }
    setDriveBusy(true);
    let doneCount = 0;
    try {
      for (const b of pending) {
        setDriveStatusText(`Backing up ${doneCount + 1}/${pending.length}: ${b.title}…`);
        const ok = await uploadBookPdfToDrive(b, undefined, token);
        if (ok) doneCount += 1;
      }
      setDriveStatusText(`Backed up ${doneCount} of ${pending.length} PDFs to The Library/Books.`);
    } finally {
      setDriveBusy(false);
    }
  }, [books, connectGoogleDrive, driveAccessToken, localPdfIds, uploadBookPdfToDrive]);

  const handleDownloadMissingBooksFromDrive = useCallback(async () => {
    let token = driveAccessToken;
    if (!token) token = await connectGoogleDrive();
    if (!token) return;
    const missing = books.filter((b) => !localPdfIds.has(b.id) && Boolean(b.driveFileId));
    if (missing.length === 0) {
      setDriveStatusText('No missing PDFs with Drive backups to download.');
      return;
    }
    setDriveBusy(true);
    let doneCount = 0;
    try {
      for (const b of missing) {
        setDriveStatusText(`Restoring ${doneCount + 1}/${missing.length}: ${b.title}…`);
        const ok = await downloadBookPdfFromDrive(b, token);
        if (ok) doneCount += 1;
      }
      setDriveStatusText(`Restored ${doneCount} of ${missing.length} PDFs to this device.`);
    } finally {
      setDriveBusy(false);
    }
  }, [books, connectGoogleDrive, downloadBookPdfFromDrive, driveAccessToken, localPdfIds]);

  const offloadSingleBookInternal = useCallback(
    async (
      book: BookMetaRecord,
      token: string,
      updateStatus: boolean
    ): Promise<{ ok: boolean; freedBytes: number; reason?: 'missing' | 'offline' | 'unbacked' | 'auth' }> => {
      if (!localPdfIds.has(book.id)) {
        return { ok: false, freedBytes: 0, reason: 'missing' };
      }
      if (!book.driveFileId) {
        if (updateStatus) {
          setDriveStatusText(
            `Back up "${book.title}" to Google Drive first before freeing device space.`
          );
        }
        return { ok: false, freedBytes: 0, reason: 'unbacked' };
      }
      try {
        const verified = await verifyDriveFileExists(token, book.driveFileId);
        if (
          !canSafelyOffloadBook({
            hasLocalBlob: localPdfIds.has(book.id),
            driveFileId: book.driveFileId,
            driveVerified: verified.exists,
          })
        ) {
          if (updateStatus) {
            setDriveStatusText(
              `Backup copy of "${book.title}" was not found on Google Drive. Nothing was deleted — back it up again before freeing space.`
            );
          }
          return { ok: false, freedBytes: 0, reason: 'missing' };
        }
        const freedBytes = getBookStoredBytes(book, localBlobSizes);
        await deleteLocalPdfBlob(book.id);
        setLocalPdfIds((prev) => {
          const next = new Set(prev);
          next.delete(book.id);
          return next;
        });
        setLocalBlobSizes((prev) => {
          const next = new Map(prev);
          next.delete(book.id);
          return next;
        });
        setConfirmOffloadBookId((curr) => (curr === book.id ? null : curr));
        if (updateStatus) {
          setDriveStatusText(
            `Freed ${formatBytes(freedBytes)} on this device. "${book.title}" and all notes remain safely in your cloud archive.`
          );
        }
        return { ok: true, freedBytes };
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveUnauthorized();
          if (updateStatus) {
            setDriveStatusText('Google Drive session expired. Reconnect Drive to verify backup before freeing space.');
          }
          return { ok: false, freedBytes: 0, reason: 'auth' };
        }
        if (updateStatus) {
          setDriveStatusText(
            err instanceof Error
              ? err.message
              : `Could not verify Drive backup for "${book.title}". Local PDF was kept safe.`
          );
        }
        return { ok: false, freedBytes: 0, reason: 'offline' };
      }
    },
    [handleDriveUnauthorized, localBlobSizes, localPdfIds]
  );

  const handleOffloadBookFromDevice = useCallback(
    async (book: BookMetaRecord, tokenOverride?: string): Promise<boolean> => {
      if (!canAttemptCloudSync()) {
        setDriveStatusText(
          'Connect to the internet first so we can verify your Google Drive backup before freeing device space.'
        );
        return false;
      }
      let token = tokenOverride || driveAccessToken;
      if (!token) token = await connectGoogleDrive();
      if (!token) {
        setDriveStatusText('Connect Google Drive to verify your backup before freeing device space.');
        return false;
      }
      setDriveBusy(true);
      try {
        const res = await offloadSingleBookInternal(book, token, true);
        return res.ok;
      } finally {
        setDriveBusy(false);
      }
    },
    [connectGoogleDrive, driveAccessToken, offloadSingleBookInternal]
  );

  const handleOffloadAllBackedUpBooks = useCallback(async () => {
    if (!canAttemptCloudSync()) {
      setDriveStatusText(
        'Connect to the internet first so we can verify your Google Drive backups before freeing device space.'
      );
      return;
    }
    let token = driveAccessToken;
    if (!token) token = await connectGoogleDrive();
    if (!token) return;

    const candidates = books.filter((b) => localPdfIds.has(b.id) && Boolean(b.driveFileId));
    if (candidates.length === 0) {
      setDriveStatusText('No backed-up local PDFs are ready to free from this device.');
      return;
    }
    setDriveBusy(true);
    let freedTotal = 0;
    let offloadedCount = 0;
    let skippedCount = 0;
    try {
      for (const b of candidates) {
        setDriveStatusText(`Verifying & freeing ${offloadedCount + skippedCount + 1}/${candidates.length}: ${b.title}…`);
        const res = await offloadSingleBookInternal(b, token, false);
        if (res.ok) {
          offloadedCount += 1;
          freedTotal += res.freedBytes;
        } else if (res.reason === 'auth') {
          break;
        } else {
          skippedCount += 1;
        }
      }
      const skipNote = skippedCount > 0 ? ` (${skippedCount} kept safe because backup could not be verified)` : '';
      setDriveStatusText(
        offloadedCount > 0
          ? `Freed ${formatBytes(freedTotal)} across ${offloadedCount} backed-up PDF${offloadedCount === 1 ? '' : 's'}${skipNote}.`
          : `No local PDFs were removed${skipNote}.`
      );
    } finally {
      setDriveBusy(false);
    }
  }, [books, connectGoogleDrive, driveAccessToken, localPdfIds, offloadSingleBookInternal]);

  const showUndoToast = (entry: TrashEntry) => {
    setUndoToast(entry);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setUndoToast((curr) => (curr?.id === entry.id ? null : curr));
    }, 9000);
  };

  const handleRestoreTrash = useCallback(
    async (entry: TrashEntry) => {
      await restoreTrashEntry(entry);
      await loadLocalWorkspace(user?.uid || null);
      setUndoToast((curr) => (curr?.id === entry.id ? null : curr));
      if (cloudUserId) {
        const restoreTs = Date.now();
        await enqueueSyncOpsBatch([
          ...entry.subjects.map((s) => ({
            ownerId: cloudUserId,
            entity: 'subject' as const,
            entityId: s.id,
            op: 'upsert' as const,
            updatedAt: restoreTs,
          })),
          ...entry.units.map((u) => ({
            ownerId: cloudUserId,
            entity: 'unit' as const,
            entityId: u.id,
            op: 'upsert' as const,
            updatedAt: restoreTs,
          })),
          ...entry.lessons.map((l) => ({
            ownerId: cloudUserId,
            entity: 'lesson' as const,
            entityId: l.id,
            op: 'upsert' as const,
            updatedAt: restoreTs,
          })),
          ...entry.books.map((b) => ({
            ownerId: cloudUserId,
            entity: 'book' as const,
            entityId: b.id,
            op: 'upsert' as const,
            updatedAt: restoreTs,
          })),
          ...entry.pages.map((p) => ({
            ownerId: cloudUserId,
            entity: 'page' as const,
            entityId: p.id,
            op: 'upsert' as const,
            bookId: p.bookId,
            pageNumber: p.pageNumber,
            updatedAt: restoreTs,
          })),
          ...(entry.sheets || []).map((sh) => ({
            ownerId: cloudUserId,
            entity: 'sheet' as const,
            entityId: sh.id,
            op: 'upsert' as const,
            bookId: sh.bookId,
            pageNumber: sh.pageNumber,
            updatedAt: restoreTs,
          })),
        ]);
        await refreshPendingSyncCount(cloudUserId);
        if (canAttemptCloudSync()) {
          void flushSyncOutbox(cloudUserId)
            .then((res) => {
              setPendingSyncCount(res.remaining);
              if (res.error) setSyncState('error');
            })
            .catch(() => setSyncState('error'));
        }
      }
    },
    [cloudUserId, loadLocalWorkspace, refreshPendingSyncCount, user?.uid]
  );

  const handleDeleteBook = async (bookId: string) => {
    const book = books.find((b) => b.id === bookId);
    if (!book) return;
    const [savedPages, savedSheets] = await Promise.all([
      getLocalPagesForBook(bookId),
      getLocalSolvingSheetsForBook(bookId).catch(() => []),
    ]);
    const trashEntry = createTrashRecord({
      kind: 'book',
      title: book.title,
      ownerId: user?.uid,
      subjects: [],
      units: [],
      lessons: [],
      books: [book],
      pages: savedPages,
      sheets: savedSheets,
    });
    await addTrashEntry(trashEntry);
    await deleteLocalBookMetadataOnly(bookId);
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    setConfirmDeleteBookId(null);
    showUndoToast(trashEntry);
    queueAndPushDelete(cloudUserId, 'book', bookId, trashEntry.deletedAt, async () => {
      await removeBookSubcollectionsInCloud(cloudUserId!, bookId).catch(() => undefined);
      await removeBookMeta(cloudUserId!, bookId);
    });
  };

  const handleDeleteSubject = async (subjectId: string) => {
    const subj = subjects.find((s) => s.id === subjectId);
    if (!subj) return;
    const childUnits = units.filter((u) => u.subjectId === subjectId);
    const childLessons = lessons.filter((l) => l.subjectId === subjectId);
    const childBooks = books.filter((b) => b.subjectId === subjectId);
    const [childPages, childSheets] = await Promise.all([
      Promise.all(childBooks.map((b) => getLocalPagesForBook(b.id))).then((lists) => lists.flat()),
      Promise.all(
        childBooks.map((b) => getLocalSolvingSheetsForBook(b.id).catch(() => []))
      ).then((lists) => lists.flat()),
    ]);

    const trashEntry = createTrashRecord({
      kind: 'subject',
      title: subj.title,
      ownerId: user?.uid,
      subjects: [subj],
      units: childUnits,
      lessons: childLessons,
      books: childBooks,
      pages: childPages,
      sheets: childSheets,
    });
    await addTrashEntry(trashEntry);

    await Promise.all([
      deleteLocalSubject(subjectId),
      ...childUnits.map((u) => deleteLocalUnit(u.id)),
      ...childLessons.map((l) => deleteLocalLesson(l.id)),
      ...childBooks.map((b) => deleteLocalBookMetadataOnly(b.id)),
    ]);

    setSubjects((prev) => prev.filter((s) => s.id !== subjectId));
    setUnits((prev) => prev.filter((u) => u.subjectId !== subjectId));
    setLessons((prev) => prev.filter((l) => l.subjectId !== subjectId));
    setBooks((prev) => prev.filter((b) => b.subjectId !== subjectId));
    setConfirmDeleteSubjectId(null);
    if (selection.type !== 'all') setSelection({ type: 'all' });
    showUndoToast(trashEntry);

    if (cloudUserId) {
      const deletedAt = trashEntry.deletedAt;
      await enqueueSyncOpsBatch([
        { ownerId: cloudUserId, entity: 'subject', entityId: subjectId, op: 'delete', updatedAt: deletedAt },
        ...childUnits.map((u) => ({
          ownerId: cloudUserId,
          entity: 'unit' as const,
          entityId: u.id,
          op: 'delete' as const,
          updatedAt: deletedAt,
        })),
        ...childLessons.map((l) => ({
          ownerId: cloudUserId,
          entity: 'lesson' as const,
          entityId: l.id,
          op: 'delete' as const,
          updatedAt: deletedAt,
        })),
        ...childBooks.map((b) => ({
          ownerId: cloudUserId,
          entity: 'book' as const,
          entityId: b.id,
          op: 'delete' as const,
          updatedAt: deletedAt,
        })),
      ]);
      await refreshPendingSyncCount(cloudUserId);
      if (canAttemptCloudSync()) {
        void Promise.all(
          childBooks.map((b) => removeBookSubcollectionsInCloud(cloudUserId, b.id).catch(() => undefined))
        )
          .then(() => flushSyncOutbox(cloudUserId))
          .then((res) => {
            setPendingSyncCount(res.remaining);
            if (res.error) setSyncState('error');
          })
          .catch(() => setSyncState('error'));
      }
    }
  };

  const flushDirtyLessons = useCallback(() => {
    const entries = Array.from(dirtyLessonsRef.current.entries());
    if (entries.length === 0) return;
    for (const [id, lesson] of entries) {
      const timer = lessonSaveTimersRef.current.get(id);
      if (timer) {
        clearTimeout(timer);
        lessonSaveTimersRef.current.delete(id);
      }
      dirtyLessonsRef.current.delete(id);
      void putLocalLesson(lesson);
      queueAndPushUpsert(cloudUserId, 'lesson', lesson.id, lesson.updatedAt, () =>
        pushLesson(cloudUserId!, lesson)
      );
    }
  }, [cloudUserId, queueAndPushUpsert]);

  useEffect(() => {
    const onPageHide = () => flushDirtyLessons();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushDirtyLessons();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      flushDirtyLessons();
    };
  }, [flushDirtyLessons]);

  const handleUpdateLessonSummary = (lesson: LessonRecord, summary: string) => {
    const updated = { ...lesson, summary, updatedAt: Date.now() };
    setLessons((prev) => prev.map((l) => (l.id === lesson.id ? updated : l)));
    dirtyLessonsRef.current.set(updated.id, updated);
    const prevTimer = lessonSaveTimersRef.current.get(updated.id);
    if (prevTimer) clearTimeout(prevTimer);
    const nextTimer = setTimeout(() => {
      lessonSaveTimersRef.current.delete(updated.id);
      dirtyLessonsRef.current.delete(updated.id);
      void putLocalLesson(updated);
      queueAndPushUpsert(cloudUserId, 'lesson', updated.id, updated.updatedAt, () =>
        pushLesson(cloudUserId!, updated)
      );
    }, 500);
    lessonSaveTimersRef.current.set(updated.id, nextTimer);
  };

  const openUploadForSelection = () => {
    if (selection.type === 'subject') {
      setModal({ kind: 'upload', defaultScope: 'subject', subjectId: selection.id });
    } else if (selection.type === 'unit') {
      const u = unitMap.get(selection.id);
      setModal({
        kind: 'upload',
        defaultScope: 'unit',
        subjectId: u?.subjectId,
        unitId: selection.id,
      });
    } else if (selection.type === 'lesson') {
      const l = lessonMap.get(selection.id);
      setModal({
        kind: 'upload',
        defaultScope: 'lesson',
        subjectId: l?.subjectId,
        unitId: l?.unitId,
        lessonId: selection.id,
      });
    } else {
      setModal({ kind: 'upload', defaultScope: 'subject', subjectId: subjects[0]?.id });
    }
  };

  const openNewNotebookForSelection = () => {
    if (selection.type === 'subject') {
      setModal({ kind: 'newNotebook', defaultScope: 'subject', subjectId: selection.id });
    } else if (selection.type === 'unit') {
      const u = unitMap.get(selection.id);
      setModal({
        kind: 'newNotebook',
        defaultScope: 'unit',
        subjectId: u?.subjectId,
        unitId: selection.id,
      });
    } else if (selection.type === 'lesson') {
      const l = lessonMap.get(selection.id);
      setModal({
        kind: 'newNotebook',
        defaultScope: 'lesson',
        subjectId: l?.subjectId,
        unitId: l?.unitId,
        lessonId: selection.id,
      });
    } else {
      setModal({ kind: 'newNotebook', defaultScope: 'subject', subjectId: subjects[0]?.id });
    }
  };

  const handleCreateNotebook = async (payload: {
    title: string;
    scope: BookScope;
    subjectId: string;
    unitId?: string;
    lessonId?: string;
    template: NotebookStarterTemplate;
    notebookMeta: NotebookMeta;
    newSubjectTitle?: string;
  }) => {
    let targetSubjectId = payload.subjectId;
    if (!targetSubjectId && payload.newSubjectTitle) {
      const createdSubj: SubjectRecord = {
        id: generateId('subj'),
        title: payload.newSubjectTitle,
        color: '#1F3F36',
        description: '',
        order: subjects.length,
        ownerId: user?.uid,
        updatedAt: Date.now(),
      };
      await putLocalSubject(createdSubj);
      setSubjects((prev) => [...prev, createdSubj]);
      setExpandedSubjects((prev) => new Set(prev).add(createdSubj.id));
      queueAndPushUpsert(cloudUserId, 'subject', createdSubj.id, createdSubj.updatedAt, () =>
        pushSubject(cloudUserId!, createdSubj)
      );
      targetSubjectId = createdSubj.id;
    }

    const initialSheetCount = payload.template === 'mixed' ? 3 : 1;
    const notebook = createNotebookRecord({
      title: payload.title,
      scope: payload.scope,
      subjectId: targetSubjectId,
      unitId: payload.unitId,
      lessonId: payload.lessonId,
      initialSheetCount,
      notebookMeta: payload.notebookMeta,
      ownerId: user?.uid,
    });
    const starterSheets = createNotebookStarterSheets({
      bookId: notebook.id,
      template: payload.template,
      paperColor: payload.notebookMeta.defaultPaperColor,
      lineSpacing: payload.notebookMeta.defaultLineSpacing,
      orientation: payload.notebookMeta.defaultOrientation,
      showMarginLine: payload.notebookMeta.defaultShowMarginLine,
      ownerId: user?.uid,
    });

    await putLocalBook(notebook);
    await putLocalSolvingSheetsBatch(starterSheets);
    setBooks((prev) => [notebook, ...prev]);

    if (cloudUserId) {
      await enqueueSyncOpsBatch([
        {
          ownerId: cloudUserId,
          entity: 'book',
          entityId: notebook.id,
          op: 'upsert',
          updatedAt: notebook.updatedAt,
        },
        ...starterSheets.map((sh) => ({
          ownerId: cloudUserId,
          entity: 'sheet' as const,
          entityId: sh.id,
          op: 'upsert' as const,
          bookId: notebook.id,
          pageNumber: 1,
          updatedAt: sh.updatedAt,
        })),
      ]);
      await refreshPendingSyncCount(cloudUserId);
      if (canAttemptCloudSync()) {
        void (async () => {
          try {
            await pushBookMeta(cloudUserId, { ...notebook, ownerId: cloudUserId });
            await removeSyncOutboxKeyIfUnchanged(
              makeOutboxKey(cloudUserId, 'book', notebook.id),
              notebook.updatedAt
            );
            for (const sh of starterSheets) {
              await pushSolvingSheet(cloudUserId, { ...sh, ownerId: cloudUserId });
              await removeSyncOutboxKeyIfUnchanged(
                makeOutboxKey(cloudUserId, 'sheet', sh.id),
                sh.updatedAt
              );
            }
            await refreshPendingSyncCount(cloudUserId);
          } catch {
            setSyncState('error');
          }
        })();
      }
    }

    setModal(null);
    setActiveBookId(notebook.id);
  };

  // Tactile archival folio book & blank notebook card
  const renderBookCard = (book: BookMetaRecord, index: number, mutedRef = false) => {
    const subj = subjectMap.get(book.subjectId);
    const isNotebook = isNotebookRecord(book);
    const hasFile = localPdfIds.has(book.id);
    const isConfirming = confirmDeleteBookId === book.id;
    const isForestPlate = index % 2 === 0;
    const volNum = ROMAN[index % ROMAN.length] || String(index + 1);
    const clothBg = subj?.color || '#1B3A32';

    if (isNotebook) {
      const nbMeta = book.notebookMeta;
      const nbSync = computeNotebookSyncState({
        bookId: book.id,
        isSignedIn: Boolean(cloudUserId),
        isOnline,
        isSyncing: syncState === 'syncing' || syncingAll,
        outboxEntries,
        failedMessagesByKey: failedOutboxByKey,
      });
      const swatchStyle = getEnhancedPaperBackgroundStyle({
        paperStyle: nbMeta?.defaultPaperStyle || 'lined',
        paperColor: nbMeta?.defaultPaperColor || 'cream',
        lineSpacing: 'compact',
        showMarginLine: nbMeta?.defaultShowMarginLine,
        zoom: 0.65,
      });
      const sheetLabel = `${Math.max(1, book.pageCount)} ${book.pageCount === 1 ? 'sheet' : 'sheets'}`;

      return (
        <article
          key={book.id}
          data-testid={`notebook-card-${book.id}`}
          className={`group flex flex-col justify-between overflow-hidden rounded-2xl border transition-all duration-300 ease-out hover:-translate-y-0.5 ${
            mutedRef
              ? 'border-dashed border-[#D3CBBB] bg-[#FCFBF8]/75 shadow-[0_2px_16px_rgba(38,35,32,0.03)] hover:border-[#9A7B4F] dark:border-[#3A352E] dark:bg-[#1B1916]/60'
              : 'border-[#E5DFD4] bg-[#FCFBF8] shadow-[0_4px_20px_rgba(38,35,32,0.04)] hover:border-[#C7BEB0] hover:shadow-[0_12px_32px_rgba(38,35,32,0.08)] dark:border-[#2C2822] dark:bg-[#1B1916] dark:shadow-[0_4px_24px_rgba(0,0,0,0.28)] dark:hover:border-[#494136]'
          }`}
        >
          {/* Archival Notebook Cover with Paper Swatch Spine */}
          <div className="relative h-28 w-full overflow-hidden" style={swatchStyle}>
            <div
              className="absolute inset-y-0 left-0 w-3"
              style={{ backgroundColor: clothBg }}
              aria-hidden="true"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/[0.02] via-transparent to-black/[0.08]" />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 pl-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.16em] uppercase text-[#4A443C]">
                  <NotebookPen className="h-3 w-3" />
                  Notebook · {getNotebookDefaultStyleLabel(nbMeta?.defaultPaperStyle)}
                </span>
                <span className="font-mono text-[10px] text-[#4A443C] tabular-nums">
                  {sheetLabel}
                </span>
              </div>
              <div className="flex items-end justify-between border-t border-black/10 pt-2">
                <span className="truncate font-serif text-xs italic tracking-wide text-[#4A443C]">
                  {getScopeLabel(book.scope)}
                </span>
                {!isConfirming ? (
                  <div className="pointer-events-auto flex items-center gap-0.5">
                    <button
                      type="button"
                      data-testid={`edit-book-btn-${book.id}`}
                      aria-label={`Rename or move ${book.title}`}
                      title="Rename or move notebook"
                      onClick={() => setModal({ kind: 'editBook', book })}
                      className="rounded-lg p-1.5 text-[#5D554B] opacity-80 transition-all hover:bg-black/10 hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${book.title}`}
                      title="Remove notebook"
                      onClick={() => setConfirmDeleteBookId(book.id)}
                      className="rounded-lg p-1.5 text-[#5D554B] opacity-80 transition-all hover:bg-black/10 hover:text-[#6E2B2A] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDeleteBook(book.id)}
                      className="rounded-lg bg-[#6E2B2A] px-2.5 py-1 text-[10px] font-medium text-[#FAF8F4] hover:bg-[#57201F]"
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBookId(null)}
                      className="rounded-lg bg-black/15 px-2 py-1 text-[10px] text-[#262320] hover:bg-black/25"
                    >
                      Keep
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between p-5">
            <div>
              <h3 className="line-clamp-2 font-serif text-[20px] font-medium leading-snug text-[#262320] dark:text-[#F2EFE7]">
                {book.title}
              </h3>
              <p className="mt-1.5 truncate text-xs text-[#736C62] dark:text-[#A39B8F]">
                {getBookBreadcrumb(book)}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#ECE7DD] pt-3.5 dark:border-[#28241F]">
              <SyncStatusIndicator
                testId={`notebook-sync-badge-${book.id}`}
                status={nbSync.status}
                label={nbSync.label}
                detail={nbSync.detail}
                onRetry={
                  nbSync.status === 'error' && cloudUserId
                    ? () => void syncWorkspaceWithCloud(cloudUserId, false)
                    : undefined
                }
              />
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void exportNotebookToPdf(book)
                      .then((res) => {
                        triggerBrowserPdfDownload(res.blob, res.filename);
                        showDriveNotice(`Exported "${book.title}" as PDF.`, 3500);
                      })
                      .catch((err) =>
                        showDriveNotice(err instanceof Error ? err.message : 'PDF export failed.', 4500)
                      );
                  }}
                  aria-label={`Download ${book.title} as PDF`}
                  title="Export notebook as PDF"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] text-[#4A443C] transition-colors hover:border-[#1F3F36] hover:text-[#1F3F36] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E] dark:hover:text-[#D9BD86]"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-testid={`open-notebook-btn-${book.id}`}
                  onClick={() => setActiveBookId(book.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#F5F2EB] px-3.5 py-1.5 text-xs font-medium text-[#1F3F36] transition-all hover:border-[#1F3F36] hover:bg-[#1F3F36] hover:text-[#FAF8F4] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#D9BD86] dark:hover:border-[#C9A96E] dark:hover:bg-[#C9A96E] dark:hover:text-[#131210] whitespace-nowrap shrink-0"
                >
                  <NotebookPen className="h-3.5 w-3.5" />
                  Open
                </button>
              </div>
            </div>
          </div>
        </article>
      );
    }

    return (
      <article
        key={book.id}
        className={`group flex flex-col justify-between overflow-hidden rounded-2xl border transition-all duration-300 ease-out hover:-translate-y-0.5 ${
          mutedRef
            ? 'border-dashed border-[#D3CBBB] bg-[#FCFBF8]/75 shadow-[0_2px_16px_rgba(38,35,32,0.03)] hover:border-[#9A7B4F] dark:border-[#3A352E] dark:bg-[#1B1916]/60'
            : 'border-[#E5DFD4] bg-[#FCFBF8] shadow-[0_4px_20px_rgba(38,35,32,0.04)] hover:border-[#C7BEB0] hover:shadow-[0_12px_32px_rgba(38,35,32,0.08)] dark:border-[#2C2822] dark:bg-[#1B1916] dark:shadow-[0_4px_24px_rgba(0,0,0,0.28)] dark:hover:border-[#494136]'
        }`}
      >
        {/* Woven Linen Bookcloth Cover Plate */}
        <div
          className="relative h-28 w-full overflow-hidden"
          style={{ backgroundColor: clothBg }}
        >
          <img
            src={isForestPlate ? '/images/linen_forest.jpg' : '/images/linen_parchment.jpg'}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] ${
              isForestPlate ? 'opacity-35 mix-blend-multiply' : 'opacity-28 mix-blend-soft-light'
            }`}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/25" />
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#FAF8F4]/85">
                Vol. {volNum}
              </span>
              <span className="font-mono text-[10px] text-[#FAF8F4]/80 tabular-nums">
                {book.pageCount.toLocaleString('en-US')} {book.pageCount === 1 ? 'page' : 'pages'}
              </span>
            </div>
            <div className="flex items-end justify-between border-t border-[#FAF8F4]/25 pt-2">
              <span className="truncate font-serif text-xs italic tracking-wide text-[#FAF8F4]/95">
                {getScopeLabel(book.scope)}
              </span>
              {!isConfirming ? (
                <div className="pointer-events-auto flex items-center gap-0.5">
                  <button
                    type="button"
                    data-testid={`edit-book-btn-${book.id}`}
                    aria-label={`Rename or move ${book.title}`}
                    title="Rename or move book"
                    onClick={() => setModal({ kind: 'editBook', book })}
                    className="rounded-lg p-1.5 text-[#FAF8F4]/75 opacity-80 transition-all hover:bg-white/15 hover:text-[#FAF8F4] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${book.title}`}
                    title="Remove book"
                    onClick={() => setConfirmDeleteBookId(book.id)}
                    className="rounded-lg p-1.5 text-[#FAF8F4]/75 opacity-80 transition-all hover:bg-white/15 hover:text-[#FAF8F4] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="pointer-events-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDeleteBook(book.id)}
                    className="rounded-lg bg-[#6E2B2A] px-2.5 py-1 text-[10px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#57201F]"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteBookId(null)}
                    className="rounded-lg bg-[#FAF8F4]/20 px-2 py-1 text-[10px] text-[#FAF8F4] backdrop-blur-xs transition-colors hover:bg-[#FAF8F4]/30"
                  >
                    Keep
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Typographic Folio Body */}
        <div className="flex flex-1 flex-col justify-between p-5">
          <div>
            <h3 className="line-clamp-2 font-serif text-[20px] font-medium leading-snug text-[#262320] dark:text-[#F2EFE7]">
              {book.title}
            </h3>
            <p className="mt-1.5 truncate text-xs text-[#736C62] dark:text-[#A39B8F]">
              {getBookBreadcrumb(book)}
            </p>
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#ECE7DD] pt-3.5 dark:border-[#28241F]">
            {(() => {
              const job = driveJobs[book.id];
              const badge = getBookDriveBadgeState({
                hasLocalFile: hasFile,
                hasDriveFile: Boolean(book.driveFileId),
                jobPhase: job?.phase,
                jobProgress: job?.progress,
              });
              return (
                <>
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                    <span>
                      p. {book.lastPage} · {formatBytes(book.fileSize)}
                    </span>
                    {badge.kind === 'uploading' || badge.kind === 'downloading' ? (
                      <span
                        title={badge.title}
                        className="text-[#1F3F36] dark:text-[#C9A96E]"
                      >
                        · {badge.label}
                      </span>
                    ) : badge.kind === 'backed-up' ? (
                      <span
                        title={badge.title}
                        className="inline-flex items-center text-[#1F3F36] dark:text-[#C9A96E]"
                      >
                        <Cloud className="h-3 w-3" />
                      </span>
                    ) : badge.kind === 'cloud-only' ? (
                      <span
                        title={badge.title}
                        className="inline-flex items-center gap-1 text-[#1F3F36] dark:text-[#C9A96E]"
                      >
                        <Cloud className="h-3 w-3 shrink-0" />
                        <span>{badge.label}</span>
                      </span>
                    ) : badge.kind === 'local-only' ? (
                      <span
                        data-testid={`local-only-badge-${book.id}`}
                        title={badge.title}
                        className="inline-flex items-center gap-1 text-[#8E7043] dark:text-[#DFC487]"
                      >
                        <span>· {badge.label}</span>
                      </span>
                    ) : (
                      <span title={badge.title}>· {badge.label}</span>
                    )}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!hasFile && book.driveFileId && (
                      <button
                        type="button"
                        disabled={Boolean(job)}
                        onClick={() => void downloadBookPdfFromDrive(book)}
                        aria-label={`Download ${book.title} from Google Drive`}
                        title="Download PDF from Google Drive"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#CBD9D0] bg-[#EFF6F1] text-[#1F3F36] transition-colors hover:bg-[#E1EFE6] disabled:opacity-50 dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {hasFile && book.driveFileId && (
                      confirmOffloadBookId === book.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={driveBusy || Boolean(job)}
                            data-testid={`confirm-offload-book-${book.id}`}
                            onClick={() => void handleOffloadBookFromDevice(book)}
                            className="rounded-lg bg-[#1F3F36] px-2 py-1 text-[10px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
                          >
                            Free
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmOffloadBookId(null)}
                            className="rounded-lg border border-[#DDD6C9] px-1.5 py-1 text-[10px] text-[#736C62] hover:text-[#262320] dark:border-[#342F28] dark:text-[#A39B8F]"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={driveBusy || Boolean(job)}
                          data-testid={`offload-book-${book.id}`}
                          onClick={() => setConfirmOffloadBookId(book.id)}
                          aria-label={`Free device space for ${book.title}`}
                          title="Free device space (keeps Drive copy & all notes)"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] text-[#4A443C] transition-colors hover:border-[#8E7043] hover:text-[#8E7043] disabled:opacity-50 dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E] dark:hover:text-[#C9A96E]"
                        >
                          <HardDrive className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                    {hasFile && !book.driveFileId && driveConnected && (
                      <button
                        type="button"
                        disabled={Boolean(job)}
                        onClick={() => void uploadBookPdfToDrive(book)}
                        aria-label={`Back up ${book.title} to Google Drive`}
                        title="Back up PDF to Google Drive"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] text-[#4A443C] transition-colors hover:border-[#1F3F36] hover:text-[#1F3F36] disabled:opacity-50 dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E]"
                      >
                        <CloudUpload className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {hasFile && (
                      <button
                        type="button"
                        onClick={() => setModal({ kind: 'exportPdf', book })}
                        data-testid={`export-pdf-book-${book.id}`}
                        aria-label={`Download ${book.title} as annotated PDF`}
                        title="Download annotated PDF copy"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] text-[#4A443C] transition-colors hover:border-[#1F3F36] hover:text-[#1F3F36] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#C4BCB0] dark:hover:border-[#C9A96E] dark:hover:text-[#D9BD86]"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveBookId(book.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#F5F2EB] px-3.5 py-1.5 text-xs font-medium text-[#1F3F36] transition-all hover:border-[#1F3F36] hover:bg-[#1F3F36] hover:text-[#FAF8F4] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#D9BD86] dark:hover:border-[#C9A96E] dark:hover:bg-[#C9A96E] dark:hover:text-[#131210] whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Open
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </article>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#FCFBF8] dark:bg-[#191714]">
      {/* Brand Wordmark */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#ECE7DD] px-5 dark:border-[#28241F]">
        <span className="font-serif text-[22px] font-medium tracking-[-0.015em] text-[#262320] whitespace-nowrap shrink-0 dark:text-[#F2EFE7]">
          The Library
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
          className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] md:hidden dark:text-[#A39B8F] dark:hover:bg-[#24211C]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Archival Tree Navigation */}
      <nav aria-label="Study hierarchy" className="study-scroll flex-1 overflow-y-auto px-3.5 py-4">
        <button
          type="button"
          onClick={() => {
            setSelection({ type: 'all' });
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition-all ${
            selection.type === 'all'
              ? 'bg-[#1F3F36] font-medium text-[#FAF8F4] shadow-[0_4px_14px_rgba(31,63,54,0.18)] dark:bg-[#C9A96E] dark:text-[#131210] dark:shadow-none'
              : 'text-[#433E38] hover:bg-[#F2EFE8] dark:text-[#DED8CC] dark:hover:bg-[#23201B]'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Library className="h-4 w-4 shrink-0" />
            All volumes
          </span>
          <span
            className={`font-mono text-xs tabular-nums ${
              selection.type === 'all'
                ? 'text-[#FAF8F4]/80 dark:text-[#131210]/75'
                : 'text-[#8E867B]'
            }`}
          >
            {books.length}
          </span>
        </button>

        <div className="mt-6 flex items-center justify-between px-3 pb-2">
          <span className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
            Subjects
          </span>
          <button
            type="button"
            onClick={() => setModal({ kind: 'create', target: 'subject' })}
            aria-label="Add new subject"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#1F3F36] transition-colors hover:bg-[#EFECE4] dark:text-[#C9A96E] dark:hover:bg-[#24211C]"
          >
            <Plus className="h-3 w-3" />
            New
          </button>
        </div>

        {subjects.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#E2DCD0] bg-[#F5F2EB]/60 px-3 py-3 text-xs leading-relaxed text-[#7A7369] dark:border-[#2E2A24] dark:bg-[#141310] dark:text-[#9E968A]">
            No subjects yet. Create one to organize your units, lessons, and PDFs.
          </p>
        ) : (
          <ul className="mt-1 space-y-1">
            {subjects.map((subj) => {
              const isExpanded = expandedSubjects.has(subj.id);
              const subjUnits = units.filter((u) => u.subjectId === subj.id);
              const isActive = selection.type === 'subject' && selection.id === subj.id;

              return (
                <li key={subj.id}>
                  <div
                    className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 transition-colors ${
                      isActive
                        ? 'bg-[#EFEBE2] text-[#262320] dark:bg-[#25221D] dark:text-[#F2EFE7]'
                        : 'text-[#433E38] hover:bg-[#F3F0E8] dark:text-[#DED8CC] dark:hover:bg-[#211E1A]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={`Toggle ${subj.title}`}
                      onClick={() => {
                        setExpandedSubjects((prev) => {
                          const next = new Set(prev);
                          if (next.has(subj.id)) next.delete(subj.id);
                          else next.add(subj.id);
                          return next;
                        });
                      }}
                      className="rounded-md p-0.5 text-[#8E867B] hover:text-[#262320] dark:hover:text-[#F2EFE7]"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelection({ type: 'subject', id: subj.id });
                        setMobileMenuOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-sm font-medium"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full shadow-xs"
                        style={{ backgroundColor: subj.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-sans text-[13.5px] font-medium">
                        {subj.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${subj.title}`}
                      title="Edit subject"
                      onClick={() =>
                        setModal({
                          kind: 'edit',
                          target: 'subject',
                          id: subj.id,
                          initialTitle: subj.title,
                          initialColor: subj.color,
                          initialDescription: subj.description,
                        })
                      }
                      className="rounded-md p-1 text-[#8E867B] opacity-70 transition-opacity hover:bg-[#E5DFD4] hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-[#2E2A24] dark:hover:text-[#C9A96E]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Add unit inside ${subj.title}`}
                      title="Add unit"
                      onClick={() =>
                        setModal({
                          kind: 'create',
                          target: 'unit',
                          subjectId: subj.id,
                          parentLabel: subj.title,
                        })
                      }
                      className="rounded-md p-1 text-[#8E867B] opacity-70 transition-opacity hover:bg-[#E5DFD4] hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-[#2E2A24] dark:hover:text-[#C9A96E]"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  {isExpanded && (
                    <ul className="ml-4 mt-1 space-y-0.5 border-l border-[#E5DFD4] pl-2.5 dark:border-[#2C2822]">
                      {subjUnits.length === 0 ? (
                        <li className="px-2 py-1 text-[11px] italic text-[#8E867B]">
                          No units yet
                        </li>
                      ) : (
                        subjUnits.map((unit) => {
                          const unitExpanded = expandedUnits.has(unit.id);
                          const unitLessons = lessons.filter((l) => l.unitId === unit.id);
                          const unitActive = selection.type === 'unit' && selection.id === unit.id;

                          return (
                            <li key={unit.id}>
                              <div
                                className={`group flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors ${
                                  unitActive
                                    ? 'bg-[#EFEBE2] text-[#262320] dark:bg-[#25221D] dark:text-[#F2EFE7]'
                                    : 'text-[#615A52] hover:bg-[#F3F0E8] dark:text-[#AEA69A] dark:hover:bg-[#211E1A]'
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`Toggle ${unit.title}`}
                                  onClick={() => {
                                    setExpandedUnits((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(unit.id)) next.delete(unit.id);
                                      else next.add(unit.id);
                                      return next;
                                    });
                                  }}
                                  className="rounded-md p-0.5 text-[#8E867B] hover:text-[#262320] dark:hover:text-[#F2EFE7]"
                                >
                                  {unitExpanded ? (
                                    <ChevronDown className="h-3 w-3" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelection({ type: 'unit', id: unit.id });
                                    setMobileMenuOpen(false);
                                  }}
                                  className="min-w-0 flex-1 truncate text-left text-xs font-medium"
                                >
                                  {unit.title}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit ${unit.title}`}
                                  title="Rename unit"
                                  onClick={() =>
                                    setModal({
                                      kind: 'edit',
                                      target: 'unit',
                                      id: unit.id,
                                      initialTitle: unit.title,
                                      initialDescription: unit.description,
                                      parentLabel: subj.title,
                                    })
                                  }
                                  className="rounded-md p-0.5 text-[#8E867B] opacity-70 transition-opacity hover:bg-[#E5DFD4] hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-[#2E2A24] dark:hover:text-[#C9A96E]"
                                >
                                  <Pencil className="h-2.5 w-2.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Add lesson inside ${unit.title}`}
                                  title="Add lesson"
                                  onClick={() =>
                                    setModal({
                                      kind: 'create',
                                      target: 'lesson',
                                      subjectId: subj.id,
                                      unitId: unit.id,
                                      parentLabel: unit.title,
                                    })
                                  }
                                  className="rounded-md p-0.5 text-[#8E867B] opacity-70 transition-opacity hover:bg-[#E5DFD4] hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-[#2E2A24] dark:hover:text-[#C9A96E]"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              {unitExpanded && unitLessons.length > 0 && (
                                <ul className="ml-4 mt-0.5 space-y-0.5 border-l border-[#E5DFD4] pl-2 dark:border-[#2C2822]">
                                  {unitLessons.map((les) => {
                                    const lesActive =
                                      selection.type === 'lesson' && selection.id === les.id;
                                    return (
                                      <li key={les.id}>
                                        <div
                                          className={`group flex w-full items-center gap-1 rounded-lg px-2 py-1 text-left text-xs transition-colors ${
                                            lesActive
                                              ? 'bg-[#EFEBE2] font-medium text-[#1F3F36] dark:bg-[#25221D] dark:text-[#C9A96E]'
                                              : 'text-[#736C62] hover:bg-[#F3F0E8] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:bg-[#211E1A]'
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSelection({ type: 'lesson', id: les.id });
                                              setMobileMenuOpen(false);
                                            }}
                                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                          >
                                            <FileText className="h-3 w-3 shrink-0" />
                                            <span className="truncate">{les.title}</span>
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`Edit ${les.title}`}
                                            title="Rename lesson"
                                            onClick={() =>
                                              setModal({
                                                kind: 'edit',
                                                target: 'lesson',
                                                id: les.id,
                                                initialTitle: les.title,
                                                initialDescription: les.summary,
                                                parentLabel: `${subj.title} / ${unit.title}`,
                                              })
                                            }
                                            className="rounded p-0.5 text-[#8E867B] opacity-70 transition-opacity hover:bg-[#E5DFD4] hover:text-[#1F3F36] focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-[#2E2A24] dark:hover:text-[#C9A96E]"
                                          >
                                            <Pencil className="h-2.5 w-2.5" />
                                          </button>
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </li>
                          );
                        })
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Bottom Utility Rail */}
      <div className="shrink-0 space-y-2 border-t border-[#ECE7DD] p-3.5 dark:border-[#28241F]">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={() => setModal({ kind: 'storage' })}
          className="flex w-full items-center justify-between rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] px-3.5 py-2.5 text-xs font-medium text-[#262320] transition-all hover:border-[#C7BEB0] hover:bg-[#EFEBE2] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:hover:border-[#494136] dark:hover:bg-[#1D1B17]"
        >
          <span className="flex items-center gap-2 truncate">
            {user && !emailVerified ? (
              <MailWarning className="h-3.5 w-3.5 shrink-0 text-[#8E7043] dark:text-[#C9A96E]" />
            ) : user ? (
              <Cloud className="h-3.5 w-3.5 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
            ) : (
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-[#8E7043] dark:text-[#C9A96E]" />
            )}
            <span className="truncate">
              {user
                ? !emailVerified
                  ? 'Verify email'
                  : syncState === 'syncing'
                  ? 'Syncing...'
                  : pendingSyncCount > 0
                  ? `${pendingSyncCount} pending sync`
                  : syncState === 'error'
                  ? 'Sync issue'
                  : 'Cloud synced'
                : 'Storage & backup'}
            </span>
          </span>
          <span className="text-[10px] tracking-[0.1em] uppercase text-[#8E867B]">
            {user ? 'Account' : 'Local'}
          </span>
        </button>

        <button
          type="button"
          data-testid="sidebar-drive-status-btn"
          onClick={() => {
            if (driveConnected) {
              setModal({ kind: 'storage' });
            } else {
              void handleConnectDriveAndSync();
            }
          }}
          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-xs transition-all ${
            driveConnected
              ? 'border-[#CBD9D0] bg-[#EFF6F1] text-[#1F3F36] hover:bg-[#E4F0E8] dark:border-[#2C4738] dark:bg-[#16231C] dark:text-[#C5E4D2] dark:hover:bg-[#1C2C23]'
              : drivePreviouslyLinked
              ? 'border-[#DFC99B] bg-[#FCF6EA] text-[#6B5022] hover:bg-[#F7EEDB] dark:border-[#4A3B22] dark:bg-[#221B11] dark:text-[#E5C98E]'
              : 'border-[#E2DCD0] bg-[#FCFBF8] text-[#4A443C] hover:border-[#C7BEB0] hover:bg-[#F2EFE8] dark:border-[#2E2A24] dark:bg-[#141310] dark:text-[#C4BCB0] dark:hover:bg-[#1D1B17]'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                driveConnected
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : drivePreviouslyLinked
                  ? 'bg-[#C9A96E]'
                  : 'bg-[#BFB6A7] dark:bg-[#575046]'
              }`}
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {driveConnected
                  ? 'Drive connected'
                  : drivePreviouslyLinked
                  ? 'Drive linked'
                  : 'Connect Google Drive'}
              </span>
              {(driveConnected && driveAccountEmail) || (!driveConnected && drivePreviouslyLinked && driveLinkedEmail) ? (
                <span className="block truncate text-[10px] opacity-80">
                  {driveConnected ? driveAccountEmail : driveLinkedEmail}
                </span>
              ) : null}
            </span>
          </span>
          <span className="shrink-0 text-[9px] font-medium tracking-[0.1em] uppercase opacity-75">
            {driveConnected ? 'Live' : drivePreviouslyLinked ? 'Unlock' : 'Link'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <AnimatePresence mode="wait" initial={false}>
      {activeBook ? (
        <motion.div
          key={`reader-${activeBook.id}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-30 h-dvh w-full overflow-hidden"
        >
          {isNotebookRecord(activeBook) ? (
            <NotebookStudio
              key={activeBook.id}
              notebook={activeBook}
              breadcrumb={getBookBreadcrumb(activeBook)}
              userId={cloudUserId}
              darkMode={darkMode}
              onToggleDarkMode={toggleDarkMode}
              onBack={() => setActiveBookId(null)}
              onPatchBook={handlePatchBook}
            />
          ) : (
            <BookReader
              key={activeBook.id}
              book={activeBook}
              breadcrumb={getBookBreadcrumb(activeBook)}
              userId={cloudUserId}
              darkMode={darkMode}
              onToggleDarkMode={toggleDarkMode}
              onBack={() => setActiveBookId(null)}
              onUpdateBook={handleUpdateBook}
              onPatchBook={handlePatchBook}
              onLocalPdfRestored={(bookId, sizeBytes) => {
                setLocalPdfIds((prev) => new Set(prev).add(bookId));
                if (sizeBytes > 0) {
                  setLocalBlobSizes((prev) => {
                    const next = new Map(prev);
                    next.set(bookId, sizeBytes);
                    return next;
                  });
                }
              }}
            />
          )}
        </motion.div>
      ) : (
        <motion.div
          key="library-view"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="flex h-dvh overflow-hidden bg-[#F5F2EB] dark:bg-[#131210]"
        >
          {/* Desktop Sidebar */}
          <aside className="hidden w-[276px] shrink-0 border-r border-[#E5DFD4] md:block dark:border-[#28241F]">
            {sidebarContent}
          </aside>

          {/* Mobile Drawer Sidebar */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-40 flex md:hidden">
              <div
                className="fixed inset-0 bg-[#131210]/55 backdrop-blur-xs"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside className="relative z-10 h-full w-72 overflow-hidden rounded-r-2xl border-r border-[#E5DFD4] shadow-2xl dark:border-[#28241F]">
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* Main Reading Room */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Top Utility Header */}
            <header className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#E5DFD4] bg-[#FCFBF8]/90 px-4 py-2.5 backdrop-blur-md sm:px-5 lg:px-7 dark:border-[#28241F] dark:bg-[#191714]/90">
              <div className="flex min-w-[140px] flex-1 items-center gap-3">
                <button
                  type="button"
                  aria-label="Open library menu"
                  onClick={() => setMobileMenuOpen(true)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2DCD0] text-[#4A443C] transition-colors hover:bg-[#F2EFE8] md:hidden dark:border-[#2E2A24] dark:text-[#C4BCB0] dark:hover:bg-[#23201B]"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="truncate font-serif text-xl font-medium tracking-[-0.01em] text-[#262320] dark:text-[#F2EFE7]">
                    {headerTitle}
                  </h1>
                  <p className="truncate text-xs text-[#736C62] dark:text-[#A39B8F]">
                    {headerSubtitle}
                  </p>
                </div>
              </div>

              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                <div className="relative hidden sm:block">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8E867B]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search catalog..."
                    aria-label="Search books"
                    className="h-9 w-32 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] pr-3 pl-9 text-xs text-[#262320] transition-all focus:border-[#1F3F36] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 md:w-36 lg:w-56 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E] dark:focus:ring-[#C9A96E]/15"
                  />
                </div>
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2DCD0] text-[#615A52] transition-colors hover:border-[#C7BEB0] hover:bg-[#F2EFE8] dark:border-[#2E2A24] dark:text-[#AEA69A] dark:hover:border-[#494136] dark:hover:bg-[#23201B]"
                >
                  {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  data-testid="header-sync-btn"
                  disabled={syncingAll || driveBusy || syncState === 'syncing'}
                  onClick={() => void handleSyncEverything()}
                  aria-label="Sync library with cloud and Google Drive"
                  title="Sync books and notes across devices"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-2.5 sm:px-3 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#F2EFE8] disabled:opacity-55 dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-[#1F3F36] dark:text-[#C9A96E] ${
                      syncingAll || syncState === 'syncing' ? 'animate-spin' : ''
                    }`}
                  />
                  <span className="hidden sm:inline">Sync</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ kind: user ? 'storage' : 'auth' })}
                  aria-label={user ? 'Open account and sync settings' : 'Sign in'}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-3 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#F2EFE8] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] whitespace-nowrap shrink-0"
                >
                  <UserIcon className="h-3.5 w-3.5 text-[#8E7043] dark:text-[#C9A96E]" />
                  <span className="hidden md:inline">
                    {user ? user.displayName?.split(' ')[0] || 'Account' : 'Sign in'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="header-new-notebook-btn"
                  onClick={openNewNotebookForSelection}
                  aria-label="New blank document"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-3 text-xs font-medium text-[#1F3F36] transition-colors hover:border-[#1F3F36] hover:bg-[#EFF6F1] dark:border-[#3A342B] dark:bg-[#1B1916] dark:text-[#D9BD86] dark:hover:border-[#C9A96E] whitespace-nowrap shrink-0"
                >
                  <NotebookPen className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">New document</span>
                </button>
                <button
                  type="button"
                  onClick={openUploadForSelection}
                  aria-label="Add volume"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#1F3F36] px-3.5 sm:px-4 text-xs font-medium tracking-wide text-[#FAF8F4] shadow-[0_4px_12px_rgba(31,63,54,0.16)] transition-all hover:bg-[#17312A] dark:bg-[#C9A96E] dark:text-[#131210] dark:shadow-none dark:hover:bg-[#D7BA83] whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Add PDF</span>
                  <span className="sm:hidden">PDF</span>
                </button>
              </div>
            </header>

            <main className="study-scroll flex-1 overflow-y-auto p-4 sm:p-7">
              {user && !emailVerified && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFC99B] bg-[#FCF6EA] px-4 py-2.5 text-xs text-[#6B5022] dark:border-[#4A3B22] dark:bg-[#221B11] dark:text-[#E5C98E]">
                  <span className="flex items-center gap-2">
                    <MailWarning className="h-4 w-4 shrink-0" />
                    Verify <strong>{user.email}</strong> to turn on automatic cloud backup. Your notes stay saved on this device in the meantime.
                  </span>
                  <button
                    type="button"
                    onClick={() => setModal({ kind: 'auth' })}
                    className="font-medium underline underline-offset-4"
                  >
                    Verify now
                  </button>
                </div>
              )}

              {syncState === 'error' && syncErrorDetail && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5C6C5] bg-[#FAF1F1] px-4 py-2.5 text-xs text-[#6E2B2A] dark:border-[#4A2524] dark:bg-[#221514] dark:text-[#F0B8B8]">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {syncErrorDetail}
                  </span>
                  {cloudUserId && (
                    <button
                      type="button"
                      onClick={() => void syncWorkspaceWithCloud(cloudUserId, true)}
                      className="font-medium underline underline-offset-4"
                    >
                      Retry sync
                    </button>
                  )}
                </div>
              )}

              {authError && (
                <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#9A7B4F]/35 bg-[#FCFBF8] px-4 py-2.5 text-xs text-[#615A52] dark:bg-[#1B1916] dark:text-[#D9D3C7]">
                  <span>{authError}</span>
                  <button
                    type="button"
                    onClick={clearAuthError}
                    className="font-medium underline"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Mobile Search */}
              <div className="relative mb-5 sm:hidden">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E867B]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search catalog..."
                  aria-label="Search books"
                  className="h-10 w-full rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] pr-3 pl-10 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7]"
                />
              </div>

              {/* Atmospheric Reading Room Hero (All Volumes overview only) */}
              {selection.type === 'all' && !searchQuery && (
                <section className="relative mb-8 overflow-hidden rounded-2xl border border-[#E2DCD0] shadow-[0_8px_32px_rgba(38,35,32,0.06)] dark:border-[#28241F] dark:shadow-[0_12px_40px_rgba(0,0,0,0.35)]">
                  <img
                    src="/images/library_banner.jpg"
                    alt="Open archival book and brass fountain pen on a walnut reading table"
                    referrerPolicy="no-referrer"
                    className="h-48 w-full object-cover object-center sm:h-52"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#141210]/90 via-[#141210]/76 to-[#141210]/50 sm:from-[#141210]/88 sm:via-[#141210]/58 sm:to-[#141210]/18" />
                  <div className="absolute inset-0 flex flex-col justify-center px-6 sm:px-9">
                    <p className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#D8BC87]">
                      Personal Reading Room
                    </p>
                    <h2 className="mt-1.5 max-w-md font-serif text-[28px] font-normal leading-snug text-[#FAF8F4] sm:text-4xl [text-wrap:balance]">
                      Quiet focus for every volume you study.
                    </h2>
                    <p className="mt-2 max-w-md text-xs leading-relaxed text-[#EFECE4]/90 sm:text-sm">
                      Annotate 2,000-page PDFs locally with freehand or snap-to-text highlighting and
                      precision erasing.
                    </p>
                  </div>
                </section>
              )}

              {/* Subject Context Actions */}
              {selection.type === 'subject' && (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD4] pb-4 dark:border-[#28241F]">
                  <p className="max-w-xl font-serif text-base italic text-[#615A52] dark:text-[#AEA69A]">
                    {subjectMap.get(selection.id)?.description ||
                      'Organize units, lessons, and volumes covering this entire subject.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const subj = subjectMap.get(selection.id);
                        if (!subj) return;
                        setModal({
                          kind: 'edit',
                          target: 'subject',
                          id: subj.id,
                          initialTitle: subj.title,
                          initialColor: subj.color,
                          initialDescription: subj.description,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-3.5 py-2 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7] whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit subject
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModal({
                          kind: 'create',
                          target: 'unit',
                          subjectId: selection.id,
                          parentLabel: subjectMap.get(selection.id)?.title,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-3.5 py-2 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7] whitespace-nowrap"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Add unit
                    </button>
                    {confirmDeleteSubjectId === selection.id ? (
                      <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#6E2B2A]/40 bg-[#FAF1F1] px-2.5 py-1.5 text-xs dark:border-[#E5A3A1]/35 dark:bg-[#241615]">
                        <span className="font-medium text-[#6E2B2A] dark:text-[#F0C2C1] whitespace-nowrap">
                          Remove subject?
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSubject(selection.id)}
                          className="rounded-lg bg-[#6E2B2A] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F4] hover:bg-[#572120]"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSubjectId(null)}
                          className="rounded-lg border border-[#D8C6C5] px-2 py-1 text-[11px] text-[#615A52] hover:bg-black/5 dark:border-[#4A3231] dark:text-[#C4BCB0]"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSubjectId(selection.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-3.5 py-2 text-xs font-medium text-[#6E2B2A] transition-colors hover:border-[#6E2B2A] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#E5A3A1] whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove subject
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Lesson Quick Summary */}
              {activeLesson && (
                <section className="mb-7 rounded-2xl border border-[#E5DFD4] bg-[#FCFBF8] p-5 shadow-[0_4px_20px_rgba(38,35,32,0.03)] dark:border-[#2C2822] dark:bg-[#1B1916]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-serif text-lg font-medium text-[#262320] dark:text-[#F2EFE7]">
                      Lesson summary notes
                    </h2>
                    <span className="font-mono text-[11px] text-[#8E867B]">
                      Auto-saved · {formatRelativeTime(activeLesson.updatedAt)}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={activeLesson.summary || ''}
                    onChange={(e) => handleUpdateLessonSummary(activeLesson, e.target.value)}
                    placeholder="Record key concepts, formulas, or exam hints for this lesson..."
                    className="mt-3 w-full resize-none rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-3.5 text-sm leading-relaxed text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
                  />
                </section>
              )}

              {loading ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-60 animate-pulse rounded-2xl border border-[#E5DFD4] bg-[#FCFBF8] dark:border-[#28241F] dark:bg-[#1B1916]"
                    />
                  ))}
                </div>
              ) : directBooks.length === 0 && referenceBooks.length === 0 ? (
                <div className="space-y-6">
                  {libraryKindFilter !== 'all' && (
                    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E5DFD4] pb-2.5 dark:border-[#28241F]">
                      <div className="flex flex-wrap items-baseline gap-5">
                        <h2 className="font-serif text-xl font-medium text-[#262320] dark:text-[#F2EFE7]">
                          {selection.type === 'all'
                            ? 'Shelved volumes'
                            : selection.type === 'subject'
                            ? 'Subject collection'
                            : selection.type === 'unit'
                            ? 'Unit volumes'
                            : 'Lesson volumes'}
                        </h2>
                        <div className="flex items-center gap-3.5 text-xs">
                          {(
                            [
                              { id: 'all', label: 'All' },
                              { id: 'pdf', label: 'PDFs' },
                              { id: 'notebook', label: 'Notebooks' },
                            ] as const
                          ).map((tab) => {
                            const active = libraryKindFilter === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                data-testid={`library-filter-${tab.id}`}
                                onClick={() => setLibraryKindFilter(tab.id)}
                                className={`-mb-[11px] border-b-2 pb-2.5 font-medium transition-colors ${
                                  active
                                    ? 'border-[#1F3F36] text-[#1F3F36] dark:border-[#C9A96E] dark:text-[#D9BD86]'
                                    : 'border-transparent text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]'
                                }`}
                              >
                                {tab.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                        0 items
                      </span>
                    </div>
                  )}
                  <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-dashed border-[#D3CBBB] bg-[#FCFBF8] p-10 text-center shadow-[0_4px_24px_rgba(38,35,32,0.03)] dark:border-[#342F28] dark:bg-[#1B1916]">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F2EFE8] text-[#8E7043] dark:bg-[#25221D] dark:text-[#C9A96E]">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 font-serif text-2xl font-medium text-[#262320] dark:text-[#F2EFE7]">
                    {searchQuery
                      ? 'No matching items'
                      : libraryKindFilter === 'pdf'
                      ? 'No PDF volumes here yet'
                      : libraryKindFilter === 'notebook'
                      ? 'No notebooks here yet'
                      : subjects.length === 0
                      ? 'Your library is ready'
                      : 'This shelf is empty'}
                  </h2>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[#736C62] dark:text-[#A39B8F]">
                    {searchQuery
                      ? 'Try another search term or clear your filter.'
                      : libraryKindFilter !== 'all'
                      ? 'Switch back to All to see everything on this shelf, or add a new item below.'
                      : subjects.length === 0
                      ? 'No dummy books here — start cleanly by creating a blank notebook or uploading a real PDF volume from your device.'
                      : 'Start a blank multi-sheet notebook (Blank, Lined, Dots, Graph) or upload a PDF textbook.'}
                  </p>
                  {!searchQuery && (
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                      {libraryKindFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setLibraryKindFilter('all')}
                          className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#F5F2EB] px-4 py-2.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#EFEBE2] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#F2EFE7]"
                        >
                          Show all items
                        </button>
                      )}
                      {subjects.length === 0 && libraryKindFilter === 'all' && (
                        <button
                          type="button"
                          onClick={() => setModal({ kind: 'create', target: 'subject' })}
                          className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#F5F2EB] px-4 py-2.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#EFEBE2] dark:border-[#3A342B] dark:bg-[#23201B] dark:text-[#F2EFE7]"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Create first subject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openNewNotebookForSelection}
                        className="inline-flex items-center gap-2 rounded-xl border border-[#1F3F36] bg-[#EFF6F1] px-4 py-2.5 text-xs font-medium text-[#1F3F36] transition-colors hover:bg-[#E1EFE6] dark:border-[#C9A96E] dark:bg-[#23201B] dark:text-[#D9BD86]"
                      >
                        <NotebookPen className="h-3.5 w-3.5" />
                        New blank document
                      </button>
                      <button
                        type="button"
                        onClick={openUploadForSelection}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1F3F36] px-5 py-2.5 text-xs font-medium tracking-wide text-[#FAF8F4] shadow-[0_4px_14px_rgba(31,63,54,0.16)] transition-all hover:bg-[#17312A] dark:bg-[#C9A96E] dark:text-[#131210] dark:shadow-none"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Add PDF volume
                      </button>
                    </div>
                  )}
                  </div>
                </div>
              ) : (
                <div className="space-y-9">
                  {directBooks.length > 0 && (
                    <section>
                      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E5DFD4] pb-2.5 dark:border-[#28241F]">
                        <div className="flex flex-wrap items-baseline gap-5">
                          <h2 className="font-serif text-xl font-medium text-[#262320] dark:text-[#F2EFE7]">
                            {selection.type === 'all'
                              ? 'Shelved volumes'
                              : selection.type === 'subject'
                              ? 'Subject collection'
                              : selection.type === 'unit'
                              ? 'Unit volumes'
                              : 'Lesson volumes'}
                          </h2>
                          <div className="flex items-center gap-3.5 text-xs">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'pdf', label: 'PDFs' },
                                { id: 'notebook', label: 'Notebooks' },
                              ] as const
                            ).map((tab) => {
                              const active = libraryKindFilter === tab.id;
                              return (
                                <button
                                  key={tab.id}
                                  type="button"
                                  data-testid={`library-filter-${tab.id}`}
                                  onClick={() => setLibraryKindFilter(tab.id)}
                                  className={`-mb-[11px] border-b-2 pb-2.5 font-medium transition-colors ${
                                    active
                                      ? 'border-[#1F3F36] text-[#1F3F36] dark:border-[#C9A96E] dark:text-[#D9BD86]'
                                      : 'border-transparent text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <span className="font-mono text-xs text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                          {directBooks.length} {directBooks.length === 1 ? 'item' : 'items'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        {directBooks.map((b, idx) => renderBookCard(b, idx, false))}
                      </div>
                    </section>
                  )}

                  {referenceBooks.length > 0 && (
                    <section>
                      <div className="mb-4 flex items-baseline justify-between border-b border-[#E5DFD4] pb-2.5 dark:border-[#28241F]">
                        <h2 className="font-serif text-lg font-normal italic text-[#615A52] dark:text-[#AEA69A]">
                          Shared subject &amp; unit reference works
                        </h2>
                        <span className="text-xs text-[#8E867B]">Inherited by this section</span>
                      </div>
                      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        {referenceBooks.map((b, idx) => renderBookCard(b, idx + 1, true))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </main>
          </div>

          {modal?.kind === 'upload' && (
            <UploadBookModal
              subjects={subjects}
              units={units}
              lessons={lessons}
              defaultScope={modal.defaultScope}
              defaultSubjectId={modal.subjectId}
              defaultUnitId={modal.unitId}
              defaultLessonId={modal.lessonId}
              onClose={() => setModal(null)}
              onUploaded={handleBookUploaded}
              onQuickCreateSubject={async (title) => {
                const record: SubjectRecord = {
                  id: generateId('subj'),
                  title,
                  color: '#1F3F36',
                  description: '',
                  order: subjects.length,
                  ownerId: user?.uid,
                  updatedAt: Date.now(),
                };
                await putLocalSubject(record);
                setSubjects((prev) => [...prev, record]);
                setExpandedSubjects((prev) => new Set(prev).add(record.id));
                queueAndPushUpsert(cloudUserId, 'subject', record.id, record.updatedAt, () =>
                  pushSubject(cloudUserId!, record)
                );
                return record.id;
              }}
            />
          )}

          {modal?.kind === 'newNotebook' && (
            <NewNotebookModal
              subjects={subjects}
              units={units}
              lessons={lessons}
              defaultScope={modal.defaultScope}
              defaultSubjectId={modal.subjectId}
              defaultUnitId={modal.unitId}
              defaultLessonId={modal.lessonId}
              onClose={() => setModal(null)}
              onCreate={handleCreateNotebook}
            />
          )}

          {modal?.kind === 'auth' && <AuthModal onClose={() => setModal(null)} />}

          {modal?.kind === 'storage' && (
            <StorageBackupModal
              user={user}
              emailVerified={emailVerified}
              authBusy={authBusy}
              driveConnected={driveConnected}
              driveAccountEmail={driveAccountEmail}
              driveLinkedEmail={driveLinkedEmail}
              drivePreviouslyLinked={drivePreviouslyLinked}
              driveBusy={driveBusy || Object.keys(driveJobs).length > 0}
              driveStatusText={driveStatusText}
              backedUpBookCount={books.filter((b) => Boolean(b.driveFileId)).length}
              localOnlyBookCount={books.filter((b) => localPdfIds.has(b.id) && !b.driveFileId).length}
              missingLocalBookCount={
                books.filter((b) => !localPdfIds.has(b.id) && Boolean(b.driveFileId)).length
              }
              books={books}
              localPdfIds={localPdfIds}
              localBlobSizes={localBlobSizes}
              onOffloadBook={handleOffloadBookFromDevice}
              onOffloadAllBackedUpBooks={handleOffloadAllBackedUpBooks}
              onDownloadBook={downloadBookPdfFromDrive}
              onUploadBook={(b) => uploadBookPdfToDrive(b)}
              onConnectDrive={handleConnectDriveAndSync}
              onDisconnectDrive={disconnectGoogleDrive}
              onScanDriveForBooks={async () => {
                await scanDriveForBooks(undefined, false);
              }}
              onUploadAllBooksToDrive={handleUploadAllBooksToDrive}
              onDownloadMissingBooksFromDrive={handleDownloadMissingBooksFromDrive}
              onOpenAuth={() => setModal({ kind: 'auth' })}
              onSignOut={async () => {
                await logOut();
                setSelection({ type: 'all' });
              }}
              onSyncNow={async () => {
                if (cloudUserId) return syncWorkspaceWithCloud(cloudUserId, true);
              }}
              onRestoreTrash={handleRestoreTrash}
              onImported={async (snapshot) => {
                const uid = cloudUserId;
                if (uid && snapshot) {
                  const now = Date.now();
                  await enqueueSyncOpsBatch([
                    ...(snapshot.subjects || []).map((s) => ({
                      ownerId: uid,
                      entity: 'subject' as const,
                      entityId: s.id,
                      op: 'upsert' as const,
                      updatedAt: Math.max(now, s.updatedAt || 0),
                    })),
                    ...(snapshot.units || []).map((u) => ({
                      ownerId: uid,
                      entity: 'unit' as const,
                      entityId: u.id,
                      op: 'upsert' as const,
                      updatedAt: Math.max(now, u.updatedAt || 0),
                    })),
                    ...(snapshot.lessons || []).map((l) => ({
                      ownerId: uid,
                      entity: 'lesson' as const,
                      entityId: l.id,
                      op: 'upsert' as const,
                      updatedAt: Math.max(now, l.updatedAt || 0),
                    })),
                    ...(snapshot.books || []).map((b) => ({
                      ownerId: uid,
                      entity: 'book' as const,
                      entityId: b.id,
                      op: 'upsert' as const,
                      updatedAt: Math.max(now, b.updatedAt || 0),
                    })),
                    ...(snapshot.pages || []).map((p) => ({
                      ownerId: uid,
                      entity: 'page' as const,
                      entityId: p.id,
                      op: 'upsert' as const,
                      bookId: p.bookId,
                      pageNumber: p.pageNumber,
                      updatedAt: Math.max(now, p.updatedAt || 0),
                    })),
                    ...(snapshot.sheets || []).map((sh) => ({
                      ownerId: uid,
                      entity: 'sheet' as const,
                      entityId: sh.id,
                      op: 'upsert' as const,
                      bookId: sh.bookId,
                      pageNumber: sh.pageNumber,
                      updatedAt: Math.max(now, sh.updatedAt || 0),
                    })),
                  ]);
                  await loadLocalWorkspace(user?.uid || null);
                  await syncWorkspaceWithCloud(uid, true);
                  return;
                }
                await loadLocalWorkspace(user?.uid || null);
              }}
              onOpenSavedExports={() => setModal({ kind: 'savedExports' })}
              onClose={() => setModal(null)}
            />
          )}

          {modal?.kind === 'exportPdf' && (
            <ExportPdfModal
              book={modal.book}
              onOpenVault={() => setModal({ kind: 'savedExports', book: modal.book })}
              onClose={() => setModal(null)}
            />
          )}

          {modal?.kind === 'savedExports' && (
            <SavedExportsModal
              bookId={modal.book?.id || null}
              bookTitle={modal.book?.title || null}
              onClose={() => setModal(null)}
            />
          )}

          {modal?.kind === 'create' && (
            <HierarchyModal
              kind={modal.target}
              parentLabel={modal.parentLabel}
              onClose={() => setModal(null)}
              onSave={(data) =>
                handleCreateHierarchy(modal.target, data, modal.subjectId, modal.unitId)
              }
            />
          )}

          {modal?.kind === 'edit' && (
            <HierarchyModal
              kind={modal.target}
              parentLabel={modal.parentLabel}
              initialTitle={modal.initialTitle}
              initialColor={modal.initialColor}
              initialDescription={modal.initialDescription}
              onClose={() => setModal(null)}
              onSave={(data) => handleUpdateHierarchy(modal.target, modal.id, data)}
            />
          )}

          {modal?.kind === 'editBook' && (
            <BookEditModal
              book={modal.book}
              subjects={subjects}
              units={units}
              lessons={lessons}
              onClose={() => setModal(null)}
              onSave={(patch) => handlePatchBook(modal.book.id, patch)}
            />
          )}

          {/* Stacked Notification Queue (Drive progress, Trash Undo, Status notices) */}
          {(Object.keys(driveJobs).length > 0 || undoToast || driveNotice) && (
            <div
              aria-live="polite"
              data-testid="workspace-toast-stack"
              className="pointer-events-none fixed right-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40 flex max-w-sm flex-col-reverse items-end gap-2"
            >
              {Object.keys(driveJobs).length > 0 && (() => {
                const jobs = Object.values(driveJobs);
                const firstJob = jobs[0];
                return (
                  <div
                    role="status"
                    data-testid="drive-transfer-toast"
                    className="pointer-events-auto w-72 rounded-xl border border-[#2C4738] bg-[#FCFBF8] px-4 py-3 text-xs text-[#262320] shadow-[0_12px_32px_rgba(0,0,0,0.16)] dark:border-[#3A342B] dark:bg-[#1E1B17] dark:text-[#F2EFE7]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {firstJob.phase === 'uploading' ? 'Backing up to Drive' : 'Downloading from Drive'}
                        {jobs.length > 1 ? ` (${jobs.length})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-[#1F3F36] tabular-nums dark:text-[#C9A96E]">
                        {firstJob.progress}%
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#736C62] dark:text-[#A39B8F]">
                      {firstJob.label}
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#ECE7DD] dark:bg-[#2E2A24]">
                      <div
                        className="h-full rounded-full bg-[#1F3F36] transition-all dark:bg-[#C9A96E]"
                        style={{ width: `${Math.max(4, firstJob.progress)}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              {undoToast && (
                <div
                  role="status"
                  data-testid="trash-undo-toast"
                  className="pointer-events-auto flex items-center gap-3 rounded-xl border border-[#2C2822] bg-[#1F3F36] px-4 py-3 text-xs text-[#FAF8F4] shadow-[0_12px_32px_rgba(0,0,0,0.22)] dark:border-[#494136] dark:bg-[#23201B]"
                >
                  <span>
                    Moved <strong>{undoToast.title}</strong> to Recently deleted.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRestoreTrash(undoToast)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#FAF8F4]/18 px-2.5 py-1 font-medium hover:bg-[#FAF8F4]/28"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Undo
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => setUndoToast(null)}
                    className="rounded-md p-0.5 text-[#FAF8F4]/70 hover:text-[#FAF8F4]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {driveNotice && (
                <div
                  role="status"
                  data-testid="drive-notice-toast"
                  className="pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border border-[#2C4738] bg-[#1F3F36] px-4 py-3 text-xs text-[#FAF8F4] shadow-[0_12px_32px_rgba(0,0,0,0.22)] dark:border-[#494136] dark:bg-[#23201B]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#BFE0CD] dark:text-[#C9A96E]" />
                  <span>{driveNotice}</span>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => setDriveNotice(null)}
                    className="ml-auto rounded-md p-0.5 text-[#FAF8F4]/70 hover:text-[#FAF8F4]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
