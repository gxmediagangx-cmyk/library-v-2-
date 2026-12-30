import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveBookAppProperties,
  deriveTitleFromDriveFile,
  reconcileDriveBooksWithCatalog,
  truncateForDriveAppProperty,
} from './driveSync';
import type { BookMetaRecord, SubjectRecord } from './types';
import type { DriveFileSummary } from './googleDrive';

const sampleSubject: SubjectRecord = {
  id: 'subj_chem',
  title: 'Chemistry',
  color: '#1F3F36',
  description: '',
  order: 0,
  updatedAt: 1000,
};

const sampleBook: BookMetaRecord = {
  id: 'book_1',
  title: 'Organic Chemistry',
  fileName: 'org-chem.pdf',
  fileSize: 5_000_000,
  pageCount: 420,
  scope: 'subject',
  subjectId: 'subj_chem',
  lastPage: 1,
  bookmarks: [],
  updatedAt: 1000,
};

test('truncateForDriveAppProperty keeps UTF-8 key+value within 124 bytes for Arabic titles', () => {
  const arabic = 'كيمياء أسئلة الوزارة للثانوية العامة النسخة الكاملة للمراجعة النهائية ٢٠٢٦';
  const val = truncateForDriveAppProperty('theLibraryTitle', arabic);
  const totalBytes = new TextEncoder().encode(`theLibraryTitle${val}`).length;
  assert.ok(totalBytes <= 124, `expected <= 124 bytes, got ${totalBytes}`);
  assert.ok(val.length > 0);
});

test('buildDriveBookAppProperties stores ID, title, page count, and fingerprint safely', () => {
  const props = buildDriveBookAppProperties({
    id: 'book_abc',
    title: 'Physics Vol 1',
    pageCount: 1200,
    pdfFingerprint: 'deadbeef'.repeat(12),
  });
  assert.equal(props.theLibraryBookId, 'book_abc');
  assert.equal(props.theLibraryTitle, 'Physics Vol 1');
  assert.equal(props.theLibraryPages, '1200');
  assert.ok(new TextEncoder().encode(`fingerprint${props.fingerprint}`).length <= 124);
});

test('deriveTitleFromDriveFile prefers appProperty title and strips .pdf fallback', () => {
  assert.equal(
    deriveTitleFromDriveFile({
      id: 'd1',
      name: 'raw_file.pdf',
      size: 10,
      mimeType: 'application/pdf',
      appProperties: { theLibraryTitle: 'Calculus II' },
    }),
    'Calculus II'
  );
  assert.equal(
    deriveTitleFromDriveFile({
      id: 'd2',
      name: 'Linear_Algebra_Notes.pdf',
      size: 10,
      mimeType: 'application/pdf',
    }),
    'Linear Algebra Notes'
  );
});

test('reconcileDriveBooksWithCatalog links existing matches and discovers missing books from Drive', () => {
  const driveFiles: DriveFileSummary[] = [
    {
      id: 'drive_existing',
      name: 'org-chem.pdf',
      size: 5_000_000,
      mimeType: 'application/pdf',
      appProperties: { theLibraryBookId: 'book_1' },
    },
    {
      id: 'drive_tablet_new',
      name: 'physics_exam.pdf',
      size: 2_200_000,
      mimeType: 'application/pdf',
      modifiedTime: '2026-12-28T10:00:00.000Z',
      appProperties: {
        theLibraryBookId: 'book_pc_99',
        theLibraryTitle: 'Physics Final Review',
        theLibraryPages: '310',
      },
    },
    {
      id: 'drive_ignore_txt',
      name: 'notes.txt',
      size: 120,
      mimeType: 'text/plain',
    },
  ];

  const res = reconcileDriveBooksWithCatalog({
    driveFiles,
    existingBooks: [sampleBook],
    existingSubjects: [sampleSubject],
    ownerId: 'uid_1',
    now: 9999,
  });

  assert.equal(res.newSubject, null);
  assert.equal(res.linkedUpdates.length, 1);
  assert.equal(res.linkedUpdates[0].id, 'book_1');
  assert.equal(res.linkedUpdates[0].driveFileId, 'drive_existing');

  assert.equal(res.discoveredBooks.length, 1);
  assert.equal(res.discoveredBooks[0].id, 'book_pc_99');
  assert.equal(res.discoveredBooks[0].title, 'Physics Final Review');
  assert.equal(res.discoveredBooks[0].pageCount, 310);
  assert.equal(res.discoveredBooks[0].driveFileId, 'drive_tablet_new');
  assert.equal(res.discoveredBooks[0].subjectId, 'subj_chem');
});

test('reconcileDriveBooksWithCatalog creates a default subject when catalog is completely empty', () => {
  const res = reconcileDriveBooksWithCatalog({
    driveFiles: [
      {
        id: 'drive_only',
        name: 'biology.pdf',
        size: 1_000_000,
        mimeType: 'application/pdf',
      },
    ],
    existingBooks: [],
    existingSubjects: [],
    ownerId: 'uid_2',
    now: 5000,
  });

  assert.ok(res.newSubject);
  assert.equal(res.newSubject.title, 'Google Drive Library');
  assert.equal(res.discoveredBooks.length, 1);
  assert.equal(res.discoveredBooks[0].subjectId, res.newSubject.id);
});
