import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReplacedExportRecord,
  buildVersionedExportFilename,
  compareExportPreflight,
  computeNextVersionNumber,
  createSavedExportRecord,
  formatExportBytes,
  formatExportModeLabel,
  restorePreviousExportVersion,
  sanitizeExportFilename,
} from './exportVault';

const baseToggles = {
  includeInkAndHighlights: true,
  includeTextCards: true,
  includeMargins: true,
  includeStickyPins: true,
  includeSolvingSheets: true,
  includePageNotes: true,
  includeHighlightDigest: true,
};

test('compareExportPreflight flags data drops clearly and passes safe upgrades', () => {
  const safe = compareExportPreflight(
    { annotatedSourcePages: 5, solvingSheetsAdded: 4, totalStrokes: 40, totalNotes: 6 },
    { annotatedSourcePages: 9, solvingSheetsAdded: 7, totalStrokes: 80, totalNotes: 10 }
  );
  assert.equal(safe.hasDataDrop, false);
  assert.equal(safe.warnings.length, 0);

  const drop = compareExportPreflight(
    { annotatedSourcePages: 12, solvingSheetsAdded: 9, totalStrokes: 100, totalNotes: 8 },
    { annotatedSourcePages: 7, solvingSheetsAdded: 3, totalStrokes: 105, totalNotes: 4 }
  );
  assert.equal(drop.hasDataDrop, true);
  assert.equal(drop.warnings.length, 3);
  assert.equal(drop.deltas.annotatedSourcePages, -5);
  assert.equal(drop.deltas.solvingSheetsAdded, -6);
  assert.equal(drop.deltas.totalNotes, -4);
});

test('version numbering and filename helpers stay clean and safe', () => {
  assert.equal(computeNextVersionNumber([]), 1);
  assert.equal(computeNextVersionNumber([{ versionNumber: 1 }, { versionNumber: 4 }]), 5);

  assert.equal(sanitizeExportFilename('Lesson 1: Notes*'), 'Lesson 1 Notes.pdf');
  assert.equal(sanitizeExportFilename('Final.PDF'), 'Final.PDF');
  assert.equal(sanitizeExportFilename('   '), 'Study Export.pdf');

  assert.equal(buildVersionedExportFilename('Physics (Annotated).pdf', 1, true), 'Physics (Annotated).pdf');
  assert.equal(buildVersionedExportFilename('Physics (Annotated).pdf', 2, true), 'Physics (Annotated) v2.pdf');
  assert.equal(buildVersionedExportFilename('Physics (Annotated) v2.pdf', 3, true), 'Physics (Annotated) v3.pdf');
  assert.equal(buildVersionedExportFilename('Physics (Annotated).pdf', 3, false), 'Physics (Annotated).pdf');

  assert.equal(formatExportBytes(0), '0 KB');
  assert.equal(formatExportBytes(42000), '41 KB');
  assert.equal(formatExportBytes(2_500_000), '2.4 MB');
  assert.equal(formatExportModeLabel('separate'), 'Two PDFs');
  assert.equal(formatExportModeLabel('notes-only'), 'Notes Packet');
});

test('create, safe-replace with previousVersion backup, and reversible restore preserve both copies', () => {
  const v1 = createSavedExportRecord(
    'exp1',
    {
      bookId: 'b1',
      bookTitle: 'Calculus',
      filename: 'Calculus (Annotated).pdf',
      exportMode: 'interleaved',
      scopeSummary: 'Pages 1–20',
      toggles: baseToggles,
      stats: {
        totalOutputPages: 24,
        companionOutputPages: 4,
        annotatedSourcePages: 5,
        solvingSheetsAdded: 3,
        totalStrokes: 50,
        totalNotes: 4,
        totalHighlightsWithText: 2,
        byteSize: 1000,
      },
      blob: new Blob(['lesson-1-pdf'], { type: 'application/pdf' }),
    },
    1,
    1000
  );

  const replaced = buildReplacedExportRecord(
    v1,
    {
      bookId: 'b1',
      bookTitle: 'Calculus',
      filename: 'Calculus (Annotated).pdf',
      exportMode: 'separate',
      scopeSummary: 'Pages 1–40',
      toggles: baseToggles,
      stats: {
        totalOutputPages: 40,
        companionOutputPages: 9,
        annotatedSourcePages: 12,
        solvingSheetsAdded: 8,
        totalStrokes: 140,
        totalNotes: 10,
        totalHighlightsWithText: 6,
        byteSize: 2200,
      },
      blob: new Blob(['lesson-1-and-2-pdf'], { type: 'application/pdf' }),
      companionBlob: new Blob(['notes-pdf'], { type: 'application/pdf' }),
      companionFilename: 'Calculus — Study Notes.pdf',
    },
    2000
  );

  assert.equal(replaced.versionNumber, 2);
  assert.equal(replaced.exportMode, 'separate');
  assert.equal(replaced.previousVersion?.stats.annotatedSourcePages, 5);
  assert.equal(replaced.previousVersion?.savedAt, 1000);
  assert.equal(replaced.previousVersion?.companionBlob, undefined);

  const restored = restorePreviousExportVersion(replaced, 3000);
  assert.equal(restored.stats.annotatedSourcePages, 5);
  assert.equal(restored.exportMode, 'interleaved');
  assert.equal(restored.previousVersion?.stats.annotatedSourcePages, 12);
  assert.equal(restored.previousVersion?.companionFilename, 'Calculus — Study Notes.pdf');
});

test('compareExportPreflight ignores omitted optional metrics and safe-replace keeps companion PDF backup', () => {
  const partialCheck = compareExportPreflight(
    { annotatedSourcePages: 4, solvingSheetsAdded: 2 },
    { annotatedSourcePages: 4, solvingSheetsAdded: 2 }
  );
  assert.equal(partialCheck.hasDataDrop, false);
  assert.equal(partialCheck.warnings.length, 0);

  const twoPdf = createSavedExportRecord(
    'exp_two',
    {
      bookId: 'b1',
      bookTitle: 'Physics',
      filename: 'Physics (Annotated).pdf',
      exportMode: 'separate',
      scopeSummary: 'All 20 pages',
      toggles: baseToggles,
      stats: {
        totalOutputPages: 20,
        companionOutputPages: 5,
        annotatedSourcePages: 6,
        solvingSheetsAdded: 4,
        totalStrokes: 60,
        totalNotes: 3,
        totalHighlightsWithText: 2,
        byteSize: 1500,
      },
      blob: new Blob(['book'], { type: 'application/pdf' }),
      companionBlob: new Blob(['notes'], { type: 'application/pdf' }),
      companionFilename: 'Physics — Study Notes.pdf',
    },
    1,
    1000
  );

  const overwrittenWithSingle = buildReplacedExportRecord(
    twoPdf,
    {
      bookId: 'b1',
      bookTitle: 'Physics',
      filename: 'Physics (Annotated).pdf',
      exportMode: 'interleaved',
      scopeSummary: 'All 20 pages',
      toggles: baseToggles,
      stats: {
        totalOutputPages: 25,
        companionOutputPages: 5,
        annotatedSourcePages: 8,
        solvingSheetsAdded: 5,
        totalStrokes: 80,
        totalNotes: 5,
        totalHighlightsWithText: 3,
        byteSize: 1800,
      },
      blob: new Blob(['all-in-one'], { type: 'application/pdf' }),
    },
    2000
  );

  assert.equal(overwrittenWithSingle.previousVersion?.exportMode, 'separate');
  assert.equal(overwrittenWithSingle.previousVersion?.companionFilename, 'Physics — Study Notes.pdf');
  assert.ok(overwrittenWithSingle.previousVersion?.companionBlob);
});

