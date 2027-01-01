import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeSheetHeightShrink,
  computeClampedPopoverPosition,
  computeStickyPanelLayout,
  createRichTextNote,
  createScratchpadSheet,
  DEFAULT_TEXT_STYLE,
  duplicateTextNote,
  getPaperBackgroundStyle,
  normalizeScratchpadSheets,
  rescaleScratchpadSheetHeight,
  resolveCalloutDropSide,
  toggleLinePrefix,
} from './studySpaceEngine';
import { isCleanSingleTap, rotatePointNorm } from './readerView';
import {
  estimatePayloadBytes,
  sanitizeCallouts,
  sanitizeExtraPages,
  sanitizeMargins,
  sanitizeScratchpad,
  sanitizeStickySheets,
  sanitizeStrokes,
  sanitizeTextNotes,
  splitOversizedStroke,
} from './validation';

test('toggleLinePrefix applies and cleanly removes bullets and checklists across multiline text', () => {
  const raw = 'First point\nSecond point';
  const bulleted = toggleLinePrefix(raw, 'bullet');
  assert.equal(bulleted, '• First point\n• Second point');

  const checked = toggleLinePrefix(bulleted, 'check');
  assert.equal(checked, '☐ First point\n☐ Second point');

  const plain = toggleLinePrefix(checked, 'check');
  assert.equal(plain, 'First point\nSecond point');
});

test('createRichTextNote and duplicateTextNote preserve formatting and bump zIndex', () => {
  const note = createRichTextNote(
    0.2,
    0.3,
    {
      ...DEFAULT_TEXT_STYLE,
      fontFamily: 'mono',
      fontWeight: 'bold',
      fontStyle: 'italic',
      underline: true,
      textAlign: 'center',
      background: 'callout',
    },
    3
  );
  assert.equal(note.fontFamily, 'mono');
  assert.equal(note.fontWeight, 'bold');
  assert.equal(note.fontStyle, 'italic');
  assert.equal(note.underline, true);
  assert.equal(note.textAlign, 'center');
  assert.equal(note.background, 'callout');
  assert.equal(note.zIndex, 3);

  const dup = duplicateTextNote(note, 4);
  assert.notEqual(dup.id, note.id);
  assert.equal(dup.zIndex, 4);
  assert.ok(dup.x > note.x && dup.y > note.y);
});

test('sanitizeTextNotes handles Unicode, Arabic, emoji, and rich formatting fields safely', () => {
  const sanitized = sanitizeTextNotes([
    {
      id: 'txt_unicode',
      x: 0.15,
      y: 0.25,
      width: 0.4,
      height: 0.2,
      text: 'ملاحظة مهمة 📝 — Key formula α² + β² = γ²',
      color: '#1B3A32',
      cardColor: '#FAF3DE',
      fontSize: 20,
      fontFamily: 'serif',
      fontWeight: 'bold',
      fontStyle: 'italic',
      underline: true,
      textAlign: 'right',
      background: 'tint',
      zIndex: 7,
      createdAt: 1,
      updatedAt: 2,
    },
  ]);

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].text, 'ملاحظة مهمة 📝 — Key formula α² + β² = γ²');
  assert.equal(sanitized[0].background, 'tint');
  assert.equal(sanitized[0].cardColor, '#FAF3DE');
  assert.equal(sanitized[0].fontWeight, 'bold');
  assert.equal(sanitized[0].underline, true);
  assert.equal(sanitized[0].textAlign, 'right');
  assert.equal(sanitized[0].zIndex, 7);
});

test('sticky sheets, margins, callouts, scratchpad, and extraPages sanitize cleanly with strokes and text', () => {
  const stroke = {
    id: 's1',
    tool: 'pen' as const,
    color: '#1B1917',
    width: 3,
    opacity: 1,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.4 },
    ],
    createdAt: 1,
  };
  const textNote = createRichTextNote(0.1, 0.2, DEFAULT_TEXT_STYLE, 1);
  textNote.text = 'Inside sheet';

  const sticky = sanitizeStickySheets([
    {
      id: 'stk_1',
      x: 0.3,
      y: 0.4,
      label: 'Case Summary',
      color: '#8C6D3F',
      paperStyle: 'grid',
      width: 360,
      height: 300,
      collapsed: true,
      strokes: [stroke],
      textNotes: [textNote],
      createdAt: 1,
      updatedAt: 2,
    },
  ]);
  assert.equal(sticky[0].paperStyle, 'grid');
  assert.equal(sticky[0].collapsed, true);
  assert.equal(sticky[0].strokes.length, 1);
  assert.equal(sticky[0].textNotes[0].text, 'Inside sheet');

  const margins = sanitizeMargins({
    right: {
      enabled: true,
      width: 320,
      paperStyle: 'lined',
      strokes: [stroke],
      textNotes: [textNote],
    },
  });
  assert.equal(margins?.right?.enabled, true);
  assert.equal(margins?.right?.strokes.length, 1);

  const callouts = sanitizeCallouts([
    { id: 'c1', x: 0.7, y: 0.3, side: 'right', label: '1', color: '#8C6D3F', createdAt: 1 },
  ]);
  assert.equal(callouts[0].side, 'right');

  const pad = sanitizeScratchpad({
    paperStyle: 'dotted',
    strokes: [stroke],
    textNotes: [textNote],
    updatedAt: 10,
  });
  assert.equal(pad?.paperStyle, 'dotted');

  const extra = sanitizeExtraPages([
    {
      id: 'ep1',
      title: 'Derivation Sheet',
      paperStyle: 'grid',
      strokes: [stroke],
      textNotes: [textNote],
      createdAt: 1,
      updatedAt: 2,
    },
  ]);
  assert.equal(extra[0].title, 'Derivation Sheet');
  assert.equal(extra[0].textNotes.length, 1);
});

test('getPaperBackgroundStyle always returns crisp white paper even in dark mode', () => {
  for (const style of ['blank', 'lined', 'dotted', 'grid'] as const) {
    const light = getPaperBackgroundStyle(style, false);
    const dark = getPaperBackgroundStyle(style, true);
    assert.equal(light.backgroundColor, '#FFFFFF');
    assert.equal(dark.backgroundColor, '#FFFFFF');
    assert.equal(dark.backgroundImage, light.backgroundImage);
  }
});

test('getPaperBackgroundStyle scales lined, dotted, and grid spacing with zoom', () => {
  const linedHalf = getPaperBackgroundStyle('lined', false, 0.5);
  const linedOne = getPaperBackgroundStyle('lined', false, 1);
  const linedTwo = getPaperBackgroundStyle('lined', false, 2);
  assert.equal(linedHalf.backgroundSize, '100% 14px');
  assert.equal(linedOne.backgroundSize, '100% 28px');
  assert.equal(linedTwo.backgroundSize, '100% 56px');

  assert.equal(getPaperBackgroundStyle('dotted', false, 2).backgroundSize, '40px 40px');
  assert.equal(getPaperBackgroundStyle('grid', false, 0.5).backgroundSize, '11px 11px');
  assert.equal(getPaperBackgroundStyle('grid', false, 2).backgroundSize, '44px 44px');
});

test('multi-sheet scratchpad normalizes legacy data and sanitizes sheets, activeSheetId, and heightScale', () => {
  const stroke = {
    id: 's_pad',
    tool: 'pen' as const,
    color: '#1B1917',
    width: 3,
    opacity: 1,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.4, y: 0.3 },
    ],
    createdAt: 1,
  };
  const legacySheets = normalizeScratchpadSheets({
    paperStyle: 'grid',
    strokes: [stroke],
    textNotes: [],
    updatedAt: 99,
  });
  assert.equal(legacySheets.length, 1);
  assert.equal(legacySheets[0].title, 'Q1');
  assert.equal(legacySheets[0].paperStyle, 'grid');
  assert.equal(legacySheets[0].strokes.length, 1);

  const q2 = createScratchpadSheet(2, 'lined', 3);
  q2.strokes = [stroke];
  const sanitized = sanitizeScratchpad({
    paperStyle: 'lined',
    strokes: [],
    textNotes: [],
    sheets: [legacySheets[0], q2],
    activeSheetId: q2.id,
    heightScale: 3,
    updatedAt: 120,
  });
  assert.equal(sanitized?.sheets?.length, 2);
  assert.equal(sanitized?.sheets?.[1].title, 'Q2');
  assert.equal(sanitized?.activeSheetId, q2.id);
  assert.equal(sanitized?.heightScale, 3);
});

test('rescaleScratchpadSheetHeight anchors strokes, rects, and notes when changing sheet length', () => {
  const sheet = createScratchpadSheet(1, 'lined', 1);
  sheet.strokes = [
    {
      id: 's_len',
      tool: 'highlighter',
      color: '#F2D06B',
      width: 18,
      opacity: 0.4,
      points: [
        { x: 0.2, y: 0.6 },
        { x: 0.5, y: 0.8 },
      ],
      rects: [{ x: 0.2, y: 0.6, w: 0.3, h: 0.2 }],
      createdAt: 1,
    },
  ];
  const note = createRichTextNote(0.1, 0.5, DEFAULT_TEXT_STYLE, 1);
  note.height = 0.2;
  sheet.textNotes = [note];

  const taller = rescaleScratchpadSheetHeight(sheet, 2);
  assert.equal(taller.heightScale, 2);
  assert.equal(taller.strokes[0].points[0].y, 0.3);
  assert.equal(taller.strokes[0].points[1].y, 0.4);
  assert.equal(taller.strokes[0].rects?.[0].y, 0.3);
  assert.equal(taller.strokes[0].rects?.[0].h, 0.1);
  assert.equal(taller.textNotes[0].y, 0.25);
  assert.equal(taller.textNotes[0].height, 0.1);

  const backToOne = rescaleScratchpadSheetHeight(taller, 1);
  assert.equal(backToOne.heightScale, 1);
  assert.equal(backToOne.strokes[0].points[0].y, 0.6);
  assert.equal(backToOne.textNotes[0].y, 0.5);
});

test('computeStickyPanelLayout keeps expanded sticky sheets inside stage bounds near edges and on compact stages', () => {
  const bottomRight = computeStickyPanelLayout({
    pinX: 0.92,
    pinY: 0.94,
    desiredWidth: 360,
    desiredHeight: 300,
    stageWidth: 700,
    stageHeight: 900,
  });
  assert.ok(bottomRight.left >= 10);
  assert.ok(bottomRight.top >= 10);
  assert.ok(bottomRight.left + bottomRight.width <= 690);
  assert.ok(bottomRight.top + bottomRight.height <= 890);

  const compactLandscape = computeStickyPanelLayout({
    pinX: 0.5,
    pinY: 0.5,
    desiredWidth: 420,
    desiredHeight: 380,
    stageWidth: 320,
    stageHeight: 260,
  });
  assert.ok(compactLandscape.width <= 300);
  assert.ok(compactLandscape.height <= 240);
  assert.ok(compactLandscape.left >= 10);
  assert.ok(compactLandscape.top >= 10);
  assert.ok(compactLandscape.left + compactLandscape.width <= 310);
  assert.ok(compactLandscape.top + compactLandscape.height <= 250);
});

test('analyzeSheetHeightShrink detects growth, safe empty shrinks, and content that would clamp', () => {
  const stroke = {
    points: [
      { x: 0.2, y: 0.85 },
      { x: 0.4, y: 0.9 },
    ],
  };
  const note = { y: 0.88, height: 0.08 };

  const grow = analyzeSheetHeightShrink([stroke], [note], 1, 3);
  assert.equal(grow.isShrink, false);
  assert.equal(grow.wouldClampCount, 0);

  const emptyShrink = analyzeSheetHeightShrink([], [], 4, 1);
  assert.equal(emptyShrink.isShrink, true);
  assert.equal(emptyShrink.affectedCount, 0);
  assert.equal(emptyShrink.wouldClampCount, 0);

  const riskyShrink = analyzeSheetHeightShrink([stroke], [note], 4, 1);
  assert.equal(riskyShrink.isShrink, true);
  assert.equal(riskyShrink.ratio, 4);
  assert.equal(riskyShrink.affectedCount, 2);
  assert.equal(riskyShrink.wouldClampCount, 2);
});

test('splitOversizedStroke splits long freehand strokes with 1-point overlap and leaves shapes intact', () => {
  const longPoints = Array.from({ length: 2500 }, (_, i) => ({
    x: i / 2500,
    y: 0.25 + (i % 5) * 0.01,
    p: 0.6,
  }));
  const freehand = {
    id: 'long_stroke',
    tool: 'pen' as const,
    color: '#1B1917',
    width: 3,
    opacity: 1,
    points: longPoints,
    createdAt: 100,
  };

  const parts = splitOversizedStroke(freehand, 2000);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].points.length, 2000);
  assert.equal(parts[1].points.length, 501);
  assert.deepEqual(parts[0].points[1999], parts[1].points[0]);
  assert.notEqual(parts[0].id, parts[1].id);

  // sanitizeStrokes keeps both segments rather than dropping points beyond 2000
  const sanitized = sanitizeStrokes([freehand]);
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].points.length, 2000);
  assert.equal(sanitized[1].points.length, 501);

  // shape strokes remain untouched
  const shapeStroke = { ...freehand, id: 'shape_1', shape: 'line' as const };
  assert.equal(splitOversizedStroke(shapeStroke, 2000).length, 1);

  // estimatePayloadBytes accounts for multi-byte UTF-8 text accurately
  const asciiBytes = estimatePayloadBytes({ text: 'abc' });
  const arabicBytes = estimatePayloadBytes({ text: 'مرحبا' });
  assert.ok(arabicBytes > asciiBytes);
});

test('computeClampedPopoverPosition keeps popovers on screen at desktop, narrow, and short viewports', () => {
  // Desktop below anchor
  const desktop = computeClampedPopoverPosition({
    anchorTop: 100,
    anchorBottom: 132,
    anchorLeft: 400,
    anchorRight: 432,
    preferredWidth: 280,
    preferredHeight: 300,
    viewportWidth: 1280,
    viewportHeight: 800,
    align: 'left',
  });
  assert.equal(desktop.left, 400);
  assert.equal(desktop.top, 140);
  assert.ok(desktop.maxHeight >= 300);

  // Narrow viewport clamps right edge and shrinks width if needed
  const narrow = computeClampedPopoverPosition({
    anchorTop: 80,
    anchorBottom: 112,
    anchorLeft: 320,
    anchorRight: 356,
    preferredWidth: 320,
    preferredHeight: 280,
    viewportWidth: 375,
    viewportHeight: 812,
    align: 'right',
  });
  assert.ok(narrow.left >= 12);
  assert.ok(narrow.left + narrow.width <= 375 - 12);

  // Anchor near bottom flips above when more room exists above
  const flipped = computeClampedPopoverPosition({
    anchorTop: 680,
    anchorBottom: 712,
    anchorLeft: 200,
    anchorRight: 240,
    preferredWidth: 260,
    preferredHeight: 320,
    viewportWidth: 1280,
    viewportHeight: 740,
    align: 'left',
  });
  assert.ok(flipped.top >= 12);
  assert.ok(flipped.top < 680);
  assert.ok(flipped.top + flipped.maxHeight <= 680);

  // Short viewport constrains maxHeight inside safe margins
  const shortVp = computeClampedPopoverPosition({
    anchorTop: 200,
    anchorBottom: 232,
    anchorLeft: 100,
    anchorRight: 140,
    preferredWidth: 260,
    preferredHeight: 460,
    viewportWidth: 390,
    viewportHeight: 420,
    align: 'left',
  });
  assert.ok(shortVp.top >= 12);
  assert.ok(shortVp.top + shortVp.maxHeight <= 420 - 12);
});

test('resolveCalloutDropSide picks the visually matching margin on 0/90/180/270 rotated PDF pages', () => {
  // Canonical point near top-left (x=0.15, y=0.2)
  const pt = { x: 0.15, y: 0.2 };
  const rotations = [0, 90, 180, 270] as const;
  for (const rot of rotations) {
    const displayed = rotatePointNorm(pt, rot);
    const expectedSide = displayed.x < 0.5 ? 'left' : 'right';
    assert.equal(resolveCalloutDropSide(displayed.x), expectedSide);
  }
  // Explicitly confirm 90deg and 180deg flip the canonical side
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.2, y: 0.8 }, 90).x), 'left');
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.2, y: 0.2 }, 90).x), 'right');
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.2, y: 0.2 }, 180).x), 'right');
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.8, y: 0.2 }, 180).x), 'left');
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.2, y: 0.2 }, 270).x), 'left');
  assert.equal(resolveCalloutDropSide(rotatePointNorm({ x: 0.2, y: 0.8 }, 270).x), 'right');
  // Boundary & non-finite safety
  assert.equal(resolveCalloutDropSide(0.499), 'left');
  assert.equal(resolveCalloutDropSide(0.5), 'right');
  assert.equal(resolveCalloutDropSide(Number.NaN), 'right');
});

test('touch placement gating via isCleanSingleTap blocks drags, multi-touch, and pinch cooldown', () => {
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 120,
      endX: 103,
      endY: 124,
      multiTouchOccurred: false,
      now: 1000,
      pinchCooldownUntil: 500,
    }),
    true
  );
  // Drag beyond slop blocked
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 120,
      endX: 140,
      endY: 120,
      multiTouchOccurred: false,
      now: 1000,
      pinchCooldownUntil: 500,
    }),
    false
  );
  // Multi-touch pinch gesture blocked
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 120,
      endX: 100,
      endY: 120,
      multiTouchOccurred: true,
      now: 1000,
      pinchCooldownUntil: 500,
    }),
    false
  );
  // Inside post-pinch cooldown blocked
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 120,
      endX: 100,
      endY: 120,
      multiTouchOccurred: false,
      now: 1000,
      pinchCooldownUntil: 1200,
    }),
    false
  );
});


