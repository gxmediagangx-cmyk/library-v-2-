import type { BookMetaRecord, SubjectRecord } from './types';
import type { DriveFileSummary } from './googleDrive';
import { generateId } from './format';

export const DRIVE_BOOK_ID_PROP = 'theLibraryBookId';
export const DRIVE_TITLE_PROP = 'theLibraryTitle';
export const DRIVE_PAGES_PROP = 'theLibraryPages';
export const DRIVE_FINGERPRINT_PROP = 'fingerprint';

const PDF_MIME = 'application/pdf';
const DRIVE_APP_PROP_MAX_BYTES = 124;
const VALID_BOOK_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

/**
 * Truncates a string so that `utf8ByteLength(key + value) <= maxTotalBytes`
 * (Google Drive v3 enforces a 124-byte combined key+value limit on appProperties).
 */
export function truncateForDriveAppProperty(
  key: string,
  value: string,
  maxTotalBytes = DRIVE_APP_PROP_MAX_BYTES
): string {
  const budget = Math.max(0, maxTotalBytes - utf8ByteLength(key));
  if (budget === 0 || !value) return '';
  const encoder = new TextEncoder();
  let out = '';
  let used = 0;
  for (const ch of value) {
    const chBytes = encoder.encode(ch).length;
    if (used + chBytes > budget) break;
    out += ch;
    used += chBytes;
  }
  return out.trim();
}

export function buildDriveBookAppProperties(book: Pick<
  BookMetaRecord,
  'id' | 'title' | 'pageCount' | 'pdfFingerprint'
>): Record<string, string> {
  const props: Record<string, string> = {};
  const idVal = truncateForDriveAppProperty(DRIVE_BOOK_ID_PROP, String(book.id || ''));
  if (idVal) props[DRIVE_BOOK_ID_PROP] = idVal;

  const titleVal = truncateForDriveAppProperty(DRIVE_TITLE_PROP, String(book.title || ''));
  if (titleVal) props[DRIVE_TITLE_PROP] = titleVal;

  const pagesVal = String(Math.max(0, Math.floor(Number(book.pageCount) || 0)));
  if (pagesVal !== '0') props[DRIVE_PAGES_PROP] = pagesVal;

  if (book.pdfFingerprint) {
    const fpVal = truncateForDriveAppProperty(
      DRIVE_FINGERPRINT_PROP,
      String(book.pdfFingerprint).slice(0, 64)
    );
    if (fpVal) props[DRIVE_FINGERPRINT_PROP] = fpVal;
  }
  return props;
}

export function isDrivePdfFile(file: DriveFileSummary): boolean {
  if (file.mimeType === PDF_MIME) return true;
  return file.name.toLowerCase().endsWith('.pdf');
}

export function deriveTitleFromDriveFile(file: DriveFileSummary): string {
  const propTitle = file.appProperties?.[DRIVE_TITLE_PROP]?.trim();
  if (propTitle) return propTitle;
  const cleaned = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
  return cleaned || 'Untitled Book';
}

export interface DriveCatalogReconciliation {
  linkedUpdates: BookMetaRecord[];
  discoveredBooks: BookMetaRecord[];
  newSubject: SubjectRecord | null;
}

/**
 * Matches PDFs inside Google Drive's `The Library/Books` folder against the local/cloud catalog:
 * - Links existing books that are missing `driveFileId` when matched by appProperty ID or filename+size.
 * - Creates book cards for PDFs present in Drive that aren't in the catalog yet (so books uploaded
 *   from another device appear immediately even if Firestore sync hadn't carried them yet).
 */
export function reconcileDriveBooksWithCatalog(params: {
  driveFiles: ReadonlyArray<DriveFileSummary>;
  existingBooks: ReadonlyArray<BookMetaRecord>;
  existingSubjects: ReadonlyArray<SubjectRecord>;
  ownerId?: string | null;
  now?: number;
}): DriveCatalogReconciliation {
  const { driveFiles, existingBooks, existingSubjects, ownerId, now = Date.now() } = params;
  const pdfFiles = driveFiles.filter(isDrivePdfFile);

  const byDriveId = new Map<string, BookMetaRecord>();
  const byBookId = new Map<string, BookMetaRecord>();
  const byNameAndSize = new Map<string, BookMetaRecord>();

  for (const book of existingBooks) {
    if (book.driveFileId) byDriveId.set(book.driveFileId, book);
    byBookId.set(book.id, book);
    const nameKey = `${(book.fileName || '').trim().toLowerCase()}::${Math.max(0, book.fileSize || 0)}`;
    if (book.fileName && !byNameAndSize.has(nameKey)) {
      byNameAndSize.set(nameKey, book);
    }
  }

  const linkedUpdates: BookMetaRecord[] = [];
  const discoveredBooks: BookMetaRecord[] = [];
  const matchedBookIds = new Set<string>();
  const usedNewIds = new Set<string>(existingBooks.map((b) => b.id));

  let targetSubjectId = existingSubjects[0]?.id || '';
  let newSubject: SubjectRecord | null = null;

  for (const file of pdfFiles) {
    const propBookId = file.appProperties?.[DRIVE_BOOK_ID_PROP]?.trim() || '';
    const nameKey = `${file.name.trim().toLowerCase()}::${Math.max(0, file.size || 0)}`;

    const matched =
      byDriveId.get(file.id) ||
      (propBookId ? byBookId.get(propBookId) : undefined) ||
      ((file.size || 0) > 0 ? byNameAndSize.get(nameKey) : undefined);

    if (matched) {
      matchedBookIds.add(matched.id);
      if (matched.driveFileId !== file.id) {
        const updated: BookMetaRecord = {
          ...matched,
          driveFileId: file.id,
          driveSyncedAt: matched.driveSyncedAt || now,
          fileSize: matched.fileSize > 0 ? matched.fileSize : file.size || 0,
          updatedAt: now,
        };
        linkedUpdates.push(updated);
      }
      continue;
    }

    if (!targetSubjectId) {
      const subjectId = generateId('subj');
      newSubject = {
        id: subjectId,
        title: 'Google Drive Library',
        color: '#1F3F36',
        description: 'Books discovered from your connected Google Drive backup folder.',
        order: existingSubjects.length,
        ...(ownerId ? { ownerId } : {}),
        updatedAt: now,
      };
      targetSubjectId = subjectId;
    }

    const candidateId =
      propBookId && VALID_BOOK_ID_RE.test(propBookId) && !usedNewIds.has(propBookId)
        ? propBookId
        : generateId('book');
    usedNewIds.add(candidateId);

    const parsedPages = Math.floor(Number(file.appProperties?.[DRIVE_PAGES_PROP] || 0));
    const pageCount = Number.isFinite(parsedPages) && parsedPages > 0 ? parsedPages : 1;
    const modifiedMs = file.modifiedTime ? Date.parse(file.modifiedTime) : NaN;
    const updatedAt = Number.isFinite(modifiedMs) && modifiedMs > 0 ? modifiedMs : now;
    const fp = file.appProperties?.[DRIVE_FINGERPRINT_PROP]?.trim();

    discoveredBooks.push({
      id: candidateId,
      title: deriveTitleFromDriveFile(file),
      fileName: file.name,
      fileSize: Math.max(0, file.size || 0),
      pageCount,
      scope: 'subject',
      subjectId: targetSubjectId,
      lastPage: 1,
      bookmarks: [],
      ...(fp ? { pdfFingerprint: fp } : {}),
      driveFileId: file.id,
      driveSyncedAt: now,
      ...(ownerId ? { ownerId } : {}),
      updatedAt,
    });
  }

  return { linkedUpdates, discoveredBooks, newSubject };
}
