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
  findSingleTextOnlyEditId,
  getEnhancedPaperBackgroundStyle,
  reorderNotebookSheets,
  sameRecordOutsideKeys,
  shouldCoalesceNotebookTextHistory,
  stepNotebookHistoryStack,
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

test('shouldCoalesceNotebookTextHistory coalesces rapid typing on the same note and breaks on move, resize, style, stroke, note switch, sheet switch, or delay', () => {
  const strokes: unknown[] = [];
  const noteA = {
    id: 'n_a',
    x: 0.1,
    y: 0.2,
    width: 0.3,
    text: 'Hello',
    color: '#1B1917',
    fontSize: 18,
    createdAt: 100,
    updatedAt: 100,
  };
  const noteB = {
    id: 'n_b',
    x: 0.5,
    y: 0.4,
    width: 0.25,
    text: 'Other',
    color: '#1B1917',
    fontSize: 18,
    createdAt: 101,
    updatedAt: 101,
  };
  const baseNotes = [noteA, noteB];
  const typedOnce = [{ ...noteA, text: 'Hello ', updatedAt: 200 }, noteB];
  const typedTwice = [{ ...noteA, text: 'Hello w', updatedAt: 350 }, noteB];

  // First keystroke starts a new undo entry and records noteA
  const step1 = shouldCoalesceNotebookTextHistory({
    sheetId: 's_1',
    prevStrokes: strokes,
    nextStrokes: strokes,
    prevNotes: baseNotes,
    nextNotes: typedOnce,
    last: { sheetId: '', noteId: null, at: 0 },
    now: 200,
  });
  assert.equal(step1.coalesce, false);
  assert.deepEqual(step1.nextLast, { sheetId: 's_1', noteId: 'n_a', at: 200 });

  // Consecutive keystroke on same note & sheet within 900ms coalesces
  const step2 = shouldCoalesceNotebookTextHistory({
    sheetId: 's_1',
    prevStrokes: strokes,
    nextStrokes: strokes,
    prevNotes: typedOnce,
    nextNotes: typedTwice,
    last: step1.nextLast,
    now: 350,
  });
  assert.equal(step2.coalesce, true);
  assert.deepEqual(step2.nextLast, { sheetId: 's_1', noteId: 'n_a', at: 350 });

  // Move followed by typing within 900ms must NOT coalesce
  const moved = [{ ...typedTwice[0], x: 0.25, updatedAt: 450 }, noteB];
  const moveStep = shouldCoalesceNotebookTextHistory({
    sheetId: 's_1',
    prevStrokes: strokes,
    nextStrokes: strokes,
    prevNotes: typedTwice,
    nextNotes: moved,
    last: step2.nextLast,
    now: 450,
  });
  assert.equal(moveStep.coalesce, false);
  assert.equal(moveStep.nextLast.noteId, null);

  const typeAfterMove = [{ ...moved[0], text: 'Hello wo', updatedAt: 550 }, noteB];
  const afterMoveStep = shouldCoalesceNotebookTextHistory({
    sheetId: 's_1',
    prevStrokes: strokes,
    nextStrokes: strokes,
    prevNotes: moved,
    nextNotes: typeAfterMove,
    last: moveStep.nextLast,
    now: 550,
  });
  assert.equal(afterMoveStep.coalesce, false);

  // Resize breaks coalescing
  const resized = [{ ...typeAfterMove[0], width: 0.45, updatedAt: 600 }, noteB];
  assert.equal(findSingleTextOnlyEditId(typeAfterMove, resized), null);
  assert.equal(
    shouldCoalesceNotebookTextHistory({
      sheetId: 's_1',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: typeAfterMove,
      nextNotes: resized,
      last: afterMoveStep.nextLast,
      now: 600,
    }).coalesce,
    false
  );

  // Style change breaks coalescing
  const restyled = [{ ...typeAfterMove[0], color: '#6E2B2A', updatedAt: 620 }, noteB];
  assert.equal(findSingleTextOnlyEditId(typeAfterMove, restyled), null);

  // Stroke change breaks coalescing
  assert.equal(
    shouldCoalesceNotebookTextHistory({
      sheetId: 's_1',
      prevStrokes: strokes,
      nextStrokes: [{ id: 'stk_1' }],
      prevNotes: typedOnce,
      nextNotes: typedTwice,
      last: step1.nextLast,
      now: 350,
    }).coalesce,
    false
  );

  // Switching to another note breaks coalescing
  const editedB = [typedOnce[0], { ...noteB, text: 'Other!', updatedAt: 350 }];
  assert.equal(
    shouldCoalesceNotebookTextHistory({
      sheetId: 's_1',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: typedOnce,
      nextNotes: editedB,
      last: step1.nextLast,
      now: 350,
    }).coalesce,
    false
  );

  // Switching sheet breaks coalescing
  assert.equal(
    shouldCoalesceNotebookTextHistory({
      sheetId: 's_2',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: typedOnce,
      nextNotes: typedTwice,
      last: step1.nextLast,
      now: 350,
    }).coalesce,
    false
  );

  // Gap >= 900ms breaks coalescing
  assert.equal(
    shouldCoalesceNotebookTextHistory({
      sheetId: 's_1',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: typedOnce,
      nextNotes: typedTwice,
      last: step1.nextLast,
      now: 1100,
    }).coalesce,
    false
  );

  // Add/delete breaks coalescing
  assert.equal(findSingleTextOnlyEditId(typedOnce, [typedOnce[0]]), null);
});

test('sameRecordOutsideKeys guards metadata changes for sheets, stickies, and margins', () => {
  const prevSheet = {
    id: 'sheet_1',
    title: 'Q1',
    paperStyle: 'lined',
    strokes: [],
    textNotes: [],
    updatedAt: 10,
    ownerId: 'u1',
  };
  const contentOnlyNext = {
    ...prevSheet,
    textNotes: [{ id: 'n1', text: 'a', updatedAt: 20 }],
    updatedAt: 20,
  };
  assert.equal(
    sameRecordOutsideKeys(prevSheet, contentOnlyNext, ['strokes', 'textNotes', 'updatedAt', 'ownerId']),
    true
  );

  // Paper style change breaks metadata equality so undo remains distinct
  const paperChanged = { ...contentOnlyNext, paperStyle: 'grid' };
  assert.equal(
    sameRecordOutsideKeys(prevSheet, paperChanged, ['strokes', 'textNotes', 'updatedAt', 'ownerId']),
    false
  );

  // Sticky position / collapse change breaks metadata equality
  const prevSticky = {
    id: 'st_1',
    x: 0.2,
    y: 0.3,
    collapsed: false,
    strokes: [],
    textNotes: [],
    updatedAt: 10,
  };
  assert.equal(
    sameRecordOutsideKeys(prevSticky, { ...prevSticky, updatedAt: 25 }, [
      'strokes',
      'textNotes',
      'updatedAt',
    ]),
    true
  );
  assert.equal(
    sameRecordOutsideKeys(prevSticky, { ...prevSticky, x: 0.4, updatedAt: 25 }, [
      'strokes',
      'textNotes',
      'updatedAt',
    ]),
    false
  );
  assert.equal(
    sameRecordOutsideKeys(prevSticky, { ...prevSticky, collapsed: true, updatedAt: 25 }, [
      'strokes',
      'textNotes',
      'updatedAt',
    ]),
    false
  );

  // Margin width / enabled change breaks metadata equality
  const prevMargin = {
    enabled: true,
    width: 320,
    paperStyle: 'lined',
    strokes: [],
    textNotes: [],
  };
  assert.equal(
    sameRecordOutsideKeys(prevMargin, { ...prevMargin, width: 380 }, ['strokes', 'textNotes']),
    false
  );
});

test('resetting text-history coalescing marker on tool switch splits resumed edits into separate undo steps', () => {
  type MiniNote = { id: string; text: string; updatedAt: number };
  type Snapshot = { strokes: unknown[]; textNotes: MiniNote[] };

  const strokes: unknown[] = [];
  const undoStack: Snapshot[] = [];
  let currentNotes: MiniNote[] = [{ id: 'n_resume', text: '', updatedAt: 100 }];
  let last = { sheetId: '', noteId: null as string | null, at: 0 };

  const applyTextEdit = (text: string, now: number) => {
    const nextNotes = [{ ...currentNotes[0], text, updatedAt: now }];
    const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
      sheetId: 'sheet_1',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: currentNotes,
      nextNotes,
      last,
      now,
    });
    if (!coalesce) {
      undoStack.push({ strokes, textNotes: currentNotes });
    }
    last = nextLast;
    currentNotes = nextNotes;
  };

  // First typing group (coalesced into a single undo snapshot)
  applyTextEdit('H', 200);
  applyTextEdit('He', 300);
  applyTextEdit('Hello', 400);
  assert.equal(undoStack.length, 1);
  assert.equal(undoStack[0].textNotes[0].text, '');

  // Switch tools (e.g., Text -> Pen -> Text): resets ONLY the coalescing marker, leaving undoStack & content intact
  last = { sheetId: '', noteId: null, at: 0 };
  assert.equal(undoStack.length, 1);
  assert.equal(currentNotes[0].text, 'Hello');

  // Resume editing the SAME note within the 900ms window
  applyTextEdit('Hello ', 500);
  applyTextEdit('Hello world', 600);
  assert.equal(undoStack.length, 2);

  // First Undo removes only the resumed edit group
  const afterFirstUndo = undoStack.pop()!;
  currentNotes = afterFirstUndo.textNotes;
  assert.equal(currentNotes[0].text, 'Hello');

  // Earlier edit group remains available to undo separately
  const afterSecondUndo = undoStack.pop()!;
  currentNotes = afterSecondUndo.textNotes;
  assert.equal(currentNotes[0].text, '');
  assert.equal(undoStack.length, 0);
});

test('stepNotebookHistoryStack handles rapid undo/redo chains without stale drift and enforces maxSize', () => {
  type Snap = { label: string };
  let current: Snap = { label: 'v3' };
  let undoStack: Snap[] = [{ label: 'v0' }, { label: 'v1' }, { label: 'v2' }];
  let redoStack: Snap[] = [];

  // Undo -> Undo
  const u1 = stepNotebookHistoryStack(undoStack, redoStack, current);
  assert.equal(u1.restored?.label, 'v2');
  current = u1.restored!;
  undoStack = u1.nextSource;
  redoStack = u1.nextTarget;

  const u2 = stepNotebookHistoryStack(undoStack, redoStack, current);
  assert.equal(u2.restored?.label, 'v1');
  current = u2.restored!;
  undoStack = u2.nextSource;
  redoStack = u2.nextTarget;
  assert.deepEqual(
    undoStack.map((s) => s.label),
    ['v0']
  );
  assert.deepEqual(
    redoStack.map((s) => s.label),
    ['v3', 'v2']
  );

  // Redo -> Redo
  const r1 = stepNotebookHistoryStack(redoStack, undoStack, current);
  assert.equal(r1.restored?.label, 'v2');
  current = r1.restored!;
  redoStack = r1.nextSource;
  undoStack = r1.nextTarget;

  const r2 = stepNotebookHistoryStack(redoStack, undoStack, current);
  assert.equal(r2.restored?.label, 'v3');
  current = r2.restored!;
  redoStack = r2.nextSource;
  undoStack = r2.nextTarget;
  assert.deepEqual(
    undoStack.map((s) => s.label),
    ['v0', 'v1', 'v2']
  );
  assert.equal(redoStack.length, 0);

  // Empty source is a no-op
  const noop = stepNotebookHistoryStack([], undoStack, current);
  assert.equal(noop.restored, null);
  assert.equal(noop.nextTarget.length, 3);

  // Respects maxSize cap
  const full = Array.from({ length: 40 }, (_, i) => ({ label: `s${i}` }));
  const capped = stepNotebookHistoryStack([{ label: 'prev' }], full, { label: 'cur' }, 40);
  assert.equal(capped.nextTarget.length, 40);
  assert.equal(capped.nextTarget[0].label, 's1');
  assert.equal(capped.nextTarget[39].label, 'cur');
});

test('blur coalescing reset splits rapid note edits within 900ms while continuous typing still coalesces', () => {
  type MiniNote = { id: string; text: string; updatedAt: number };
  const strokes: unknown[] = [];
  let notes: MiniNote[] = [{ id: 'n_blur', text: '', updatedAt: 100 }];
  let last = { sheetId: '', noteId: null as string | null, at: 0 };
  const undoStack: MiniNote[][] = [];

  const type = (text: string, now: number) => {
    const nextNotes = [{ ...notes[0], text, updatedAt: now }];
    const { coalesce, nextLast } = shouldCoalesceNotebookTextHistory({
      sheetId: 's_blur',
      prevStrokes: strokes,
      nextStrokes: strokes,
      prevNotes: notes,
      nextNotes,
      last,
      now,
    });
    if (!coalesce) undoStack.push(notes);
    last = nextLast;
    notes = nextNotes;
  };

  type('A', 200);
  type('AB', 300);
  assert.equal(undoStack.length, 1);

  // Simulate note onBlur (resets only the coalescing marker)
  last = { sheetId: '', noteId: null, at: 0 };

  type('ABC', 400);
  type('ABCD', 500);
  assert.equal(undoStack.length, 2);
  assert.equal(undoStack[1][0].text, 'AB');
  assert.equal(undoStack[0][0].text, '');
});




