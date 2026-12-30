import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySheetHistorySnapshot,
  buildLegacyExtraPageSheetId,
  buildLegacyScratchpadSheetId,
  createSheetHistorySnapshot,
  createUnifiedSolvingSheet,
  duplicateSolvingSheet,
  hasSheetContent,
  mergeLegacyAndUnifiedSheets,
  normalizeSheetHeightPreset,
  projectLegacySolvingSheets,
  pushSheetHistorySnapshot,
  reorderSolvingSheets,
  rescaleUnifiedSheetHeight,
  resolveSheetSelectionTarget,
} from './unifiedSheets';
import { sanitizeSolvingSheet } from './validation';
import type { PageAnnotationDoc, SolvingSheetRecord, StrokeAnnotation } from './types';

function makeStroke(id: string, y1 = 0.2, y2 = 0.4): StrokeAnnotation {
  return {
    id,
    tool: 'pen',
    color: '#1B1917',
    width: 3,
    opacity: 1,
    points: [
      { x: 0.1, y: y1 },
      { x: 0.6, y: y2 },
    ],
    createdAt: 1,
  };
}

test('projectLegacySolvingSheets preserves multi-sheet scratchpad and extra pages while skipping empty default placeholder', () => {
  const emptyDefaultDoc: PageAnnotationDoc = {
    id: 'bk1__p3',
    bookId: 'bk1',
    pageNumber: 3,
    strokes: [],
    textNotes: [],
    pageNote: '',
    scratchpad: {
      paperStyle: 'lined',
      strokes: [],
      textNotes: [],
      updatedAt: 10,
    },
    updatedAt: 10,
  };
  assert.equal(projectLegacySolvingSheets(emptyDefaultDoc).length, 0);

  const legacyDoc: PageAnnotationDoc = {
    id: 'bk1__p5',
    bookId: 'bk1',
    pageNumber: 5,
    strokes: [],
    textNotes: [],
    pageNote: '',
    scratchpad: {
      paperStyle: 'lined',
      strokes: [],
      textNotes: [],
      sheets: [
        {
          id: 'q1',
          title: 'Q1 Derivation',
          paperStyle: 'grid',
          heightScale: 2,
          strokes: [makeStroke('s1')],
          textNotes: [],
          createdAt: 10,
          updatedAt: 20,
        },
        {
          id: 'q2',
          title: 'Q2 Check',
          paperStyle: 'dotted',
          heightScale: 1,
          strokes: [],
          textNotes: [],
          createdAt: 30,
          updatedAt: 40,
        },
      ],
      updatedAt: 40,
    },
    extraPages: [
      {
        id: 'ep1',
        title: 'Blank Proof Page',
        paperStyle: 'blank',
        strokes: [makeStroke('s2')],
        textNotes: [],
        createdAt: 50,
        updatedAt: 60,
      },
    ],
    ownerId: 'user_1',
    updatedAt: 60,
  };

  const projected = projectLegacySolvingSheets(legacyDoc);
  assert.equal(projected.length, 3);
  assert.equal(projected[0].id, buildLegacyScratchpadSheetId(5, 'q1'));
  assert.equal(projected[0].sourceKind, 'scratchpad');
  assert.equal(projected[0].heightScale, 2);
  assert.equal(projected[1].title, 'Q2 Check');
  assert.equal(projected[2].id, buildLegacyExtraPageSheetId(5, 'ep1'));
  assert.equal(projected[2].sourceKind, 'extra-page');
  assert.equal(projected[2].ownerId, 'user_1');
});

test('mergeLegacyAndUnifiedSheets deduplicates IDs, prefers newer edits, and respects soft-archive without deleting', () => {
  const legacyDoc: PageAnnotationDoc = {
    id: 'bk1__p7',
    bookId: 'bk1',
    pageNumber: 7,
    strokes: [],
    textNotes: [],
    pageNote: '',
    extraPages: [
      {
        id: 'epA',
        title: 'Old Title',
        paperStyle: 'lined',
        strokes: [makeStroke('s1')],
        textNotes: [],
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: 'epB',
        title: 'Archived Sheet',
        paperStyle: 'blank',
        strokes: [],
        textNotes: [],
        createdAt: 110,
        updatedAt: 210,
      },
    ],
    updatedAt: 210,
  };

  const epAId = buildLegacyExtraPageSheetId(7, 'epA');
  const epBId = buildLegacyExtraPageSheetId(7, 'epB');
  const fresh = createUnifiedSolvingSheet({
    bookId: 'bk1',
    pageNumber: 7,
    existingSheets: projectLegacySolvingSheets(legacyDoc),
    title: 'Sheet 3',
    paperStyle: 'grid',
    heightScale: 3,
  });

  const subcollection: SolvingSheetRecord[] = [
    {
      id: epAId,
      bookId: 'bk1',
      pageNumber: 7,
      title: 'Updated Cloud Title',
      order: 0,
      paperStyle: 'grid',
      heightScale: 2,
      sourceKind: 'extra-page',
      strokes: [makeStroke('s1'), makeStroke('s2')],
      textNotes: [],
      archived: false,
      createdAt: 100,
      updatedAt: 500,
    },
    {
      id: epBId,
      bookId: 'bk1',
      pageNumber: 7,
      title: 'Archived Sheet',
      order: 1,
      paperStyle: 'blank',
      heightScale: 1,
      sourceKind: 'extra-page',
      strokes: [],
      textNotes: [],
      archived: true,
      createdAt: 110,
      updatedAt: 510,
    },
    fresh,
  ];

  const active = mergeLegacyAndUnifiedSheets(legacyDoc, subcollection, false);
  assert.equal(active.length, 2);
  assert.equal(active[0].title, 'Updated Cloud Title');
  assert.equal(active[0].strokes.length, 2);
  assert.equal(active[1].id, fresh.id);

  const includingArchived = mergeLegacyAndUnifiedSheets(legacyDoc, subcollection, true);
  assert.equal(includingArchived.length, 3);
  assert.equal(includingArchived.some((s) => s.id === epBId && s.archived), true);
});

test('duplicateSolvingSheet, reorderSolvingSheets, hasSheetContent, and rescaleUnifiedSheetHeight behave safely', () => {
  const s1 = createUnifiedSolvingSheet({
    bookId: 'bk1',
    pageNumber: 1,
    existingSheets: [],
    title: 'Part A',
    paperStyle: 'lined',
    heightScale: 1,
  });
  s1.strokes = [makeStroke('st1', 0.4, 0.8)];
  assert.equal(hasSheetContent(s1), true);

  const s2 = duplicateSolvingSheet(s1, 1);
  assert.notEqual(s2.id, s1.id);
  assert.equal(s2.title, 'Part A (copy)');
  assert.notEqual(s2.strokes[0].id, s1.strokes[0].id);

  const { all, changed } = reorderSolvingSheets([s1, s2], [s2.id, s1.id]);
  assert.equal(all[0].id, s2.id);
  assert.equal(all[0].order, 0);
  assert.equal(all[1].order, 1);
  assert.equal(changed.length, 2);

  const taller = rescaleUnifiedSheetHeight(s1, 2);
  assert.equal(taller.heightScale, 2);
  assert.equal(taller.strokes[0].points[0].y, 0.2);
  assert.equal(taller.strokes[0].points[1].y, 0.4);
});

test('sanitizeSolvingSheet clamps bounds and preserves Unicode/Arabic titles safely', () => {
  const cleaned = sanitizeSolvingSheet({
    id: 'bad id/with spaces',
    bookId: 'book 1',
    pageNumber: -4,
    title: '  مسألة رقم ١ — Proof α² + β² 📐  ',
    order: -2,
    paperStyle: 'invalid' as 'lined',
    heightScale: 99,
    sourceKind: 'weird' as 'unified',
    strokes: [makeStroke('ok')],
    textNotes: [],
    archived: false,
    createdAt: 100,
    updatedAt: 200,
  });

  assert.equal(cleaned.id, 'bad_id_with_spaces');
  assert.equal(cleaned.bookId, 'book_1');
  assert.equal(cleaned.pageNumber, 1);
  assert.equal(cleaned.order, 0);
  assert.equal(cleaned.paperStyle, 'lined');
  assert.equal(cleaned.heightScale, 4);
  assert.equal(cleaned.sourceKind, 'unified');
  assert.equal(cleaned.title, 'مسألة رقم ١ — Proof α² + β² 📐');
});

test('normalizeSheetHeightPreset aligns legacy 1.5x and out-of-range scales to 1..4 presets', () => {
  assert.equal(normalizeSheetHeightPreset(undefined), 2);
  assert.equal(normalizeSheetHeightPreset(1), 1);
  assert.equal(normalizeSheetHeightPreset(1.5), 2);
  assert.equal(normalizeSheetHeightPreset(2), 2);
  assert.equal(normalizeSheetHeightPreset(2.6), 3);
  assert.equal(normalizeSheetHeightPreset(9), 4);
  assert.equal(normalizeSheetHeightPreset(0.2), 1);
});

test('resolveSheetSelectionTarget prevents split view from hijacking the main PDF stage', () => {
  assert.equal(resolveSheetSelectionTarget('auto', true), 'split');
  assert.equal(resolveSheetSelectionTarget('auto', false), 'full');
  assert.equal(resolveSheetSelectionTarget('split', false), 'split');
  assert.equal(resolveSheetSelectionTarget('full', true), 'full');
});

test('sheet history snapshot push, cap, and restore preserve strokes and text cleanly', () => {
  const sheet = createUnifiedSolvingSheet({
    bookId: 'bk1',
    pageNumber: 2,
    existingSheets: [],
    title: 'Calc Sheet',
    paperStyle: 'lined',
    heightScale: 2,
  });
  sheet.strokes = [makeStroke('a', 0.1, 0.2)];

  const snap = createSheetHistorySnapshot(sheet);
  // Mutate original to prove snapshot is isolated
  sheet.strokes[0].points[0].y = 0.99;
  sheet.strokes = [];
  sheet.paperStyle = 'grid';

  const restored = applySheetHistorySnapshot(sheet, snap, 12345);
  assert.equal(restored.paperStyle, 'lined');
  assert.equal(restored.strokes.length, 1);
  assert.equal(restored.strokes[0].points[0].y, 0.1);
  assert.equal(restored.updatedAt, 12345);

  let stack = pushSheetHistorySnapshot([], snap, 2);
  stack = pushSheetHistorySnapshot(stack, createSheetHistorySnapshot(restored), 2);
  stack = pushSheetHistorySnapshot(stack, createSheetHistorySnapshot(sheet), 2);
  assert.equal(stack.length, 2);
  assert.equal(stack[1].paperStyle, 'grid');
});

