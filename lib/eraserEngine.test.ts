import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ERASER_FILTER,
  eraseInRegion,
  eraseStrokesWithFilter,
  findEraserPreviewIds,
  findRegionPreviewIds,
} from './eraserEngine';
import type { StrokeAnnotation, TextAnnotation } from './types';

const penStroke: StrokeAnnotation = {
  id: 'p1',
  tool: 'pen',
  color: '#111',
  width: 3,
  opacity: 1,
  points: [
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.2 },
  ],
  createdAt: 1,
};

const multiLineHl: StrokeAnnotation = {
  id: 'h1',
  tool: 'highlighter',
  color: '#EED27C',
  width: 22,
  opacity: 0.42,
  points: [
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.1, y: 0.26 },
    { x: 0.5, y: 0.26 },
  ],
  rects: [
    { x: 0.1, y: 0.18, w: 0.4, h: 0.03 },
    { x: 0.1, y: 0.24, w: 0.4, h: 0.03 },
  ],
  createdAt: 2,
};

const sampleNote: TextAnnotation = {
  id: 't1',
  x: 0.15,
  y: 0.16,
  width: 0.25,
  text: 'Check this formula',
  color: '#111',
  fontSize: 18,
  createdAt: 3,
  updatedAt: 3,
};

test('eraseStrokesWithFilter respects Highlighter-only and Pen-only layer filters', () => {
  const hlOnly = eraseStrokesWithFilter(
    [penStroke, multiLineHl],
    'stroke',
    0.25,
    0.2,
    0.25,
    0.2,
    0.02,
    { pen: false, highlighter: true, text: false }
  );
  assert.equal(hlOnly.changed, true);
  assert.deepEqual(hlOnly.strokes.map((s) => s.id), ['p1']);

  const penOnly = eraseStrokesWithFilter(
    [penStroke, multiLineHl],
    'stroke',
    0.25,
    0.2,
    0.25,
    0.2,
    0.02,
    { pen: true, highlighter: false, text: false }
  );
  assert.equal(penOnly.changed, true);
  assert.deepEqual(penOnly.strokes.map((s) => s.id), ['h1']);
});

test('partial eraser removes only the touched line rect from a multi-line highlight', () => {
  const res = eraseStrokesWithFilter(
    [multiLineHl],
    'partial',
    0.25,
    0.195,
    0.25,
    0.195,
    0.015,
    DEFAULT_ERASER_FILTER
  );
  assert.equal(res.changed, true);
  assert.equal(res.strokes.length, 1);
  assert.equal(res.strokes[0].rects?.length, 1);
  assert.equal(res.strokes[0].rects?.[0].y, 0.24);
});

test('eraseInRegion removes all matching strokes and text notes inside box and preserves filtered layers', () => {
  const box = { x: 0.08, y: 0.14, w: 0.45, h: 0.15 };
  const filtered = eraseInRegion([penStroke, multiLineHl], [sampleNote], box, {
    pen: false,
    highlighter: true,
    text: true,
  });
  assert.equal(filtered.changed, true);
  assert.deepEqual(filtered.strokes.map((s) => s.id), ['p1']);
  assert.equal(filtered.textNotes.length, 0);

  const preview = findRegionPreviewIds([penStroke, multiLineHl], [sampleNote], box, DEFAULT_ERASER_FILTER);
  assert.equal(preview.strokeIds.size, 2);
  assert.equal(preview.textNoteIds.size, 1);
});

test('findEraserPreviewIds highlights only strokes and notes matching active filter', () => {
  const preview = findEraserPreviewIds(
    [penStroke, multiLineHl],
    [sampleNote],
    { x: 0.2, y: 0.195 },
    0.02,
    'stroke',
    { pen: true, highlighter: false, text: true }
  );
  assert.equal(preview.strokeIds.has('p1'), true);
  assert.equal(preview.strokeIds.has('h1'), false);
  assert.equal(preview.textNoteIds.has('t1'), true);
});
