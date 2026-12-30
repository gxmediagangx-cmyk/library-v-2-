import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContinuousLayout,
  clampSplitRatio,
  clampZoom,
  computeBlankSheetDimensions,
  computeContentZoomAnchorScroll,
  computeContinuousLayerWidth,
  computeFitPageZoom,
  computeFitWidthZoom,
  computePinchPreviewTransform,
  computePinchTargetZoom,
  computeReadingProgress,
  computeSplitDragRatio,
  computeSplitFitZoom,
  computeTouchDistance,
  computeTouchMidpoint,
  computeVisibleContinuousRange,
  computeWheelZoomDelta,
  computeZoomAnchorScroll,
  createJumpHistory,
  EXPANDED_SPLIT_RATIO,
  findActiveContinuousPage,
  getSpreadPages,
  getSplitMinBounds,
  getTintFilter,
  isCleanSingleTap,
  normalizeRotation,
  pushJumpHistory,
  resolveContinuousScrollTarget,
  resolveSplitLayout,
  rotatePointNorm,
  stepInertiaVelocity,
  stepPageByMode,
  stepZoom,
  unrotatePointNorm,
} from './readerView';

test('clampZoom and stepZoom respect Acrobat range and fine stepping', () => {
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(clampZoom(9), 4.0);
  assert.equal(clampZoom(1.234), 1.23);
  assert.equal(stepZoom(1.0, 'in'), 1.15);
  assert.equal(stepZoom(2.0, 'in'), 2.25);
  assert.equal(stepZoom(3.0, 'out'), 2.5);
});

test('normalizeRotation wraps negative and overflow angles cleanly', () => {
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(90), 90);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
});

test('computeFitWidthZoom and computeFitPageZoom adapt to single and spread views', () => {
  const singleW = computeFitWidthZoom(848, 600, 'single', 48);
  assert.ok(Math.abs(singleW - 1.33) < 0.02);

  const spreadW = computeFitWidthZoom(1268, 600, 'spread', 48, 20);
  assert.ok(Math.abs(spreadW - 1.0) < 0.02);

  const fitPage = computeFitPageZoom(1200, 748, 600, 800, 'single', 48);
  assert.ok(Math.abs(fitPage - 0.88) < 0.02);
});

test('getSpreadPages and stepPageByMode respect cover offset accurately', () => {
  assert.deepEqual(getSpreadPages(1, 10, true), [1]);
  assert.deepEqual(getSpreadPages(2, 10, true), [2, 3]);
  assert.deepEqual(getSpreadPages(3, 10, true), [2, 3]);
  assert.deepEqual(getSpreadPages(10, 10, true), [10]);

  assert.deepEqual(getSpreadPages(1, 10, false), [1, 2]);
  assert.deepEqual(getSpreadPages(2, 10, false), [1, 2]);
  assert.deepEqual(getSpreadPages(9, 10, false), [9, 10]);

  assert.equal(stepPageByMode(1, 10, 'next', 'spread', true), 2);
  assert.equal(stepPageByMode(2, 10, 'next', 'spread', true), 4);
  assert.equal(stepPageByMode(4, 10, 'prev', 'spread', true), 3);
});

test('computeZoomAnchorScroll keeps the hovered point stationary across zoom', () => {
  const res = computeZoomAnchorScroll({
    prevScrollLeft: 100,
    prevScrollTop: 200,
    prevZoom: 1,
    nextZoom: 2,
    anchorX: 300,
    anchorY: 150,
  });
  // Content point was (400, 350); at 2x it moves to (800, 700), minus anchor -> (500, 550)
  assert.equal(res.scrollLeft, 500);
  assert.equal(res.scrollTop, 550);
});

test('computeContentZoomAnchorScroll prevents X/Y drift when crossing centered-to-overflowing width', () => {
  // Viewport = 768px wide, padding = 24px. At 1x, 612px page sits centered at x=78, y=24.
  // Hover left edge of page at anchorX = 170 (uX = 170 - 78 = 92), anchorY = 222 (uY = 198).
  // After zooming to 2.95x, layer grows to 1805px wide -> mx-auto collapses -> contentOriginX = 24px.
  const leftRes = computeContentZoomAnchorScroll({
    contentOriginX: 24,
    contentOriginY: 24,
    unscaledPointX: 92,
    unscaledPointY: 198,
    nextZoom: 2.95,
    anchorX: 170,
    anchorY: 222,
    maxScrollLeft: 1085,
    maxScrollTop: 1500,
  });
  // Resulting screen X = contentOriginX - scrollLeft + uX * 2.95 must equal anchorX (170 +/- 1px)
  const resultingScreenXLeft = 24 - leftRes.scrollLeft + 92 * 2.95;
  const resultingScreenYLeft = 24 - leftRes.scrollTop + 198 * 2.95;
  assert.ok(Math.abs(resultingScreenXLeft - 170) <= 1);
  assert.ok(Math.abs(resultingScreenYLeft - 222) <= 1);

  // Hover right edge of centered page at anchorX = 632 (uX = 632 - 78 = 554)
  const rightRes = computeContentZoomAnchorScroll({
    contentOriginX: 24,
    contentOriginY: 24,
    unscaledPointX: 554,
    unscaledPointY: 198,
    nextZoom: 2.95,
    anchorX: 632,
    anchorY: 222,
    maxScrollLeft: 1085,
    maxScrollTop: 1500,
  });
  const resultingScreenXRight = 24 - rightRes.scrollLeft + 554 * 2.95;
  assert.ok(Math.abs(resultingScreenXRight - 632) <= 1);

  // Zooming back out from overflowing (maxScrollLeft=0 when centered again) clamps cleanly to 0
  const zoomOutRes = computeContentZoomAnchorScroll({
    contentOriginX: 78,
    contentOriginY: 24,
    unscaledPointX: 300,
    unscaledPointY: 200,
    nextZoom: 1.0,
    anchorX: 400,
    anchorY: 224,
    maxScrollLeft: 0,
    maxScrollTop: 500,
  });
  assert.equal(zoomOutRes.scrollLeft, 0);
  assert.equal(zoomOutRes.scrollTop, 0);
});

test('computePinchPreviewTransform tracks scale and simultaneous two-finger pan offset', () => {
  const preview = computePinchPreviewTransform({
    startMidX: 200,
    startMidY: 300,
    curMidX: 245,
    curMidY: 260,
    startZoom: 1.2,
    nextZoom: 2.4,
  });
  assert.equal(preview.scale, 2);
  assert.equal(preview.panDx, 45);
  assert.equal(preview.panDy, -40);
});

test('computeContinuousLayerWidth expands for open left/right margin panels without clipping', () => {
  assert.equal(
    computeContinuousLayerWidth({
      layoutMaxWidth: 612,
      activePageWidth: 612,
    }),
    612
  );
  assert.equal(
    computeContinuousLayerWidth({
      layoutMaxWidth: 612,
      activePageWidth: 612,
      leftMarginWidth: 320,
      rowGapPx: 16,
    }),
    948
  );
  assert.equal(
    computeContinuousLayerWidth({
      layoutMaxWidth: 800,
      activePageWidth: 612,
      leftMarginWidth: 320,
      rightMarginWidth: 320,
      rowGapPx: 16,
    }),
    1284
  );
});

test('resolveContinuousScrollTarget accounts for top padding and clamps page bounds', () => {
  const layout = buildContinuousLayout({
    pageCount: 10,
    zoom: 1,
    defaultWidth: 600,
    defaultHeight: 800,
    gapPx: 24,
  });
  assert.equal(resolveContinuousScrollTarget({ layout, targetPage: 1, paddingTopPx: 24 }), 0);
  assert.equal(resolveContinuousScrollTarget({ layout, targetPage: 2, paddingTopPx: 24 }), 848);
  assert.equal(resolveContinuousScrollTarget({ layout, targetPage: 99, paddingTopPx: 24 }), 24 + layout.offsets[9]);
  assert.equal(layout.exceedsSafeBrowserHeight, false);
});

test('pushJumpHistory deduplicates and truncates forward stack on new jumps', () => {
  let h = createJumpHistory(1);
  h = pushJumpHistory(h, 45);
  h = pushJumpHistory(h, 45);
  h = pushJumpHistory(h, 120);
  assert.deepEqual(h.stack, [1, 45, 120]);
  assert.equal(h.index, 2);

  // Navigate back to 45 then jump to 88 -> clears 120
  h = { ...h, index: 1 };
  h = pushJumpHistory(h, 88);
  assert.deepEqual(h.stack, [1, 45, 88]);
  assert.equal(h.index, 2);
});

test('rotatePointNorm and unrotatePointNorm round-trip cleanly across all angles', () => {
  const pt = { x: 0.23, y: 0.67, p: 0.5 };
  for (const deg of [0, 90, 180, 270] as const) {
    const r = rotatePointNorm(pt, deg);
    const back = unrotatePointNorm(r, deg);
    assert.ok(Math.abs(back.x - pt.x) < 1e-9);
    assert.ok(Math.abs(back.y - pt.y) < 1e-9);
    assert.equal(back.p, pt.p);
  }
});

test('reading progress, tint filter, and inertia decay behave cleanly', () => {
  assert.equal(computeReadingProgress(1, 101), 0);
  assert.equal(computeReadingProgress(51, 101), 50);
  assert.equal(computeReadingProgress(101, 101), 100);
  assert.equal(getTintFilter('day'), 'none');
  assert.ok(getTintFilter('sepia').includes('sepia'));
  assert.ok(getTintFilter('night').includes('invert'));

  const decayed = stepInertiaVelocity(1.0, 0.5, 16);
  assert.ok(decayed.vx < 1.0 && decayed.vx > 0);
  assert.equal(decayed.stopped, false);

  const tiny = stepInertiaVelocity(0.01, 0.01, 16);
  assert.equal(tiny.stopped, true);
  assert.equal(tiny.vx, 0);
  assert.equal(tiny.vy, 0);
});

test('pinch-to-zoom and trackpad wheel zoom helpers scale smoothly and stay clamped', () => {
  assert.equal(computeTouchDistance({ x: 0, y: 0 }, { x: 30, y: 40 }), 50);
  assert.deepEqual(computeTouchMidpoint({ x: 100, y: 200 }, { x: 300, y: 400 }), {
    x: 200,
    y: 300,
  });

  // 2x pinch spread doubles zoom; extreme spread clamps to MAX_ZOOM (4.0)
  assert.equal(computePinchTargetZoom(1.0, 100, 200), 2.0);
  assert.equal(computePinchTargetZoom(1.5, 100, 50), 0.75);
  assert.equal(computePinchTargetZoom(2.0, 50, 500), 4.0);
  assert.equal(computePinchTargetZoom(1.0, 200, 10), 0.5);
  assert.equal(computePinchTargetZoom(1.25, 0, 100), 1.25);

  // Negative wheel deltaY zooms in, positive zooms out, zero is unchanged
  assert.ok(computeWheelZoomDelta(1.0, -40) > 1.0);
  assert.ok(computeWheelZoomDelta(1.0, 40) < 1.0);
  assert.equal(computeWheelZoomDelta(1.5, 0), 1.5);
});

test('isCleanSingleTap rejects drags, multi-touch pinches, and post-pinch cooldown taps', () => {
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 100,
      endX: 104,
      endY: 103,
      multiTouchOccurred: false,
      now: 1000,
      pinchCooldownUntil: 900,
    }),
    true
  );
  // Drag beyond default 8px slop
  assert.equal(
    isCleanSingleTap({ startX: 100, startY: 100, endX: 112, endY: 100 }),
    false
  );
  // Multi-touch involvement
  assert.equal(
    isCleanSingleTap({ startX: 100, startY: 100, endX: 100, endY: 100, multiTouchOccurred: true }),
    false
  );
  // Inside post-pinch cooldown
  assert.equal(
    isCleanSingleTap({
      startX: 100,
      startY: 100,
      endX: 100,
      endY: 100,
      now: 1000,
      pinchCooldownUntil: 1200,
    }),
    false
  );
});

test('computeBlankSheetDimensions scales across 50%-400% while preserving aspect ratio', () => {
  const at100 = computeBlankSheetDimensions(612, 2, 1);
  assert.equal(at100.baseWidth, 612);
  assert.equal(at100.baseHeight, 1224);
  assert.equal(at100.scaledWidth, 612);
  assert.equal(at100.scaledHeight, 1224);
  assert.equal(at100.fitPageHeight, 612);

  const at200 = computeBlankSheetDimensions(612, 2, 2);
  assert.equal(at200.scaledWidth, 1224);
  assert.equal(at200.scaledHeight, 2448);

  const clampedLow = computeBlankSheetDimensions(612, 1.5, 0.1);
  assert.equal(clampedLow.scaledWidth, 306);
  const clampedHigh = computeBlankSheetDimensions(612, 1.5, 9);
  assert.equal(clampedHigh.scaledWidth, 2448);

  // Respects lower and upper baseWidth bounds for tiny/giant PDF pages
  assert.equal(computeBlankSheetDimensions(200, 1.5, 1).baseWidth, 540);
  assert.equal(computeBlankSheetDimensions(1800, 1.5, 1).baseWidth, 920);
});

test('buildContinuousLayout handles 2,000 pages, cached sizes, zoom, and 90/270 rotations', () => {
  const layout = buildContinuousLayout({
    pageCount: 2000,
    zoom: 1,
    defaultWidth: 600,
    defaultHeight: 800,
    gapPx: 24,
    pageSizes: {
      2: { width: 600, height: 1000 },
    },
    getRotation: (p) => (p === 3 ? 90 : 0),
  });
  assert.equal(layout.pageCount, 2000);
  assert.equal(layout.offsets[0], 0);
  assert.equal(layout.heights[0], 800);
  assert.equal(layout.offsets[1], 824);
  assert.equal(layout.heights[1], 1000);
  assert.equal(layout.offsets[2], 1848);
  assert.equal(layout.widths[2], 800);
  assert.equal(layout.heights[2], 600);
  assert.equal(layout.maxWidth, 800);
  assert.ok(layout.totalHeight > 1_500_000);
});

test('computeVisibleContinuousRange and findActiveContinuousPage work across full 2,000-page book', () => {
  const layout = buildContinuousLayout({
    pageCount: 2000,
    zoom: 1,
    defaultWidth: 600,
    defaultHeight: 800,
    gapPx: 24,
  });

  const topRange = computeVisibleContinuousRange({
    layout,
    scrollTop: 0,
    viewportHeight: 800,
    overscanPx: 400,
    maxMountedPages: 10,
  });
  assert.equal(topRange.startPage, 1);
  assert.ok(topRange.endPage >= 2 && topRange.pages.length <= 10);

  const targetOffset = layout.offsets[1499];
  const deepRange = computeVisibleContinuousRange({
    layout,
    scrollTop: targetOffset,
    viewportHeight: 900,
    overscanPx: 800,
    maxMountedPages: 8,
  });
  assert.ok(deepRange.pages.includes(1500));
  assert.ok(deepRange.pages.length <= 8);
  assert.equal(findActiveContinuousPage(layout, targetOffset, 900), 1500);

  const bottomRange = computeVisibleContinuousRange({
    layout,
    scrollTop: layout.totalHeight - 800,
    viewportHeight: 800,
    overscanPx: 400,
    maxMountedPages: 10,
  });
  assert.equal(bottomRange.endPage, 2000);
  assert.equal(findActiveContinuousPage(layout, layout.totalHeight - 800, 800), 2000);
});

test('resolveSplitLayout switches cleanly between side-by-side and stacked portrait', () => {
  assert.equal(resolveSplitLayout('auto', 1440, 800), 'horizontal');
  assert.equal(resolveSplitLayout('auto', 768, 960), 'vertical');
  assert.equal(resolveSplitLayout('auto', 390, 760), 'vertical');
  assert.equal(resolveSplitLayout('auto', 1000, 1250), 'vertical');
  assert.equal(resolveSplitLayout('horizontal', 390, 760), 'horizontal');
  assert.equal(resolveSplitLayout('vertical', 1440, 800), 'vertical');
});

test('clampSplitRatio and computeSplitDragRatio prevent collapsing panes and eliminate expand snap jumps', () => {
  const boundsH = getSplitMinBounds('horizontal', 1200);
  assert.equal(boundsH.minPrimaryPx, 280);
  assert.equal(boundsH.minSecondaryPx, 280);

  assert.equal(clampSplitRatio(0.05, 1200, boundsH.minPrimaryPx, boundsH.minSecondaryPx, 10), Math.round((280 / 1190) * 1000) / 1000);
  assert.equal(clampSplitRatio(0.99, 1200, boundsH.minPrimaryPx, boundsH.minSecondaryPx, 10), Math.round((1 - 280 / 1190) * 1000) / 1000);

  const clampedExpandedRatio = clampSplitRatio(
    EXPANDED_SPLIT_RATIO,
    1200,
    boundsH.minPrimaryPx,
    boundsH.minSecondaryPx,
    10
  );
  const expandedPx = Math.round(1190 * clampedExpandedRatio);
  const nextRatio = computeSplitDragRatio({
    startClientPos: 200,
    curClientPos: 210,
    startSheetPx: expandedPx,
    containerSize: 1200,
    minPrimaryPx: boundsH.minPrimaryPx,
    minSecondaryPx: boundsH.minSecondaryPx,
    dividerPx: 10,
  });
  assert.ok(Math.abs(nextRatio * 1190 - (expandedPx - 10)) <= 2);
});

test('computeSplitFitZoom uses canonical sheet width independent of split heightScale', () => {
  const fit500 = computeSplitFitZoom(500, 612, 32);
  const fit900 = computeSplitFitZoom(900, 612, 32);
  assert.ok(fit500 < fit900);
  assert.equal(fit500, computeFitWidthZoom(500, 612, 'single', 32));
  assert.equal(fit900, computeFitWidthZoom(900, 612, 'single', 32));
});
