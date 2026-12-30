'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  HardDrive,
  LogOut,
  MailWarning,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BookMetaRecord, StorageStats, StudyWorkspaceSnapshot, TrashEntry } from '@/lib/types';
import { computeReclaimableStorage, getBookStoredBytes } from '@/lib/deviceStorage';
import {
  exportWorkspaceSnapshot,
  getLastExportedAt,
  getStorageStats,
  getTrashEntries,
  importWorkspaceSnapshot,
  removeTrashEntry,
  requestPersistentStorage,
  setLastExportedAt,
} from '@/lib/localDb';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import {
  fetchOfflineCacheStatus,
  warmOfflineCache,
  type OfflineStatusSnapshot,
} from '@/lib/offlineCache';
import type { User } from 'firebase/auth';

export interface SyncWorkspaceResult {
  status: 'synced' | 'partial' | 'offline' | 'error';
  pushedPages?: number;
  pulledPages?: number;
  pulledSheets?: number;
  failedCount?: number;
  message?: string;
}

interface StorageBackupModalProps {
  user: User | null;
  emailVerified: boolean;
  authBusy: boolean;
  driveConnected: boolean;
  driveAccountEmail?: string | null;
  driveLinkedEmail?: string | null;
  drivePreviouslyLinked?: boolean;
  driveBusy: boolean;
  driveStatusText?: string | null;
  backedUpBookCount: number;
  localOnlyBookCount: number;
  missingLocalBookCount: number;
  books?: BookMetaRecord[];
  localPdfIds?: ReadonlySet<string>;
  localBlobSizes?: ReadonlyMap<string, number>;
  onOffloadBook?: (book: BookMetaRecord) => Promise<boolean>;
  onOffloadAllBackedUpBooks?: () => Promise<void>;
  onDownloadBook?: (book: BookMetaRecord) => Promise<boolean>;
  onUploadBook?: (book: BookMetaRecord) => Promise<boolean>;
  onConnectDrive: () => Promise<string | null>;
  onDisconnectDrive?: () => void;
  onScanDriveForBooks?: () => Promise<void>;
  onUploadAllBooksToDrive: () => Promise<void>;
  onDownloadMissingBooksFromDrive: () => Promise<void>;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<SyncWorkspaceResult | void>;
  onRestoreTrash: (entry: TrashEntry) => Promise<void>;
  onImported: (snapshot?: StudyWorkspaceSnapshot) => Promise<void>;
  onOpenSavedExports?: () => void;
  onClose: () => void;
}

export function StorageBackupModal({
  user,
  emailVerified,
  authBusy,
  driveConnected,
  driveAccountEmail,
  driveLinkedEmail,
  drivePreviouslyLinked = false,
  driveBusy,
  driveStatusText,
  backedUpBookCount,
  localOnlyBookCount,
  missingLocalBookCount,
  books = [],
  localPdfIds = new Set<string>(),
  localBlobSizes = new Map<string, number>(),
  onOffloadBook,
  onOffloadAllBackedUpBooks,
  onDownloadBook,
  onUploadBook,
  onConnectDrive,
  onDisconnectDrive,
  onScanDriveForBooks,
  onUploadAllBooksToDrive,
  onDownloadMissingBooksFromDrive,
  onOpenAuth,
  onSignOut,
  onSyncNow,
  onRestoreTrash,
  onImported,
  onOpenSavedExports,
  onClose,
}: StorageBackupModalProps) {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [offlineStatus, setOfflineStatus] = useState<OfflineStatusSnapshot | null>(null);
  const [warmingOffline, setWarmingOffline] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(null);
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOffloadAll, setConfirmOffloadAll] = useState(false);
  const [confirmOffloadId, setConfirmOffloadId] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const storageSummary = computeReclaimableStorage(books, localPdfIds, localBlobSizes);

  const loadStats = async () => {
    const [nextStats, nextExported, nextTrash, nextOffline] = await Promise.all([
      getStorageStats(),
      getLastExportedAt(),
      getTrashEntries(user?.uid || null),
      fetchOfflineCacheStatus(),
    ]);
    setStats(nextStats);
    setLastBackupAt(nextExported);
    setTrash(nextTrash);
    setOfflineStatus(nextOffline);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      getStorageStats(),
      getLastExportedAt(),
      getTrashEntries(user?.uid || null),
      fetchOfflineCacheStatus(),
    ])
      .then(([nextStats, nextExported, nextTrash, nextOffline]) => {
        if (!active) return;
        setStats(nextStats);
        setLastBackupAt(nextExported);
        setTrash(nextTrash);
        setOfflineStatus(nextOffline);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const handleWarmOffline = async () => {
    setWarmingOffline(true);
    try {
      const next = await warmOfflineCache();
      if (next) setOfflineStatus(next);
      setMessage(
        next?.ready
          ? `App ready for instant offline launch (${next.cachedCount} files cached locally).`
          : 'Connect to the internet once to finish caching all app files for offline use.'
      );
    } finally {
      setWarmingOffline(false);
    }
  };

  const handlePersist = async () => {
    setBusy(true);
    const granted = await requestPersistentStorage();
    await loadStats();
    setMessage(
      granted
        ? 'Persistent storage enabled — your browser will protect your volumes from automatic cleanup.'
        : 'Browser kept standard storage mode. Periodic JSON backups and cloud sign-in are recommended.'
    );
    setBusy(false);
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const snapshot = await exportWorkspaceSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `the-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        a.remove();
      }, 10000);
      const now = Date.now();
      await setLastExportedAt(now);
      setLastBackupAt(now);
      setMessage(
        'Backup exported with all subjects, units, lessons, bookmarks, and annotations. (Keep your original PDF files in a safe folder or drive.)'
      );
    } catch {
      setMessage('Could not export archive right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as StudyWorkspaceSnapshot;
      if (!Array.isArray(parsed.subjects) || !Array.isArray(parsed.books)) {
        throw new Error('Invalid backup format.');
      }
      await importWorkspaceSnapshot(parsed);
      await onImported(parsed);
      setMessage(
        user && emailVerified
          ? 'Backup restored locally and queued for cloud sync.'
          : 'Backup restored cleanly.'
      );
    } catch {
      setMessage('That file does not look like a valid The Library archive (.json).');
    } finally {
      setBusy(false);
    }
  };

  const usagePct =
    stats && stats.quotaBytes > 0
      ? Math.min(100, Math.round((stats.usageBytes / stats.quotaBytes) * 1000) / 10)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131210]/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Storage and backup"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-[0_24px_64px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4 dark:border-[#28241F]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Account, Sync &amp; Recovery
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              Storage &amp; backup
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close storage dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {/* Cloud Sync Section */}
          <div className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                {user && !emailVerified ? (
                  <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-[#8E7043] dark:text-[#C9A96E]" />
                ) : (
                  <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
                )}
                <div>
                  <p className="text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                    {user ? user.displayName || 'Personal cloud archive' : 'Firebase cloud archive'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                    {user
                      ? emailVerified
                        ? `Signed in as ${user.email || 'user'} · private per-account backup`
                        : `${user.email} · verify email to start cloud backup`
                      : 'Sign in with Google or email to back up all subjects, notes, and highlights.'}
                  </p>
                </div>
              </div>
              {user ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DDD6C9] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#6E2B2A] hover:text-[#6E2B2A] dark:border-[#2E2A24] dark:text-[#F2EFE7] whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={onOpenAuth}
                  className="shrink-0 rounded-xl bg-[#1F3F36] px-3.5 py-2 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210] whitespace-nowrap"
                >
                  Sign in
                </button>
              )}
            </div>
            {user && (
              <div className="mt-3 flex items-center justify-end gap-4 border-t border-[#F0ECE3] pt-2.5 dark:border-[#24201B]">
                {!emailVerified ? (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="text-xs font-medium text-[#8E7043] underline-offset-4 hover:underline dark:text-[#C9A96E]"
                  >
                    Verify email
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const res = await onSyncNow();
                        if (!res || res.status === 'synced') {
                          const detail =
                            res && (res.pulledPages || res.pulledSheets || res.pushedPages)
                              ? ` (${res.pushedPages || 0} pushed, ${res.pulledPages || 0} pages & ${res.pulledSheets || 0} sheets pulled)`
                              : '';
                          setMessage(`All subjects, books, notes, and sheets synced with Firebase${detail}.`);
                        } else if (res.status === 'partial') {
                          setMessage(
                            res.message ||
                              `Synced most notes, but ${res.failedCount || 1} item(s) could not sync yet and stay safe locally.`
                          );
                        } else if (res.status === 'offline') {
                          setMessage('You appear to be offline — your notes stay safely saved on this device and will sync when back online.');
                        } else {
                          setMessage(res.message || 'Cloud sync failed. Your notes remain safely saved on this device.');
                        }
                      } catch {
                        setMessage('Cloud sync failed. Your notes remain safely saved on this device.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-xs font-medium text-[#1F3F36] underline-offset-4 hover:underline dark:text-[#C9A96E]"
                  >
                    Sync all notes &amp; annotations now
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Google Drive PDF Backup Section */}
          <div
            data-testid="google-drive-backup-card"
            className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CloudUpload
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    driveConnected
                      ? 'text-[#1F3F36] dark:text-[#C9A96E]'
                      : 'text-[#8E7043] dark:text-[#C9A96E]'
                  }`}
                />
                <div>
                  <p className="text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                    Google Drive PDF backup
                  </p>
                  <p className="mt-0.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                    {driveConnected
                      ? `${driveAccountEmail ? `Connected as ${driveAccountEmail}` : 'Connected'} · ${backedUpBookCount} backed up · ${localOnlyBookCount} local only`
                      : drivePreviouslyLinked
                      ? `Previously linked${driveLinkedEmail ? ` as ${driveLinkedEmail}` : ''} · tap Reconnect Drive to sync books & transfer PDFs.`
                      : 'Choose any Google account (can differ from your Firebase email) to store PDFs in Google Drive (15 GB free).'}
                  </p>
                </div>
              </div>
              {driveConnected ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EFF6F1] px-2.5 py-1 text-[10px] font-medium text-[#1F3F36] dark:bg-[#18261F] dark:text-[#BFE0CD]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                  Connected
                </span>
              ) : (
                <button
                  type="button"
                  disabled={authBusy || driveBusy}
                  data-testid="connect-google-drive-btn"
                  onClick={async () => {
                    const token = await onConnectDrive();
                    if (token) {
                      setMessage(
                        'Google Drive connected successfully. Checking "The Library/Books" for books from your other devices.'
                      );
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[#DADCE0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#3C4043] shadow-xs transition-colors hover:bg-[#F7F8F8] disabled:opacity-50"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                  {drivePreviouslyLinked ? 'Reconnect Drive' : 'Connect Drive'}
                </button>
              )}
            </div>

            {!driveConnected && drivePreviouslyLinked && (
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#F0ECE3] pt-2.5 text-[11px] dark:border-[#24201B]">
                <span className="inline-flex items-center gap-1.5 text-[#8E7043] dark:text-[#C9A96E]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#C9A96E]" />
                  Linked on this device — session needs quick reconnect after reload
                </span>
                {onDisconnectDrive && (
                  <button
                    type="button"
                    disabled={authBusy || driveBusy}
                    onClick={onDisconnectDrive}
                    className="shrink-0 font-medium text-[#6E2B2A] underline-offset-4 hover:underline dark:text-[#F0C2C1]"
                  >
                    Forget
                  </button>
                )}
              </div>
            )}

            {driveConnected && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F0ECE3] pt-3 dark:border-[#24201B]">
                <button
                  type="button"
                  disabled={driveBusy || localOnlyBookCount === 0}
                  onClick={() => void onUploadAllBooksToDrive()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F3F36] px-3 py-1.5 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-45 dark:bg-[#C9A96E] dark:text-[#131210]"
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  {localOnlyBookCount > 0
                    ? `Back up ${localOnlyBookCount} PDF${localOnlyBookCount === 1 ? '' : 's'}`
                    : 'All PDFs backed up'}
                </button>
                <button
                  type="button"
                  disabled={driveBusy || missingLocalBookCount === 0}
                  onClick={() => void onDownloadMissingBooksFromDrive()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] disabled:opacity-45 dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#F2EFE7]"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  {missingLocalBookCount > 0
                    ? `Restore ${missingLocalBookCount} missing`
                    : 'All PDFs on device'}
                </button>
                {onScanDriveForBooks && (
                  <button
                    type="button"
                    disabled={driveBusy}
                    data-testid="scan-drive-books-btn"
                    onClick={() => void onScanDriveForBooks()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] disabled:opacity-45 dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#F2EFE7]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                    Scan Drive for books
                  </button>
                )}
                <div className="ml-auto flex items-center gap-3">
                  <button
                    type="button"
                    disabled={authBusy || driveBusy}
                    onClick={() => void onConnectDrive()}
                    className="text-[11px] font-medium text-[#736C62] underline-offset-4 hover:underline dark:text-[#A39B8F]"
                  >
                    Switch account
                  </button>
                  {onDisconnectDrive && (
                    <button
                      type="button"
                      disabled={authBusy || driveBusy}
                      onClick={onDisconnectDrive}
                      className="text-[11px] font-medium text-[#6E2B2A] underline-offset-4 hover:underline dark:text-[#F0C2C1]"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
            )}

            {driveStatusText && (
              <p className="mt-2.5 text-[11px] text-[#1F3F36] dark:text-[#C9A96E]">
                {driveStatusText}
              </p>
            )}
          </div>

          {/* Local Browser PDF Storage */}
          <div className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-[#8E7043] dark:text-[#C9A96E]" />
                <div>
                  <p className="text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                    Local volume storage (IndexedDB)
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                    {stats
                      ? `${formatBytes(stats.usageBytes)} used of ${formatBytes(stats.quotaBytes)} · ${stats.localPdfCount} PDFs`
                      : 'Calculating storage...'}
                  </p>
                  {(storageSummary.reclaimableCount > 0 || storageSummary.offloadedCount > 0) && (
                    <p className="mt-1 text-[11px] text-[#1F3F36] dark:text-[#C9A96E]">
                      {storageSummary.reclaimableCount > 0
                        ? `${formatBytes(storageSummary.reclaimableBytes)} reclaimable across ${storageSummary.reclaimableCount} backed-up PDF${storageSummary.reclaimableCount === 1 ? '' : 's'}`
                        : 'No backed-up PDFs currently using device space'}
                      {storageSummary.offloadedCount > 0
                        ? ` · ${storageSummary.offloadedCount} in cloud`
                        : ''}
                    </p>
                  )}
                </div>
              </div>
              <span className="whitespace-nowrap text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]">
                {stats?.persisted ? 'Protected' : 'Standard'}
              </span>
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#ECE7DD] dark:bg-[#24201B]">
              <div
                className="h-full rounded-full bg-[#1F3F36] transition-all dark:bg-[#C9A96E]"
                style={{ width: `${Math.max(2, usagePct)}%` }}
              />
            </div>

            {onOffloadAllBackedUpBooks && storageSummary.reclaimableCount > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0ECE3] pt-3 dark:border-[#24201B]">
                <span className="text-[11px] text-[#736C62] dark:text-[#A39B8F]">
                  Remove backed-up PDF copies from this device (notes &amp; Drive copies stay safe).
                </span>
                {confirmOffloadAll ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy || driveBusy}
                      data-testid="confirm-offload-all-btn"
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onOffloadAllBackedUpBooks();
                          await loadStats();
                        } finally {
                          setConfirmOffloadAll(false);
                          setBusy(false);
                        }
                      }}
                      className="rounded-xl bg-[#1F3F36] px-3 py-1.5 text-[11px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
                    >
                      Free {formatBytes(storageSummary.reclaimableBytes)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOffloadAll(false)}
                      className="rounded-xl border border-[#DDD6C9] px-2.5 py-1.5 text-[11px] text-[#736C62] hover:text-[#262320] dark:border-[#342F28] dark:text-[#A39B8F]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy || driveBusy}
                    data-testid="offload-all-backed-up-btn"
                    onClick={() => setConfirmOffloadAll(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] disabled:opacity-50 dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#F2EFE7] whitespace-nowrap"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    Free device space
                  </button>
                )}
              </div>
            )}

            {books.length > 0 && (
              <ul className="study-scroll mt-3 max-h-56 space-y-1.5 overflow-y-auto border-t border-[#F0ECE3] pt-3 pr-1 dark:border-[#24201B]">
                {books.map((book) => {
                  const hasLocal = localPdfIds.has(book.id);
                  const isBackedUp = Boolean(book.driveFileId);
                  const bytes = getBookStoredBytes(book, localBlobSizes);
                  const statusLabel = hasLocal
                    ? isBackedUp
                      ? 'On device · backed up'
                      : 'Local only'
                    : isBackedUp
                    ? 'In cloud'
                    : 'PDF missing';
                  const confirming = confirmOffloadId === book.id;
                  return (
                    <li
                      key={book.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DD] bg-[#FAF8F4] px-2.5 py-2 dark:border-[#28241F] dark:bg-[#1B1916]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                          {book.title}
                        </p>
                        <p className="font-mono text-[10px] text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                          {formatBytes(bytes)} · {statusLabel}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {hasLocal && isBackedUp && onOffloadBook ? (
                          confirming ? (
                            <>
                              <button
                                type="button"
                                disabled={busy || driveBusy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    await onOffloadBook(book);
                                    await loadStats();
                                  } finally {
                                    setConfirmOffloadId(null);
                                    setBusy(false);
                                  }
                                }}
                                className="rounded-lg bg-[#1F3F36] px-2 py-1 text-[10px] font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]"
                              >
                                Free
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmOffloadId(null)}
                                className="rounded-lg border border-[#DDD6C9] px-1.5 py-1 text-[10px] text-[#736C62] dark:border-[#342F28] dark:text-[#A39B8F]"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || driveBusy}
                              onClick={() => setConfirmOffloadId(book.id)}
                              className="rounded-lg border border-[#DDD6C9] bg-[#FFFFFF] px-2 py-1 text-[10px] font-medium text-[#262320] transition-colors hover:border-[#8E7043] hover:text-[#8E7043] disabled:opacity-50 dark:border-[#342F28] dark:bg-[#131210] dark:text-[#DED8CC]"
                            >
                              Free space
                            </button>
                          )
                        ) : hasLocal && !isBackedUp && onUploadBook && driveConnected ? (
                          <button
                            type="button"
                            disabled={busy || driveBusy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await onUploadBook(book);
                                await loadStats();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg border border-[#DDD6C9] bg-[#FFFFFF] px-2 py-1 text-[10px] font-medium text-[#1F3F36] transition-colors hover:border-[#1F3F36] disabled:opacity-50 dark:border-[#342F28] dark:bg-[#131210] dark:text-[#C9A96E]"
                          >
                            Back up
                          </button>
                        ) : !hasLocal && isBackedUp && onDownloadBook ? (
                          <button
                            type="button"
                            disabled={busy || driveBusy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await onDownloadBook(book);
                                await loadStats();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg border border-[#CBD9D0] bg-[#EFF6F1] px-2 py-1 text-[10px] font-medium text-[#1F3F36] transition-colors hover:bg-[#E1EFE6] disabled:opacity-50 dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]"
                          >
                            Download
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {!stats?.persisted && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePersist()}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#1F3F36] underline-offset-4 hover:underline dark:text-[#C9A96E]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Protect local volumes from browser auto-cleanup
              </button>
            )}
          </div>

          {onOpenSavedExports && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]">
              <div className="flex items-start gap-3">
                <Archive className="mt-0.5 h-4 w-4 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
                <div>
                  <p className="text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                    Saved export copies
                  </p>
                  <p className="mt-0.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                    Browse, download, rename, or restore previous PDF exports across all books.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenSavedExports}
                data-testid="storage-open-saved-exports-btn"
                className="shrink-0 whitespace-nowrap rounded-xl border border-[#DDD6C9] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#F2EFE7]"
              >
                Open vault
              </button>
            </div>
          )}

          {/* Offline PWA App Cache */}
          <div
            data-testid="offline-cache-card"
            className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    offlineStatus?.ready
                      ? 'text-[#1F3F36] dark:text-[#C9A96E]'
                      : 'text-[#9A9185]'
                  }`}
                />
                <div>
                  <p className="text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                    Offline app cache (PWA)
                  </p>
                  <p className="mt-0.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                    {offlineStatus?.ready
                      ? `Ready for instant offline launch · ${offlineStatus.cachedCount} app files saved on this device`
                      : 'Preparing app shell, scripts, and PDF engine for offline launch.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="refresh-offline-cache-btn"
                disabled={warmingOffline}
                onClick={() => void handleWarmOffline()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-3 py-1.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${warmingOffline ? 'animate-spin' : ''}`} />
                {warmingOffline ? 'Caching...' : 'Cache now'}
              </button>
            </div>
          </div>

          {/* Manual Backup Export / Import */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5 text-[11px] text-[#736C62] dark:text-[#A39B8F]">
              <span>Offline backup copy (subjects, notes &amp; strokes)</span>
              <span>
                Last backup: {lastBackupAt ? formatRelativeTime(lastBackupAt) : 'Never'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExport()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#F5F2EB] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export backup (.json)
              </button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => importRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#F5F2EB] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Import backup
              </button>
            </div>
          </div>

          {/* Recently Deleted / Recovery Trash */}
          <div className="rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-4 dark:border-[#28241F] dark:bg-[#131210]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="h-3.5 w-3.5 text-[#8E7043] dark:text-[#C9A96E]" />
                <p className="text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                  Recently deleted ({trash.length})
                </p>
              </div>
              <span className="text-[11px] text-[#8E867B]">Safe recovery bin</span>
            </div>
            {trash.length === 0 ? (
              <p className="mt-2 text-xs text-[#736C62] dark:text-[#A39B8F]">
                Nothing deleted recently. Removed books and subjects appear here so you can restore
                them anytime.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {trash.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DD] bg-[#FAF8F4] px-3 py-2 dark:border-[#28241F] dark:bg-[#1B1916]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#262320] dark:text-[#F2EFE7]">
                        {entry.title}
                      </p>
                      <p className="text-[10px] text-[#8E867B]">
                        {entry.kind === 'subject' ? 'Subject' : 'Volume'} ·{' '}
                        {formatRelativeTime(entry.deletedAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          await onRestoreTrash(entry);
                          await loadStats();
                          setMessage(`Restored "${entry.title}".`);
                          setBusy(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6C9] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#1F3F36] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#C9A96E]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Permanently delete ${entry.title}`}
                        onClick={async () => {
                          await removeTrashEntry(entry.id);
                          await loadStats();
                        }}
                        className="rounded-lg p-1 text-[#8E867B] hover:text-[#6E2B2A]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {message && (
            <p className="rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] px-3.5 py-2.5 text-xs text-[#433E38] dark:border-[#28241F] dark:bg-[#131210] dark:text-[#DED8CC]">
              {message}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
