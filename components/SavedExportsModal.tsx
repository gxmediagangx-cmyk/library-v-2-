'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  CloudUpload,
  Download,
  FileText,
  History,
  NotebookPen,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatExportBytes,
  formatExportModeLabel,
  restorePreviousExportVersion,
  sanitizeExportFilename,
} from '@/lib/exportVault';
import {
  deleteDriveFile,
  DriveAuthError,
  ensureLibraryFolders,
  uploadPdfToDriveResumable,
} from '@/lib/googleDrive';
import {
  deleteSavedExport,
  getAllSavedExports,
  getSavedExportsForBook,
  putSavedExport,
  renameSavedExport,
} from '@/lib/localDb';
import { triggerBrowserPdfDownload } from '@/lib/pdfExport';
import type { SavedExportRecord } from '@/lib/types';
import { useFirebaseAuth } from './FirebaseProvider';

interface SavedExportsModalProps {
  bookId?: string | null;
  bookTitle?: string | null;
  onClose: () => void;
}

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SavedExportsModal({
  bookId,
  bookTitle,
  onClose,
}: SavedExportsModalProps) {
  const { driveAccessToken, connectGoogleDrive, handleDriveUnauthorized } = useFirebaseAuth();
  const [showAllBooks, setShowAllBooks] = useState(!bookId);
  const [records, setRecords] = useState<SavedExportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmOverwriteDriveId, setConfirmOverwriteDriveId] = useState<string | null>(null);
  const [deleteDriveCopyToo, setDeleteDriveCopyToo] = useState(false);
  const [driveUploadState, setDriveUploadState] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    try {
      const list =
        showAllBooks || !bookId
          ? await getAllSavedExports()
          : await getSavedExportsForBook(bookId);
      setRecords(list);
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [bookId, showAllBooks]);

  useEffect(() => {
    let active = true;
    const loader =
      showAllBooks || !bookId
        ? getAllSavedExports()
        : getSavedExportsForBook(bookId);
    loader
      .then((list) => {
        if (!active) return;
        setRecords(list);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setRecords([]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookId, showAllBooks]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingId, onClose]);

  const handleRenameSubmit = async (record: SavedExportRecord) => {
    const clean = sanitizeExportFilename(editingName, record.filename);
    await renameSavedExport(record.id, clean);
    setEditingId(null);
    setEditingName('');
    setNotice(`Renamed to ${clean}`);
    await loadRecords();
  };

  const handleRestorePrevious = async (record: SavedExportRecord) => {
    if (!record.previousVersion) return;
    const swapped = restorePreviousExportVersion(record);
    await putSavedExport(swapped);
    setNotice(`Restored previous version of ${swapped.filename}.`);
    await loadRecords();
  };

  const handleSaveToDrive = async (record: SavedExportRecord, allowOverwrite = false) => {
    if (record.driveFileId && !allowOverwrite) {
      setConfirmOverwriteDriveId(record.id);
      return;
    }
    setConfirmOverwriteDriveId(null);
    let token = driveAccessToken;
    if (!token) {
      token = await connectGoogleDrive();
    }
    if (!token) {
      setNotice('Connect Google Drive to back up this export copy.');
      return;
    }
    setDriveUploadState((prev) => ({ ...prev, [record.id]: 0 }));
    try {
      const folders = await ensureLibraryFolders(token);
      const uploaded = await uploadPdfToDriveResumable({
        token,
        blob: record.blob,
        fileName: record.filename,
        folderId: folders.exportsId,
        existingFileId: allowOverwrite ? record.driveFileId : undefined,
        appProperties: {
          theLibraryExportId: record.id,
          theLibraryBookId: record.bookId,
        },
        onProgress: (fraction) => {
          setDriveUploadState((prev) => ({
            ...prev,
            [record.id]: Math.round(fraction * 100),
          }));
        },
      });
      let companionDriveFileId = record.companionDriveFileId;
      if (record.companionBlob && record.companionFilename) {
        const uploadedCompanion = await uploadPdfToDriveResumable({
          token,
          blob: record.companionBlob,
          fileName: record.companionFilename,
          folderId: folders.exportsId,
          existingFileId: allowOverwrite ? record.companionDriveFileId : undefined,
          appProperties: {
            theLibraryExportId: `${record.id}_notes`,
            theLibraryBookId: record.bookId,
          },
        });
        companionDriveFileId = uploadedCompanion.id;
      }
      await putSavedExport({
        ...record,
        driveFileId: uploaded.id,
        companionDriveFileId,
        driveSyncedAt: Date.now(),
        driveWebViewLink: uploaded.webViewLink,
      });
      setNotice(
        record.companionBlob && record.companionFilename
          ? `Saved "${record.filename}" and companion notes PDF to Google Drive (The Library/Exports).`
          : `Saved "${record.filename}" to Google Drive (The Library/Exports).`
      );
      await loadRecords();
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleDriveUnauthorized();
        setNotice('Google Drive session expired. Click "Save to Drive" again to reconnect.');
      } else {
        setNotice(err instanceof Error ? err.message : 'Could not save export to Google Drive.');
      }
    } finally {
      setDriveUploadState((prev) => {
        const next = { ...prev };
        delete next[record.id];
        return next;
      });
    }
  };

  const handleDelete = async (record: SavedExportRecord) => {
    let deleteNote = `Deleted saved copy "${record.filename}". Your live book notes are untouched.`;
    if (deleteDriveCopyToo && record.driveFileId) {
      let token = driveAccessToken;
      if (!token) {
        token = await connectGoogleDrive();
      }
      if (!token) {
        deleteNote = `Deleted local copy "${record.filename}". Google Drive was not connected, so the Drive copy was kept.`;
      } else {
        try {
          await deleteDriveFile(token, record.driveFileId);
          if (record.companionDriveFileId) {
            await deleteDriveFile(token, record.companionDriveFileId).catch(() => undefined);
          }
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleDriveUnauthorized();
            deleteNote = `Deleted local copy "${record.filename}". Drive session expired, so the Drive copy was kept.`;
          } else {
            deleteNote = `Deleted local copy "${record.filename}", though the Google Drive copy could not be removed right now.`;
          }
        }
      }
    }
    await deleteSavedExport(record.id);
    setConfirmDeleteId(null);
    setDeleteDriveCopyToo(false);
    setNotice(deleteNote);
    await loadRecords();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#262320]/45 p-3 sm:p-4 backdrop-blur-[2px] dark:bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Saved export copies"
      data-testid="saved-exports-modal"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] shadow-[0_24px_60px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#191714]">
        <div className="flex items-start justify-between gap-4 border-b border-[#ECE7DD] px-5 py-4 sm:px-6 dark:border-[#28241F]">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-serif text-xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              <Archive className="h-5 w-5 text-[#1F3F36] dark:text-[#C9A96E]" />
              Saved Export Copies
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#736C62] dark:text-[#A39B8F]">
              {showAllBooks || !bookTitle ? 'All books on this device' : bookTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close saved exports"
            className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] dark:text-[#A39B8F] dark:hover:bg-[#24211C]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DD] bg-[#F5F2EB]/70 px-5 py-2.5 sm:px-6 dark:border-[#28241F] dark:bg-[#1F1C18]">
          {bookId ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAllBooks(false)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  !showAllBooks
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#5F594F] hover:bg-[#E7E1D6] dark:text-[#BDB4A6] dark:hover:bg-[#2C2822]'
                }`}
              >
                This book
              </button>
              <button
                type="button"
                onClick={() => setShowAllBooks(true)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  showAllBooks
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#5F594F] hover:bg-[#E7E1D6] dark:text-[#BDB4A6] dark:hover:bg-[#2C2822]'
                }`}
              >
                All books
              </button>
            </div>
          ) : (
            <span className="text-xs text-[#736C62] dark:text-[#A39B8F]">
              Local PDF snapshot vault
            </span>
          )}
          <span className="font-mono text-[11px] text-[#736C62] dark:text-[#A39B8F]">
            {records.length} cop{records.length === 1 ? 'y' : 'ies'}
          </span>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 sm:px-6">
          {notice && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#BBD3C2] bg-[#EFF6F1] px-3 py-2 text-xs text-[#1E3D34] dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-xs text-[#736C62] dark:text-[#A39B8F]">
              Loading saved export copies...
            </div>
          ) : records.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D8D1C4] bg-[#F8F5EF] px-5 py-10 text-center dark:border-[#342F28] dark:bg-[#1E1B17]">
              <Archive className="mx-auto h-7 w-7 text-[#9C9385]" />
              <p className="mt-2 font-serif text-base text-[#262320] dark:text-[#F2EFE7]">
                No saved exports yet
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs text-[#736C62] dark:text-[#A39B8F]">
                When you export a PDF, a safety copy stays right here on your device so you can
                download it again, rename it, or safely replace it later with a built-in backup.
              </p>
            </div>
          ) : (
            records.map((rec) => {
              const isEditing = editingId === rec.id;
              const isConfirmDelete = confirmDeleteId === rec.id;
              return (
                <div
                  key={rec.id}
                  data-testid={`saved-export-card-${rec.id}`}
                  className="rounded-xl border border-[#E2DCD0] bg-[#FFFFFF] p-3.5 shadow-[0_2px_10px_rgba(38,35,32,0.03)] dark:border-[#2C2822] dark:bg-[#201D19]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRenameSubmit(rec);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="w-full min-w-0 rounded-lg border border-[#1F3F36] bg-[#FCFBF8] px-2.5 py-1 text-xs font-medium text-[#262320] outline-none dark:border-[#C9A96E] dark:bg-[#161411] dark:text-[#F2EFE7]"
                          />
                          <button
                            type="submit"
                            aria-label="Save name"
                            className="rounded-lg bg-[#1F3F36] p-1.5 text-[#FAF8F4] hover:bg-[#173029] dark:bg-[#C9A96E] dark:text-[#131210]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel rename"
                            className="rounded-lg border border-[#DDD6C9] p-1.5 text-[#736C62] hover:bg-[#F2EFE8] dark:border-[#342F28] dark:text-[#A39B8F]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                            {rec.filename}
                          </span>
                          <span className="rounded-md bg-[#F1ECE2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5A5349] dark:bg-[#2C2822] dark:text-[#D5CEC2]">
                            v{rec.versionNumber}
                          </span>
                          <span className="rounded-md border border-[#DCE5DD] bg-[#F3F7F4] px-1.5 py-0.5 text-[10px] font-medium text-[#234339] dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]">
                            {formatExportModeLabel(rec.exportMode)}
                          </span>
                          {rec.driveFileId && (
                            <span className="rounded-md border border-[#CBD9D0] bg-[#EFF6F1] px-1.5 py-0.5 text-[10px] font-medium text-[#1F3F36] dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]">
                              In Drive
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#736C62] dark:text-[#A39B8F]">
                        {showAllBooks && <span className="font-medium">{rec.bookTitle}</span>}
                        <span>{rec.scopeSummary}</span>
                        <span>·</span>
                        <span>{formatDate(rec.updatedAt)}</span>
                        <span>·</span>
                        <span className="font-mono">{formatExportBytes(rec.stats.byteSize)}</span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-[#4A443C] dark:text-[#C8C0B4]">
                        <span>{rec.stats.totalOutputPages} PDF pp.</span>
                        <span>{rec.stats.annotatedSourcePages} annotated</span>
                        <span>{rec.stats.solvingSheetsAdded} solving sheets</span>
                      </div>
                    </div>
                  </div>

                  {/* Actions row */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#F0EBE1] pt-2.5 dark:border-[#2C2822]">
                    <button
                      type="button"
                      onClick={() => triggerBrowserPdfDownload(rec.blob, rec.filename)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F3F36] px-2.5 py-1.5 text-[11px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#173029] dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D7BA83]"
                    >
                      {rec.companionBlob ? (
                        <FileText className="h-3.5 w-3.5" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {rec.companionBlob ? 'Book PDF' : 'Download'}
                    </button>

                    {rec.companionBlob && rec.companionFilename && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerBrowserPdfDownload(rec.companionBlob!, rec.companionFilename!)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F3F36]/30 bg-[#F3F7F4] px-2.5 py-1.5 text-[11px] font-medium text-[#1F3F36] hover:bg-[#E7F0EA] dark:border-[#C9A96E]/35 dark:bg-[#2A241A] dark:text-[#E5C98E]"
                      >
                        <NotebookPen className="h-3.5 w-3.5" />
                        Notes PDF
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={driveUploadState[rec.id] !== undefined}
                      onClick={() => void handleSaveToDrive(rec)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#CBD9D0] bg-[#EFF6F1] px-2.5 py-1.5 text-[11px] font-medium text-[#1F3F36] hover:bg-[#E1EFE6] disabled:opacity-60 dark:border-[#2C4738] dark:bg-[#18261F] dark:text-[#BFE0CD]"
                    >
                      <CloudUpload className="h-3 w-3" />
                      {driveUploadState[rec.id] !== undefined
                        ? `Uploading ${driveUploadState[rec.id]}%`
                        : rec.driveFileId
                        ? 'Update Drive'
                        : 'Save to Drive'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(rec.id);
                        setEditingName(rec.filename.replace(/\.pdf$/i, ''));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2DCD0] bg-[#FAF8F4] px-2.5 py-1.5 text-[11px] font-medium text-[#4A443C] hover:border-[#B8B0A2] dark:border-[#342F28] dark:bg-[#26221C] dark:text-[#D5CEC2]"
                    >
                      <Pencil className="h-3 w-3" />
                      Rename
                    </button>

                    {rec.previousVersion && (
                      <button
                        type="button"
                        onClick={() => void handleRestorePrevious(rec)}
                        title={`Saved ${formatDate(rec.previousVersion.savedAt)} (${rec.previousVersion.stats.annotatedSourcePages} annotated pp., ${rec.previousVersion.stats.solvingSheetsAdded} solving sheets)`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D8C597] bg-[#FAF5E8] px-2.5 py-1.5 text-[11px] font-medium text-[#6C5225] hover:bg-[#F3E9D1] dark:border-[#4D3F22] dark:bg-[#272014] dark:text-[#E4C992]"
                      >
                        <History className="h-3 w-3" />
                        Restore previous
                      </button>
                    )}

                    <div className="ml-auto flex items-center gap-1">
                      {isConfirmDelete ? (
                        <>
                          {rec.driveFileId && (
                            <label className="mr-1 inline-flex items-center gap-1 text-[10px] text-[#6E2B2A] dark:text-[#F0C2C1]">
                              <input
                                type="checkbox"
                                checked={deleteDriveCopyToo}
                                onChange={(e) => setDeleteDriveCopyToo(e.target.checked)}
                                className="h-3 w-3 accent-[#8E2D2B]"
                              />
                              Also remove Drive copy
                            </label>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDelete(rec)}
                            className="rounded-lg bg-[#8E2D2B] px-2.5 py-1.5 text-[11px] font-medium text-[#FAF8F4] hover:bg-[#732321]"
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setDeleteDriveCopyToo(false);
                            }}
                            className="rounded-lg border border-[#DDD6C9] px-2 py-1.5 text-[11px] text-[#5F594F] dark:border-[#342F28] dark:text-[#C8C0B4]"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(rec.id);
                            setDeleteDriveCopyToo(false);
                          }}
                          aria-label={`Delete ${rec.filename}`}
                          className="rounded-lg border border-transparent p-1.5 text-[#8C6D6C] hover:border-[#E7C9C8] hover:bg-[#FAF0F0] hover:text-[#6E2B2A] dark:text-[#B38E8D] dark:hover:bg-[#281818]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {confirmOverwriteDriveId === rec.id && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D8C597] bg-[#FAF5E8] px-3 py-2 text-[11px] text-[#5C441D] dark:border-[#4D3F22] dark:bg-[#272014] dark:text-[#E4C992]">
                      <span>Replace the existing copy in Google Drive with this version?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveToDrive(rec, true)}
                          className="rounded-md bg-[#1F3F36] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]"
                        >
                          Replace in Drive
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmOverwriteDriveId(null)}
                          className="rounded-md border border-[#C9B387] px-2 py-1 text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {rec.previousVersion && (
                    <p className="mt-2 text-[11px] text-[#7A6A49] dark:text-[#C9B387]">
                      Previous backup saved {formatDate(rec.previousVersion.savedAt)} (
                      {rec.previousVersion.stats.annotatedSourcePages} annotated pp.,{' '}
                      {rec.previousVersion.stats.solvingSheetsAdded} solving sheets).
                    </p>
                  )}
                </div>
              );
            })
          )}

          <div className="flex items-start gap-2.5 rounded-xl border border-[#DCE5DD] bg-[#F3F7F4] p-3 text-xs text-[#234339] dark:border-[#27382F] dark:bg-[#19231D] dark:text-[#B9D4C3]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Deleting or replacing a copy here never removes your live book, annotations, or
              solving sheets stored in your account.
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[#ECE7DD] px-5 py-3 sm:px-6 dark:border-[#28241F]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#4A443C] transition-colors hover:border-[#1F3F36] dark:border-[#342F28] dark:bg-[#23201B] dark:text-[#D5CEC2]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
