import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAreaHighlight,
  buildSquigglyLinePath,
  findHighlighterAt,
  getHighlightDefaultOpacity,
  groupSpansIntoLines,
  rotateRectNorm,
  snapMultiLineHighlights,
  unrotateRectNorm,
} from './highlighterEngine';
import type { StrokeAnnotation } from './types';

test('groupSpansIntoLines clusters spans on same baseline and orders top-to-bottom', () => {
  const spans = [
    { x: 0.1, y: 0.3, w: 0.2, h: 0.02, str: 'Line' },
    { x: 0.32, y: 0.302, w: 0.15, h: 0.02, str: 'Two' },
    { x: 0.1, y: 0.12, w: 0.3, h: 0.02, str: 'Line One' },
  ];
  const lines = groupSpansIntoLines(spans);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].spans[0].str, 'Line One');
  assert.equal(lines[1].spans.map((s) => s.str).join(' '), 'Line Two');
});

test('snapMultiLineHighlights highlights multiple paragraph lines and extracts text quote', () => {
  const spans = [
    { x: 0.1, y: 0.1, w: 0.7, h: 0.022, str: 'First sentence of paragraph.' },
    { x: 0.1, y: 0.14, w: 0.7, h: 0.022, str: 'Second middle line covered fully.' },
    { x: 0.1, y: 0.18, w: 0.7, h: 0.022, str: 'Third closing line stops early.' },
  ];

  const snapped = snapMultiLineHighlights(
    { x: 0.2, y: 0.11 },
    { x: 0.45, y: 0.19 },
    spans,
    0,
    1000,
    1.294
  );

  assert.ok(snapped, 'Expected multi-line snap result');
  assert.equal(snapped.rects.length, 3);
  assert.ok(snapped.rects[0].x >= 0.19 && snapped.rects[0].x <= 0.21);
  assert.ok(snapped.rects[1].x <= 0.11 && snapped.rects[1].w >= 0.68);
  assert.ok(snapped.rects[2].x + snapped.rects[2].w <= 0.46);
  assert.ok(snapped.quote.length > 10);
  assert.equal(snapped.points.length, 6);
});

test('rotateRectNorm and unrotateRectNorm round-trip accurately across 90/180/270 degrees', () => {
  const orig = { x: 0.15, y: 0.22, w: 0.35, h: 0.08 };
  for (const rot of [90, 180, 270] as const) {
    const rotated = rotateRectNorm(orig, rot);
    const back = unrotateRectNorm(rotated, rot);
    assert.ok(Math.abs(back.x - orig.x) < 0.002, `rot ${rot} x mismatch`);
    assert.ok(Math.abs(back.y - orig.y) < 0.002, `rot ${rot} y mismatch`);
    assert.ok(Math.abs(back.w - orig.w) < 0.002, `rot ${rot} w mismatch`);
    assert.ok(Math.abs(back.h - orig.h) < 0.002, `rot ${rot} h mismatch`);
  }
});

test('buildAreaHighlight returns canonical box and 5 closed corners for all 4 drag directions', () => {
  const tlBr = buildAreaHighlight({ x: 0.2, y: 0.15 }, { x: 0.65, y: 0.5 }, 0);
  const brTl = buildAreaHighlight({ x: 0.65, y: 0.5 }, { x: 0.2, y: 0.15 }, 0);
  const trBl = buildAreaHighlight({ x: 0.65, y: 0.15 }, { x: 0.2, y: 0.5 }, 0);
  const blTr = buildAreaHighlight({ x: 0.2, y: 0.5 }, { x: 0.65, y: 0.15 }, 0);

  for (const res of [tlBr, brTl, trBl, blTr]) {
    assert.deepEqual(res.rect, { x: 0.2, y: 0.15, w: 0.45, h: 0.35 });
    assert.equal(res.points.length, 5);
    assert.deepEqual(res.points[0], { x: 0.2, y: 0.15 });
    assert.deepEqual(res.points[2], { x: 0.65, y: 0.5 });
    assert.deepEqual(res.points[4], res.points[0]);
  }
});

test('buildSquigglyLinePath produces smooth quadratic waves', () => {
  const path = buildSquigglyLinePath(10, 90, 50, 2.2, 8);
  assert.ok(path.startsWith('M 10.0 50.0'));
  assert.ok(path.includes('Q '));
});

test('findHighlighterAt detects rect-based and freehand highlights and ignores pen strokes', () => {
  const pen: StrokeAnnotation = {
    id: 'p1',
    tool: 'pen',
    color: '#111',
    width: 3,
    opacity: 1,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
    ],
    createdAt: 1,
  };
  const snappedHl: StrokeAnnotation = {
    id: 'h1',
    tool: 'highlighter',
    color: '#EED27C',
    width: 22,
    opacity: 0.42,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
    ],
    rects: [{ x: 0.1, y: 0.08, w: 0.4, h: 0.04 }],
    createdAt: 2,
  };
  const freeHl: StrokeAnnotation = {
    id: 'h2',
    tool: 'highlighter',
    color: '#B8DEC2',
    width: 20,
    opacity: 0.42,
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.6, y: 0.5 },
    ],
    createdAt: 3,
  };

  assert.equal(findHighlighterAt([pen, snappedHl, freeHl], { x: 0.25, y: 0.1 })?.id, 'h1');
  assert.equal(findHighlighterAt([pen, snappedHl, freeHl], { x: 0.35, y: 0.5 })?.id, 'h2');
  assert.equal(findHighlighterAt([pen], { x: 0.25, y: 0.1 }), null);
  assert.equal(getHighlightDefaultOpacity('underline'), 0.92);
  assert.equal(getHighlightDefaultOpacity('area'), 0.26);
});
