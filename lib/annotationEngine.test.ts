import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEraserAlongSegment,
  eraseStrokesPartial,
  eraseStrokesWhole,
  findTextNoteAt,
  simplifyStrokePoints,
  snapHighlighterToTextBounds,
  subtractCircleFromSegment,
} from './annotationEngine';
import type { StrokeAnnotation, TextAnnotation } from './types';
import { clampPageNumber, formatBytes, getScopeLabel } from './format';

function makeStroke(id: string, points: Array<{ x: number; y: number }>, width = 3): StrokeAnnotation {
  return {
    id,
    tool: 'pen',
    color: '#0F172A',
    width,
    opacity: 1,
    points,
    createdAt: 1000,
  };
}

test('subtractCircleFromSegment splits a horizontal segment through the middle', () => {
  const kept = subtractCircleFromSegment(0, 0.5, 1, 0.5, 0.5, 0.5, 0.1);
  assert.equal(kept.length, 2);
  assert.ok(kept[0][0] === 0 && Math.abs(kept[0][1] - 0.4) < 0.001);
  assert.ok(Math.abs(kept[1][0] - 0.6) < 0.001 && kept[1][1] === 1);
});

test('subtractCircleFromSegment returns empty array when segment is fully inside circle', () => {
  const kept = subtractCircleFromSegment(0.45, 0.5, 0.55, 0.5, 0.5, 0.5, 0.2);
  assert.equal(kept.length, 0);
});

test('whole-stroke eraser removes the entire touched stroke and leaves untouched strokes intact', () => {
  const s1 = makeStroke('s1', [
    { x: 0.1, y: 0.2 },
    { x: 0.8, y: 0.2 },
  ]);
  const s2 = makeStroke('s2', [
    { x: 0.1, y: 0.7 },
    { x: 0.8, y: 0.7 },
  ]);

  const res = eraseStrokesWhole([s1, s2], 0.45, 0.2, 0.03, 1.0);
  assert.equal(res.changed, true);
  assert.equal(res.strokes.length, 1);
  assert.equal(res.strokes[0].id, 's2');
});

test('partial eraser splits a touched stroke into two separate pieces without deleting the whole line', () => {
  const line = makeStroke('line_1', [
    { x: 0.1, y: 0.5 },
    { x: 0.9, y: 0.5 },
  ]);

  const res = eraseStrokesPartial([line], 0.5, 0.5, 0.06, 1.0, 42);
  assert.equal(res.changed, true);
  assert.equal(res.strokes.length, 2);

  const left = res.strokes[0];
  const right = res.strokes[1];
  // Left piece ends before eraser left edge (~0.44)
  assert.ok(left.points[0].x <= 0.11);
  assert.ok(Math.abs(left.points[left.points.length - 1].x - 0.44) < 0.005);
  // Right piece starts after eraser right edge (~0.56)
  assert.ok(Math.abs(right.points[0].x - 0.56) < 0.005);
  assert.ok(right.points[right.points.length - 1].x >= 0.89);
});

test('partial eraser trims just one end when touching the tip of a stroke', () => {
  const line = makeStroke('tip_1', [
    { x: 0.2, y: 0.4 },
    { x: 0.8, y: 0.4 },
  ]);

  const res = eraseStrokesPartial([line], 0.8, 0.4, 0.05, 1.0, 7);
  assert.equal(res.changed, true);
  assert.equal(res.strokes.length, 1);
  assert.ok(Math.abs(res.strokes[0].points[res.strokes[0].points.length - 1].x - 0.75) < 0.005);
});

test('applyEraserAlongSegment catches fast drags across thin strokes', () => {
  const vertical = makeStroke('vert_1', [
    { x: 0.5, y: 0.1 },
    { x: 0.5, y: 0.9 },
  ]);
  const wholeRes = applyEraserAlongSegment([vertical], 'stroke', 0.2, 0.5, 0.8, 0.5, 0.02, 1.0, 1);
  assert.equal(wholeRes.changed, true);
  assert.equal(wholeRes.strokes.length, 0);

  const partialRes = applyEraserAlongSegment([vertical], 'partial', 0.2, 0.5, 0.8, 0.5, 0.03, 1.0, 1);
  assert.equal(partialRes.changed, true);
  assert.equal(partialRes.strokes.length, 2);
});

test('simplifyStrokePoints preserves endpoints and thins duplicates', () => {
  const dense = [
    { x: 0.1, y: 0.1 },
    { x: 0.1002, y: 0.1002 },
    { x: 0.1005, y: 0.1001 },
    { x: 0.5, y: 0.5 },
  ];
  const simplified = simplifyStrokePoints(dense, 0.002, 1.0);
  assert.equal(simplified.length, 2);
  assert.deepEqual(simplified[0], dense[0]);
  assert.deepEqual(simplified[1], dense[3]);
});

test('findTextNoteAt detects hit inside floating text annotation', () => {
  const notes: TextAnnotation[] = [
    {
      id: 't1',
      x: 0.2,
      y: 0.3,
      width: 0.25,
      text: 'Important formula',
      color: '#0F172A',
      fontSize: 18,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  assert.equal(findTextNoteAt(notes, 0.3, 0.32, 0.02)?.id, 't1');
  assert.equal(findTextNoteAt(notes, 0.8, 0.8, 0.02), null);
});

test('format and pagination helpers handle 2,000-page books safely', () => {
  assert.equal(clampPageNumber(0, 2000), 1);
  assert.equal(clampPageNumber(2500, 2000), 2000);
  assert.equal(clampPageNumber(1432, 2000), 1432);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024 * 1024 * 145), '145 MB');
  assert.equal(getScopeLabel('subject'), 'Whole Subject');
  assert.equal(getScopeLabel('unit'), 'Unit Book');
  assert.equal(getScopeLabel('lesson'), 'Lesson Book');
});

test('snapHighlighterToTextBounds snaps cleanly to overlapping PDF text line', () => {
  const boxes = [
    { x: 0.1, y: 0.3, w: 0.25, h: 0.018 },
    { x: 0.36, y: 0.3, w: 0.24, h: 0.018 },
  ];
  const snapped = snapHighlighterToTextBounds(
    { x: 0.12, y: 0.305 },
    { x: 0.55, y: 0.312 },
    boxes
  );
  assert.ok(snapped !== null);
  assert.equal(snapped.points.length, 2);
  assert.ok(Math.abs(snapped.points[0].y - 0.309) < 0.001);
  assert.ok(Math.abs(snapped.points[1].y - 0.309) < 0.001);
  assert.equal(snapped.points[0].x, 0.12);
  assert.equal(snapped.points[1].x, 0.55);
});

test('snapHighlighterToTextBounds returns null on empty margin so freehand is preserved', () => {
  const boxes = [{ x: 0.1, y: 0.3, w: 0.5, h: 0.018 }];
  const missed = snapHighlighterToTextBounds(
    { x: 0.1, y: 0.85 },
    { x: 0.4, y: 0.85 },
    boxes
  );
  assert.equal(missed, null);
});

test('partial eraser preserves and interpolates stylus pressure on split endpoints', () => {
  const pressured = makeStroke('press_1', [
    { x: 0.1, y: 0.5, p: 0.2 } as StrokeAnnotation['points'][number],
    { x: 0.9, y: 0.5, p: 1.0 } as StrokeAnnotation['points'][number],
  ]);
  const res = eraseStrokesPartial([pressured], 0.5, 0.5, 0.08, 1.0, 99);
  assert.equal(res.changed, true);
  assert.equal(res.strokes.length, 2);

  const leftEnd = res.strokes[0].points[res.strokes[0].points.length - 1];
  const rightStart = res.strokes[1].points[0];
  assert.ok(typeof leftEnd.p === 'number' && leftEnd.p > 0.2 && leftEnd.p < 0.6);
  assert.ok(typeof rightStart.p === 'number' && rightStart.p > 0.6 && rightStart.p < 1.0);
});

test('findTextNoteAt detects hits on lower wrapped lines and respects pageAspect', () => {
  const multiline: TextAnnotation[] = [
    {
      id: 't_wrap',
      x: 0.15,
      y: 0.2,
      width: 0.2,
      text: 'Line one\nLine two\nLine three\nLine four\nLine five',
      color: '#0F172A',
      fontSize: 22,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  assert.equal(findTextNoteAt(multiline, 0.22, 0.29, 0.015, 1.294)?.id, 't_wrap');
  // Tall sheet (smaller aspect scaling for font-relative height)
  assert.equal(findTextNoteAt(multiline, 0.22, 0.29, 0.015, 2.8), null);
});

test('snapHighlighterToTextBounds respects non-default pageAspect', () => {
  const boxes = [
    { x: 0.1, y: 0.4, w: 0.5, h: 0.02 },
  ];
  const snapped = snapHighlighterToTextBounds(
    { x: 0.12, y: 0.405 },
    { x: 0.58, y: 0.415 },
    boxes,
    1000,
    0.75
  );
  assert.ok(snapped !== null);
  assert.equal(snapped.points.length, 2);
  assert.ok(Math.abs(snapped.points[0].y - 0.41) < 0.001);
});

test('simplifyStrokePoints respects pageAspect for vertical spacing', () => {
  const vertical = [
    { x: 0.5, y: 0.1 },
    { x: 0.5, y: 0.1012 },
    { x: 0.5, y: 0.1024 },
    { x: 0.5, y: 0.2 },
  ];
  // Portrait (1.294): 0.0012 * 1.294 = 0.00155 >= 0.0014 -> keeps intermediate points
  const portrait = simplifyStrokePoints(vertical, 0.0014, 1.294);
  assert.equal(portrait.length, 4);
  // Landscape (1 / 1.294): 0.0012 * 0.773 = 0.00093 < 0.0014 -> thins point [1]
  const landscape = simplifyStrokePoints(vertical, 0.0014, 1 / 1.294);
  assert.equal(landscape.length, 3);
});


