import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNotebookSheetDimensions,
  computeNotebookSyncState,
  createNotebookRecord,
  createNotebookSheet,
  createNotebookStarterSheets,
  decideCloudSheetSync,
  duplicateNotebookSheet,
  getEnhancedPaperBackgroundStyle,
  reorderNotebookSheets,
} from './notebookEngine';

test('createNotebookRecord produces a unified notebook book entry', () => {
  const nb = createNotebookRecord({
    id: 'nb_calc',
    title: 'Calculus Lecture Notes',
    scope: 'unit',
    subjectId: 'sub_math',
    unitId: 'unit_1',
    initialSheetCount: 3,
    notebookMeta: {
      defaultPaperStyle: 'lined',
      defaultPaperColor: 'cream',
      defaultLineSpacing: 'normal',
      defaultOrientation: 'portrait',
      defaultShowMarginLine: true,
      coverColor: '#1B3A32',
    },
    now: 1000,
  });

  assert.equal(nb.kind, 'notebook');
  assert.equal(nb.scope, 'unit');
  assert.equal(nb.unitId, 'unit_1');
  assert.equal(nb.lessonId, undefined);
  assert.equal(nb.pageCount, 3);
  assert.equal(nb.fileSize, 0);
  assert.equal(nb.notebookMeta?.defaultPaperColor, 'cream');
});

test('createNotebookStarterSheets builds a Mixed Pack with Dots, Lined, and Graph', () => {
  const sheets = createNotebookStarterSheets({
    bookId: 'nb_mix',
    starterId: 'mixed',
    paperColor: 'sage',
    lineSpacing: 'wide',
    orientation: 'portrait',
    showMarginLine: true,
    now: 2000,
  });

  assert.equal(sheets.length, 3);
  assert.deepEqual(
    sheets.map((s) => s.paperStyle),
    ['dotted', 'lined', 'grid']
  );
  assert.equal(sheets[0].showMarginLine, false);
  assert.equal(sheets[1].showMarginLine, true);
  assert.equal(sheets[2].sourceKind, 'notebook');
});

test('duplicateNotebookSheet and reorderNotebookSheets keep active sheet order contiguous', () => {
  const a = createNotebookSheet({ id: 's_a', bookId: 'nb_1', order: 0, title: 'A', paperStyle: 'dotted', now: 10 });
  const b = createNotebookSheet({ id: 's_b', bookId: 'nb_1', order: 1, title: 'B', paperStyle: 'lined', now: 20 });
  const c = createNotebookSheet({ id: 's_c', bookId: 'nb_1', order: 2, title: 'C', paperStyle: 'grid', now: 30 });

  const dup = duplicateNotebookSheet(b, [a, b, c], 40);
  assert.equal(dup.created.title, 'B (Copy)');
  assert.equal(dup.created.order, 2);
  assert.deepEqual(
    dup.updated.map((s) => s.order),
    [0, 1, 2, 3]
  );

  const reordered = reorderNotebookSheets(dup.updated, dup.created.id, 'up', 50);
  const activeTitles = reordered.updated
    .slice()
    .sort((x, y) => x.order - y.order)
    .map((s) => s.title);
  assert.deepEqual(activeTitles, ['A', 'B (Copy)', 'B', 'C']);
});

test('computeNotebookSheetDimensions and getEnhancedPaperBackgroundStyle reflect orientation and ruling', () => {
  const portrait = computeNotebookSheetDimensions({ orientation: 'portrait', heightScale: 2, baseWidthPx: 800 });
  const landscape = computeNotebookSheetDimensions({ orientation: 'landscape', heightScale: 1, baseWidthPx: 1000 });
  assert.ok(portrait.heightPx > portrait.widthPx);
  assert.ok(landscape.widthPx > landscape.heightPx);

  const linedStyle = getEnhancedPaperBackgroundStyle({
    paperStyle: 'lined',
    paperColor: 'slate',
    lineSpacing: 'compact',
    showMarginLine: true,
  });
  assert.equal(linedStyle.backgroundColor, '#1F242B');
  assert.ok(String(linedStyle.backgroundImage).includes('repeating-linear-gradient'));
  assert.ok(String(linedStyle.backgroundImage).includes('to right'));

  const blankStyle = getEnhancedPaperBackgroundStyle({ paperStyle: 'blank', paperColor: 'white' });
  assert.equal(blankStyle.backgroundColor, '#FFFFFF');
  assert.equal(blankStyle.backgroundImage, undefined);
});

test('decideCloudSheetSync forks a recovery copy when two offline devices diverge', () => {
  const local = createNotebookSheet({
    id: 's_shared',
    bookId: 'nb_1',
    order: 0,
    title: 'Derivations',
    paperStyle: 'grid',
    now: 100,
  });
  local.textNotes.push({
    id: 'tn_local',
    x: 0.1,
    y: 0.1,
    width: 0.3,
    text: 'Device A note',
    color: '#1B1917',
    fontSize: 18,
    createdAt: 100,
    updatedAt: 100,
  });

  const remote = createNotebookSheet({
    id: 's_shared',
    bookId: 'nb_1',
    order: 0,
    title: 'Derivations',
    paperStyle: 'grid',
    now: 250,
  });
  remote.textNotes.push({
    id: 'tn_remote',
    x: 0.2,
    y: 0.2,
    width: 0.3,
    text: 'Device B note',
    color: '#1B1917',
    fontSize: 18,
    createdAt: 250,
    updatedAt: 250,
  });

  const result = decideCloudSheetSync({
    local,
    remote,
    hasPendingLocalWrite: true,
    now: 300,
  });

  assert.equal(result.action, 'fork-conflict');
  assert.equal(result.winner.textNotes[0].id, 'tn_remote');
  assert.ok(result.conflictCopy);
  assert.ok(result.conflictCopy.title.includes('(Other device)'));
  assert.notEqual(result.conflictCopy.id, local.id);
});

test('computeNotebookSyncState reports honest status for every device state', () => {
  assert.equal(
    computeNotebookSyncState({
      bookId: 'nb_1',
      isSignedIn: false,
      isOnline: true,
      pendingCount: 0,
      failedCount: 0,
    }).status,
    'local-only'
  );
  assert.equal(
    computeNotebookSyncState({
      bookId: 'nb_1',
      isSignedIn: true,
      isOnline: false,
      pendingCount: 2,
      failedCount: 0,
    }).label,
    'Offline · 2 pending'
  );
  assert.equal(
    computeNotebookSyncState({
      bookId: 'nb_1',
      isSignedIn: true,
      isOnline: true,
      pendingCount: 0,
      failedCount: 1,
    }).status,
    'error'
  );
  assert.equal(
    computeNotebookSyncState({
      bookId: 'nb_1',
      isSignedIn: true,
      isOnline: true,
      pendingCount: 3,
      failedCount: 0,
    }).label,
    '3 pending'
  );
  assert.equal(
    computeNotebookSyncState({
      bookId: 'nb_1',
      isSignedIn: true,
      isOnline: true,
      pendingCount: 0,
      failedCount: 0,
    }).status,
    'synced'
  );
});
