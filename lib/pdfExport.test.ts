import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  buildAnnotatedPdfFilename,
  buildCompanionPdfFilename,
  collectCompanionSheetsForPage,
  collectHighlightDigestItems,
  computeCanvasTextNoteLayout,
  computePdfOverlayPlacement,
  groupSolvingSheetsByPage,
  normalizePdfRotationDeg,
  pageHasAnyAnnotations,
  pageHasPdfOverlayAnnotations,
  resolveExportPageRange,
  resolvePageExportRotation,
  splitPageNoteIntoChunks,
  transformStrokeForRotation,
  wrapCanvasTextLines,
} from './pdfExport';
import type { PageAnnotationDoc, SolvingSheetRecord, StrokeAnnotation, TextAnnotation } from './types';

function makeEmptyPageDoc(pageNumber = 1): PageAnnotationDoc {
  return {
    id: `book1__p${pageNumber}`,
    bookId: 'book1',
    pageNumber,
    strokes: [],
    textNotes: [],
    pageNote: '',
    updatedAt: 1000,
  };
}

test('buildAnnotatedPdfFilename sanitizes unsafe characters and avoids double .pdf suffix', () => {
  assert.equal(buildAnnotatedPdfFilename('Calculus Vol. 1.pdf'), 'Calculus Vol. 1 (Annotated).pdf');
  assert.equal(buildAnnotatedPdfFilename('Physics: Ch/3*Notes?'), 'Physics Ch 3 Notes (Annotated).pdf');
  assert.equal(buildAnnotatedPdfFilename('   '), 'Study Volume (Annotated).pdf');
  assert.equal(buildAnnotatedPdfFilename('الرياضيات للمرحلة الثانوية'), 'الرياضيات للمرحلة الثانوية (Annotated).pdf');
});

test('normalizePdfRotationDeg normalizes positive, negative, and unaligned angles', () => {
  assert.equal(normalizePdfRotationDeg(0), 0);
  assert.equal(normalizePdfRotationDeg(90), 90);
  assert.equal(normalizePdfRotationDeg(-90), 270);
  assert.equal(normalizePdfRotationDeg(450), 90);
  assert.equal(normalizePdfRotationDeg(180), 180);
});

test('computePdfOverlayPlacement accurately handles 0, 90, 180, and 270 rotated PDF pages with CropBox offset', async () => {
  const box = { x: 20, y: 30, width: 600, height: 800 };

  const p0 = computePdfOverlayPlacement(box, 0);
  assert.deepEqual(p0, {
    x: 20,
    y: 30,
    width: 600,
    height: 800,
    rotateDeg: 0,
    visualWidth: 600,
    visualHeight: 800,
  });

  const p90 = computePdfOverlayPlacement(box, 90);
  assert.equal(p90.visualWidth, 800);
  assert.equal(p90.visualHeight, 600);
  assert.equal(p90.x, 620);
  assert.equal(p90.y, 30);
  assert.equal(p90.rotateDeg, 90);

  const p180 = computePdfOverlayPlacement(box, 180);
  assert.equal(p180.x, 620);
  assert.equal(p180.y, 830);
  assert.equal(p180.rotateDeg, 180);

  const p270 = computePdfOverlayPlacement(box, 270);
  assert.equal(p270.visualWidth, 800);
  assert.equal(p270.visualHeight, 600);
  assert.equal(p270.x, 20);
  assert.equal(p270.y, 830);
  assert.equal(p270.rotateDeg, 270);

  // Also smoke-test creating and saving a PDF with pdf-lib using all 4 rotations
  const pdf = await PDFDocument.create();
  const pngBytes = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    )
  );
  const embedded = await pdf.embedPng(pngBytes);
  for (const rot of [0, 90, 180, 270] as const) {
    const page = pdf.addPage([612, 792]);
    page.setRotation(degrees(rot));
    const place = computePdfOverlayPlacement(page.getCropBox() || page.getMediaBox(), page.getRotation().angle);
    page.drawImage(embedded, {
      x: place.x,
      y: place.y,
      width: place.width,
      height: place.height,
      rotate: degrees(place.rotateDeg),
    });
  }
  const saved = await pdf.save();
  assert.ok(saved.length > 200);
});

test('pageHasAnyAnnotations and collectCompanionSheetsForPage include all study spaces accurately', () => {
  const emptyDoc = makeEmptyPageDoc(4);
  assert.equal(pageHasPdfOverlayAnnotations(emptyDoc), false);
  assert.equal(pageHasAnyAnnotations(emptyDoc), false);
  assert.equal(collectCompanionSheetsForPage(emptyDoc).length, 0);

  const richDoc: PageAnnotationDoc = {
    ...makeEmptyPageDoc(7),
    pageNote: 'Key formula for Q3',
    margins: {
      left: {
        enabled: true,
        width: 320,
        paperStyle: 'lined',
        strokes: [
          {
            id: 's1',
            tool: 'pen',
            color: '#1B1917',
            width: 3,
            opacity: 1,
            points: [
              { x: 0.1, y: 0.1 },
              { x: 0.4, y: 0.2 },
            ],
            createdAt: 1,
          },
        ],
        textNotes: [],
      },
      right: {
        enabled: true,
        width: 320,
        paperStyle: 'grid',
        strokes: [],
        textNotes: [], // empty right margin should NOT create blank extra PDF page
      },
    },
    stickySheets: [
      {
        id: 'stk1',
        x: 0.3,
        y: 0.4,
        label: 'Proof detail',
        color: '#8C6D3F',
        paperStyle: 'dotted',
        width: 340,
        height: 300,
        collapsed: false,
        strokes: [],
        textNotes: [
          {
            id: 't1',
            x: 0.1,
            y: 0.1,
            width: 0.6,
            text: 'Step 1: differentiate both sides',
            color: '#1B1917',
            fontSize: 18,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    scratchpad: {
      paperStyle: 'grid',
      strokes: [],
      textNotes: [],
      updatedAt: 1,
      sheets: [
        {
          id: 'q1',
          title: 'Q1',
          paperStyle: 'grid',
          heightScale: 3,
          strokes: [
            {
              id: 'sp1',
              tool: 'pen',
              color: '#1E3A5F',
              width: 3,
              opacity: 1,
              points: [{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.25 }],
              createdAt: 1,
            },
          ],
          textNotes: [],
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'q2',
          title: 'Q2',
          paperStyle: 'grid',
          heightScale: 2,
          strokes: [],
          textNotes: [], // empty Q2 skipped
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    },
  };

  assert.equal(pageHasPdfOverlayAnnotations(richDoc), true); // sticky pin sits on page 7
  assert.equal(pageHasAnyAnnotations(richDoc), true);

  const companions = collectCompanionSheetsForPage(richDoc);
  assert.equal(companions.length, 4);
  assert.deepEqual(
    companions.map((c) => `${c.kind}:${c.title}`),
    [
      'margin-left:Left Study Margin',
      'sticky:Proof detail',
      'scratchpad:Q1',
      'page-note:Page Summary Notes',
    ]
  );
  assert.equal(companions[2].heightScale, 3);
});

test('wrapCanvasTextLines wraps paragraphs, long words, Unicode, and empty lines cleanly', () => {
  const measure = (s: string) => s.length * 10;
  const lines = wrapCanvasTextLines('First line words here\n\nSupercalifragilisticexpialidocious\nملاحظة مهمة 📝', 100, measure);
  assert.equal(lines[0], 'First line');
  assert.equal(lines[1], 'words here');
  assert.equal(lines[2], '');
  assert.ok(lines.length >= 6);
  assert.ok(lines.every((l) => measure(l) <= 100 || l.length <= 1));
});

test('buildAnnotatedPdfFilename and buildCompanionPdfFilename match all 4 layout modes', () => {
  assert.equal(buildAnnotatedPdfFilename('Linear Algebra', 'interleaved'), 'Linear Algebra (Annotated).pdf');
  assert.equal(buildAnnotatedPdfFilename('Linear Algebra', 'separate'), 'Linear Algebra (Annotated).pdf');
  assert.equal(buildAnnotatedPdfFilename('Linear Algebra', 'notes-only'), 'Linear Algebra — Study Notes.pdf');
  assert.equal(buildAnnotatedPdfFilename('Linear Algebra', 'appendix'), 'Linear Algebra (Book + Appendix).pdf');
  assert.equal(buildCompanionPdfFilename('Linear Algebra.pdf'), 'Linear Algebra — Study Notes.pdf');
});

test('resolveExportPageRange clamps bounds and formats summaries safely', () => {
  assert.deepEqual(resolveExportPageRange('full', 42), {
    start: 1,
    end: 42,
    summary: 'All 42 pages',
  });
  assert.deepEqual(resolveExportPageRange('annotated-only', 42), {
    start: 1,
    end: 42,
    summary: 'Annotated pages only',
  });
  assert.deepEqual(resolveExportPageRange('range', 42, 12, 28), {
    start: 12,
    end: 28,
    summary: 'Pages 12–28',
  });
  assert.deepEqual(resolveExportPageRange('range', 42, 50, 20), {
    start: 42,
    end: 42,
    summary: 'Page 42',
  });
  assert.deepEqual(resolveExportPageRange('range', 10, -5, 99), {
    start: 1,
    end: 10,
    summary: 'Pages 1–10',
  });
});

test('collectCompanionSheetsForPage merges unified solving sheets, skips archived, and respects toggles', () => {
  const doc = makeEmptyPageDoc(9);
  doc.pageNote = 'Summary note';
  const unified: SolvingSheetRecord[] = [
    {
      id: 'sheet_active_1',
      bookId: 'book1',
      pageNumber: 9,
      title: 'Derivation 1',
      paperStyle: 'grid',
      heightScale: 2,
      order: 0,
      sourceKind: 'unified',
      strokes: [
        {
          id: 'u1',
          tool: 'pen',
          color: '#1F3F36',
          width: 3,
          opacity: 1,
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.2, y: 0.2 },
          ],
          createdAt: 10,
        },
      ],
      textNotes: [],
      createdAt: 10,
      updatedAt: 20,
    },
    {
      id: 'sheet_archived',
      bookId: 'book1',
      pageNumber: 9,
      title: 'Old draft',
      paperStyle: 'lined',
      heightScale: 1,
      order: 1,
      sourceKind: 'unified',
      archived: true,
      strokes: [
        {
          id: 'u2',
          tool: 'pen',
          color: '#1F3F36',
          width: 3,
          opacity: 1,
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.3, y: 0.3 },
          ],
          createdAt: 10,
        },
      ],
      textNotes: [],
      createdAt: 10,
      updatedAt: 20,
    },
  ];

  const grouped = groupSolvingSheetsByPage(unified);
  assert.equal(grouped.get(9)?.length, 2);

  const allCompanions = collectCompanionSheetsForPage(doc, unified);
  assert.deepEqual(
    allCompanions.map((c) => `${c.kind}:${c.title}`),
    ['solving-sheet:Derivation 1', 'page-note:Page Summary Notes']
  );

  const sheetsOnly = collectCompanionSheetsForPage(doc, unified, { includePageNotes: false });
  assert.equal(sheetsOnly.length, 1);
  assert.equal(sheetsOnly[0].title, 'Derivation 1');

  const noSolving = collectCompanionSheetsForPage(doc, unified, { includeSolvingSheets: false });
  assert.equal(noSolving.length, 1);
  assert.equal(noSolving[0].kind, 'page-note');

  // Even without a PageAnnotationDoc, a unified solving sheet counts as annotated
  assert.equal(pageHasAnyAnnotations(undefined, unified), true);
  assert.equal(pageHasAnyAnnotations(undefined, unified, { includeSolvingSheets: false }), false);
});

test('collectHighlightDigestItems extracts quotes, comments, and tags sorted by page within range', () => {
  const p5 = makeEmptyPageDoc(5);
  p5.strokes.push({
    id: 'h1',
    tool: 'highlighter',
    color: '#F4D35E',
    width: 18,
    opacity: 0.35,
    points: [],
    quote: 'Energy is conserved in an isolated system.',
    comment: 'Key exam definition',
    highlightTag: 'exam',
    createdAt: 200,
  });
  p5.strokes.push({
    id: 'h_plain',
    tool: 'highlighter',
    color: '#F4D35E',
    width: 18,
    opacity: 0.35,
    points: [],
    createdAt: 100,
  });

  const p2 = makeEmptyPageDoc(2);
  p2.strokes.push({
    id: 'h2',
    tool: 'highlighter',
    color: '#88C9A1',
    width: 18,
    opacity: 0.35,
    points: [],
    comment: 'Double check this proof step',
    createdAt: 50,
  });

  const p20 = makeEmptyPageDoc(20);
  p20.strokes.push({
    id: 'h3',
    tool: 'highlighter',
    color: '#F2A6A6',
    width: 18,
    opacity: 0.35,
    points: [],
    quote: 'Outside range quote',
    createdAt: 300,
  });

  const items = collectHighlightDigestItems([p5, p2, p20], { start: 1, end: 10 });
  assert.equal(items.length, 2);
  assert.equal(items[0].pageNumber, 2);
  assert.equal(items[0].comment, 'Double check this proof step');
  assert.equal(items[1].pageNumber, 5);
  assert.equal(items[1].highlightTag, 'exam');
  assert.equal(items[1].quote, 'Energy is conserved in an isolated system.');
});

test('resolvePageExportRotation and transformStrokeForRotation align rotated annotations accurately', () => {
  const book = {
    globalRotation: 90 as const,
    pageRotations: { 2: 0 as const, 3: 270 as const },
  };
  assert.equal(resolvePageExportRotation(book, 1), 90);
  assert.equal(resolvePageExportRotation(book, 2), 0); // explicit 0 overrides global 90
  assert.equal(resolvePageExportRotation(book, 3), 270);

  const stroke = {
    id: 'rot_s1',
    tool: 'highlighter' as const,
    color: '#F4D35E',
    width: 18,
    opacity: 0.35,
    points: [{ x: 0.2, y: 0.3, p: 0.7 }],
    rects: [{ x: 0.2, y: 0.3, w: 0.4, h: 0.1 }],
    createdAt: 1,
  };

  // 0 deg returns identical object
  assert.equal(transformStrokeForRotation(stroke, 0), stroke);

  // 90 deg CW rotates points (x'=1-y, y'=x), preserves pressure, and rotates rects
  const r90 = transformStrokeForRotation(stroke, 90);
  assert.ok(Math.abs(r90.points[0].x - 0.7) < 1e-6);
  assert.ok(Math.abs(r90.points[0].y - 0.2) < 1e-6);
  assert.equal(r90.points[0].p, 0.7);
  assert.ok(r90.rects);
  assert.ok(Math.abs(r90.rects[0].x - 0.6) < 1e-6);
  assert.ok(Math.abs(r90.rects[0].y - 0.2) < 1e-6);
  assert.ok(Math.abs(r90.rects[0].w - 0.1) < 1e-6);
  assert.ok(Math.abs(r90.rects[0].h - 0.4) < 1e-6);

  // 4× 90 deg round-trips cleanly back to original coordinates
  let cur: StrokeAnnotation = stroke;
  for (let i = 0; i < 4; i++) {
    cur = transformStrokeForRotation(cur, 90);
  }
  assert.ok(Math.abs(cur.points[0].x - stroke.points[0].x) < 1e-6);
  assert.ok(Math.abs(cur.points[0].y - stroke.points[0].y) < 1e-6);
  assert.ok(Math.abs(cur.rects![0].x - stroke.rects[0].x) < 1e-6);
  assert.ok(Math.abs(cur.rects![0].y - stroke.rects[0].y) < 1e-6);
});

test('splitPageNoteIntoChunks splits long page notes cleanly across continuation pages without dropping content', () => {
  const shortChunks = splitPageNoteIntoChunks('Short summary note', 1650);
  assert.deepEqual(shortChunks, ['Short summary note']);

  const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: key derivation step and note.`);
  const longText = paragraphs.join('\n');
  const chunks = splitPageNoteIntoChunks(longText, 300);
  assert.ok(chunks.length >= 5);
  assert.ok(chunks.every((c) => c.length > 0 && c.length <= 320));
  const rejoined = chunks.join('\n');
  for (let i = 1; i <= 40; i++) {
    assert.ok(rejoined.includes(`Paragraph ${i}:`), `Missing paragraph ${i}`);
  }
});

test('computeCanvasTextNoteLayout keeps interior notes intact and shifts near-edge notes inside page bounds', () => {
  const approxMeasure = (s: string) => s.length * 7;
  const baseNote: TextAnnotation = {
    id: 'n1',
    text: 'Short note',
    x: 0.2,
    y: 0.2,
    width: 0.25,
    fontSize: 20,
    color: '#1B1917',
    background: 'paper',
    createdAt: 1,
    updatedAt: 1,
  };

  // Interior note stays at original coordinates
  const interior = computeCanvasTextNoteLayout(baseNote, 800, 1000, 0, approxMeasure);
  assert.equal(interior.x, 160);
  assert.equal(interior.y, 200);
  assert.equal(interior.clampedRight, false);
  assert.equal(interior.clampedBottom, false);
  assert.equal(interior.clippedBottom, false);

  // Near-right-edge note shifts left so width never overflows stageWidth - 4
  const rightEdge = computeCanvasTextNoteLayout(
    { ...baseNote, x: 0.9, width: 0.22 },
    600,
    800,
    0,
    approxMeasure
  );
  assert.equal(rightEdge.clampedRight, true);
  assert.ok(rightEdge.x >= 4);
  assert.ok(rightEdge.x + rightEdge.boxW <= 596 + 1e-6);

  // Near-bottom multiline note shifts upward instead of clipping lines off the page
  const multiline = Array.from({ length: 8 }, (_, i) => `Line ${i + 1} summary text`).join('\n');
  const bottomEdge = computeCanvasTextNoteLayout(
    { ...baseNote, x: 0.15, y: 0.9, width: 0.35, text: multiline },
    800,
    1000,
    0,
    approxMeasure
  );
  assert.equal(bottomEdge.clampedBottom, true);
  assert.equal(bottomEdge.clippedBottom, false);
  assert.ok(bottomEdge.y >= 4);
  assert.ok(bottomEdge.y + bottomEdge.boxH <= 996 + 1e-6);
  assert.equal(bottomEdge.maxVisibleLines >= bottomEdge.lines.length, true);

  // Oversized note taller than the entire page caps height and flags clippedBottom
  const hugeText = Array.from({ length: 60 }, (_, i) => `Row ${i + 1}: overflow check`).join('\n');
  const oversized = computeCanvasTextNoteLayout(
    { ...baseNote, x: 0.1, y: 0.1, width: 0.4, text: hugeText },
    600,
    300,
    0,
    approxMeasure
  );
  assert.ok(oversized.y >= 4);
  assert.ok(oversized.y + oversized.boxH <= 296 + 1e-6);
  assert.equal(oversized.clippedBottom, true);
  assert.ok(oversized.maxVisibleLines < oversized.lines.length);

  // Rotated pages (90/180/270) keep note frames inside the display canvas bounds
  for (const rot of [90, 180, 270] as const) {
    const rotated = computeCanvasTextNoteLayout(
      { ...baseNote, x: 0.88, y: 0.88, width: 0.3, text: multiline },
      760,
      980,
      rot,
      approxMeasure
    );
    assert.ok(rotated.x >= 4);
    assert.ok(rotated.y >= 4);
    assert.ok(rotated.x + rotated.boxW <= 756 + 1e-6);
    assert.ok(rotated.y + rotated.boxH <= 976 + 1e-6);
  }
});
