import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArrowHeadPaths,
  buildPressureRibbonPath,
  buildShapePoints,
  getStrokeDashArray,
  hasPressureVariation,
  isStrokeStraightLineCandidate,
  smoothPoints,
  snapAnglePoint,
} from './inkEngine';
import { sanitizeStrokes } from './validation';

test('smoothPoints preserves exact start/end points and pressure values', () => {
  const raw = [
    { x: 0.1, y: 0.1, p: 0.2 },
    { x: 0.2, y: 0.3, p: 0.8 },
    { x: 0.4, y: 0.15, p: 0.6 },
    { x: 0.6, y: 0.25, p: 0.4 },
  ];
  const smoothed = smoothPoints(raw, 2);
  assert.equal(smoothed.length, raw.length);
  assert.deepEqual(smoothed[0], raw[0]);
  assert.deepEqual(smoothed[smoothed.length - 1], raw[raw.length - 1]);
  assert.equal(typeof smoothed[1].p, 'number');
});

test('hasPressureVariation and buildPressureRibbonPath support dots and variable width', () => {
  const flat = [
    { x: 0.1, y: 0.1, p: 0.5 },
    { x: 0.2, y: 0.2, p: 0.5 },
  ];
  assert.equal(hasPressureVariation(flat), false);

  const varied = [
    { x: 0.1, y: 0.1, p: 0.2 },
    { x: 0.3, y: 0.1, p: 0.9 },
    { x: 0.5, y: 0.1, p: 0.4 },
  ];
  assert.equal(hasPressureVariation(varied), true);

  const ribbon = buildPressureRibbonPath(varied, 800, 1000, 4, false);
  assert.ok(ribbon.startsWith('M ') && ribbon.endsWith(' Z'));

  const dot = buildPressureRibbonPath([{ x: 0.5, y: 0.5, p: 0.7 }], 800, 1000, 6);
  assert.ok(dot.includes(' A ') && dot.endsWith(' Z'));
});

test('isStrokeStraightLineCandidate separates straight drags from curves', () => {
  const straight = [
    { x: 0.1, y: 0.2 },
    { x: 0.3, y: 0.205 },
    { x: 0.5, y: 0.198 },
    { x: 0.7, y: 0.202 },
  ];
  assert.equal(isStrokeStraightLineCandidate(straight, 1.0), true);

  const curve = [
    { x: 0.1, y: 0.2 },
    { x: 0.3, y: 0.45 },
    { x: 0.5, y: 0.2 },
  ];
  assert.equal(isStrokeStraightLineCandidate(curve, 1.0), false);
});

test('snapAnglePoint and buildShapePoints handle lines, arrows, rects, and ellipses', () => {
  const locked = snapAnglePoint({ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.23 }, 1.0);
  assert.ok(Math.abs(locked.y - 0.2) < 0.005);

  const rect = buildShapePoints('rect', { x: 0.1, y: 0.1 }, { x: 0.4, y: 0.3 }, false, 1.0);
  assert.equal(rect.length, 5);
  assert.deepEqual(rect[0], rect[4]);

  const ellipse = buildShapePoints('ellipse', { x: 0.2, y: 0.2 }, { x: 0.6, y: 0.5 }, false, 1.0);
  assert.equal(ellipse.length, 41);

  const square = buildShapePoints('rect', { x: 0.1, y: 0.1 }, { x: 0.4, y: 0.2 }, true, 1.0);
  const width = Math.abs(square[1].x - square[0].x);
  const height = Math.abs(square[2].y - square[1].y);
  assert.ok(Math.abs(width - height) < 0.002);

  const headsSingle = buildArrowHeadPaths(
    [{ x: 0.1, y: 0.5 }, { x: 0.6, y: 0.5 }],
    1000,
    1000,
    3,
    false
  );
  assert.equal(headsSingle.length, 1);

  const headsDouble = buildArrowHeadPaths(
    [{ x: 0.1, y: 0.5 }, { x: 0.6, y: 0.5 }],
    1000,
    1000,
    3,
    true
  );
  assert.equal(headsDouble.length, 2);

  assert.ok(getStrokeDashArray('dashed', 3)?.includes(' '));
  assert.ok(getStrokeDashArray('dotted', 3)?.startsWith('0.1 '));
  assert.equal(getStrokeDashArray('ballpoint', 3), undefined);
});

test('sanitizeStrokes preserves stylus pressure, penStyle, and shape for Firestore sync', () => {
  const sanitized = sanitizeStrokes([
    {
      id: 'stk_1',
      tool: 'pen',
      color: '#1B3A32',
      width: 4,
      opacity: 0.85,
      penStyle: 'fountain',
      shape: 'arrow',
      points: [
        { x: 0.1, y: 0.2, p: 0.33 },
        { x: 0.5, y: 0.6, p: 0.91 },
      ],
      createdAt: 12345,
    },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].penStyle, 'fountain');
  assert.equal(sanitized[0].shape, 'arrow');
  assert.equal(sanitized[0].points[0].p, 0.33);
  assert.equal(sanitized[0].points[1].p, 0.91);
});

test('isStrokeStraightLineCandidate respects rotated/landscape pageAspect', () => {
  // Short vertical stroke with mild horizontal wobble
  const pts = [
    { x: 0.5, y: 0.2 },
    { x: 0.506, y: 0.23 },
    { x: 0.494, y: 0.26 },
    { x: 0.506, y: 0.29 },
    { x: 0.494, y: 0.32 },
    { x: 0.5, y: 0.35 },
  ];
  // On portrait (1.294), chord length = 0.15 * 1.294 = 0.194 -> ratio 0.006 / 0.194 = 0.031 (straight)
  assert.equal(isStrokeStraightLineCandidate(pts, 1.294, 0.05), true);
  // On rotated landscape (1 / 1.294), chord length = 0.15 * 0.773 = 0.116 -> ratio 0.006 / 0.116 = 0.052 (not straight)
  assert.equal(isStrokeStraightLineCandidate(pts, 1 / 1.294, 0.05), false);
});

