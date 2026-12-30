import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTransferFraction,
  escapeDriveQueryValue,
  isDriveAuthStatus,
  parseDriveFileSummary,
  sanitizeDriveFileName,
} from './googleDrive';

test('escapeDriveQueryValue escapes backslashes and single quotes', () => {
  assert.equal(escapeDriveQueryValue("O'Brien's \\ Book"), "O\\'Brien\\'s \\\\ Book");
  assert.equal(escapeDriveQueryValue('Organic Chemistry'), 'Organic Chemistry');
});

test('sanitizeDriveFileName strips forbidden chars and ensures .pdf extension', () => {
  assert.equal(sanitizeDriveFileName('Chemistry: Ch. 1/2?*'), 'Chemistry_ Ch. 1_2__.pdf');
  assert.equal(sanitizeDriveFileName('Calculus.PDF'), 'Calculus.PDF');
  assert.equal(sanitizeDriveFileName('   ', 'fallback.pdf'), 'fallback.pdf');
});

test('computeTransferFraction clamps progress to [0, 1]', () => {
  assert.equal(computeTransferFraction(0, 100), 0);
  assert.equal(computeTransferFraction(50, 100), 0.5);
  assert.equal(computeTransferFraction(150, 100), 1);
  assert.equal(computeTransferFraction(50, 0), 0);
  assert.equal(computeTransferFraction(-10, 100), 0);
});

test('parseDriveFileSummary parses valid metadata and rejects invalid payloads', () => {
  assert.equal(parseDriveFileSummary(null), null);
  assert.equal(parseDriveFileSummary({ name: 'no-id.pdf' }), null);
  const parsed = parseDriveFileSummary({
    id: 'drv_123',
    name: 'Anatomy.pdf',
    size: '42000',
    webViewLink: 'https://drive.google.com/file/d/drv_123/view',
    appProperties: { theLibraryBookId: 'book_1', extra: 42 },
  });
  assert.deepEqual(parsed, {
    id: 'drv_123',
    name: 'Anatomy.pdf',
    size: 42000,
    mimeType: undefined,
    modifiedTime: undefined,
    webViewLink: 'https://drive.google.com/file/d/drv_123/view',
    appProperties: { theLibraryBookId: 'book_1' },
  });
});

test('isDriveAuthStatus recognizes HTTP 401 only', () => {
  assert.equal(isDriveAuthStatus(401), true);
  assert.equal(isDriveAuthStatus(403), false);
  assert.equal(isDriveAuthStatus(404), false);
  assert.equal(isDriveAuthStatus(500), false);
});
