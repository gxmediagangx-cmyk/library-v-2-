'use client';

import React from 'react';
import { buildStrokeSvgPath } from '@/lib/annotationEngine';
import {
  buildSquigglyLinePath,
  buildSquigglyPolylinePath,
  rotateRectNorm,
} from '@/lib/highlighterEngine';
import {
  buildArrowHeadPaths,
  buildPressureRibbonPath,
  getStrokeDashArray,
  hasPressureVariation,
} from '@/lib/inkEngine';
import { rotatePointNorm, type PageRotation } from '@/lib/readerView';
import type { HighlightRect, Point2D, StrokeAnnotation } from '@/lib/types';

interface StrokeLayerProps {
  strokes: StrokeAnnotation[];
  activeStroke?: StrokeAnnotation | null;
  selectedStrokeId?: string | null;
  ghostStrokeIds?: Set<string> | null;
  eraserRegionRect?: HighlightRect | null;
  laserTrails?: Array<{ id: string; points: Point2D[]; opacity: number; width: number }>;
  width: number;
  height: number;
  rotation: PageRotation;
}

function buildStraightSvgPath(pts: Point2D[], width: number, height: number): string {
  if (pts.length === 0) return '';
  let d = `M ${(pts[0].x * width).toFixed(2)} ${(pts[0].y * height).toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${(pts[i].x * width).toFixed(2)} ${(pts[i].y * height).toFixed(2)}`;
  }
  return d;
}

function renderHighlighterStroke(
  s: StrokeAnnotation,
  width: number,
  height: number,
  rotation: PageRotation,
  key: string,
  isSelected: boolean
) {
  const style = s.markupStyle || 'highlight';
  const strokePx = Math.max(1.5, (s.width / 1000) * width);
  const linePx = Math.max(1.5, Math.min(4.5, width / 320));

  // Multi-line snapped rects & Area boxes
  if (s.rects && s.rects.length > 0) {
    const rotRects = s.rects.map((r) => rotateRectNorm(r, rotation));
    const first = rotRects[0];
    return (
      <g key={key}>
        {rotRects.map((r, idx) => {
          const rx = r.x * width;
          const ry = r.y * height;
          const rw = Math.max(1, r.w * width);
          const rh = Math.max(2, r.h * height);

          if (style === 'area') {
            return (
              <rect
                key={idx}
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                rx={3}
                fill={s.color}
                fillOpacity={s.opacity}
                stroke={s.color}
                strokeOpacity={Math.min(1, s.opacity + 0.45)}
                strokeWidth={Math.max(1.5, width / 520)}
                style={{ mixBlendMode: 'multiply' }}
              />
            );
          }

          if (style === 'underline') {
            const uy = ry + rh - 1;
            return (
              <line
                key={idx}
                x1={rx}
                y1={uy}
                x2={rx + rw}
                y2={uy}
                stroke={s.color}
                strokeOpacity={Math.max(0.45, s.opacity)}
                strokeWidth={linePx}
                strokeLinecap="round"
              />
            );
          }

          if (style === 'doubleUnderline') {
            const uy = ry + rh;
            return (
              <g key={idx}>
                <line
                  x1={rx}
                  y1={uy - 3}
                  x2={rx + rw}
                  y2={uy - 3}
                  stroke={s.color}
                  strokeOpacity={Math.max(0.45, s.opacity)}
                  strokeWidth={Math.max(1.2, linePx * 0.72)}
                  strokeLinecap="round"
                />
                <line
                  x1={rx}
                  y1={uy + 1}
                  x2={rx + rw}
                  y2={uy + 1}
                  stroke={s.color}
                  strokeOpacity={Math.max(0.45, s.opacity)}
                  strokeWidth={Math.max(1.2, linePx * 0.72)}
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (style === 'squiggly') {
            return (
              <path
                key={idx}
                d={buildSquigglyLinePath(rx, rx + rw, ry + rh, Math.max(1.6, linePx * 0.9), Math.max(6, linePx * 3.4))}
                fill="none"
                stroke={s.color}
                strokeOpacity={Math.max(0.45, s.opacity)}
                strokeWidth={Math.max(1.3, linePx * 0.78)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          }

          if (style === 'strikethrough') {
            const my = ry + rh * 0.52;
            return (
              <line
                key={idx}
                x1={rx}
                y1={my}
                x2={rx + rw}
                y2={my}
                stroke={s.color}
                strokeOpacity={Math.max(0.45, s.opacity)}
                strokeWidth={linePx}
                strokeLinecap="round"
              />
            );
          }

          // Default translucent highlighter block
          return (
            <rect
              key={idx}
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              rx={2}
              fill={s.color}
              fillOpacity={s.opacity}
              style={{ mixBlendMode: 'multiply' }}
            />
          );
        })}

        {isSelected &&
          rotRects.map((r, idx) => (
            <rect
              key={`sel-${idx}`}
              x={r.x * width - 2}
              y={r.y * height - 2}
              width={Math.max(1, r.w * width) + 4}
              height={Math.max(2, r.h * height) + 4}
              rx={4}
              fill="none"
              stroke="#1F3F36"
              strokeWidth={1.5}
              strokeDasharray="4 2"
            />
          ))}

        {s.comment && first && (
          <circle
            cx={(first.x + first.w) * width}
            cy={first.y * height}
            r={Math.max(3.5, width / 210)}
            fill="#1F3F36"
            stroke="#FAF8F4"
            strokeWidth={1.2}
          />
        )}
      </g>
    );
  }

  // Freehand highlighter / line markup paths
  const pts = rotation === 0 ? s.points : s.points.map((pt) => rotatePointNorm(pt, rotation));
  const pathData =
    s.shape === 'line'
      ? buildStraightSvgPath(pts, width, height)
      : buildStrokeSvgPath(pts, width, height);

  if (style === 'squiggly') {
    return (
      <g key={key}>
        <path
          d={buildSquigglyPolylinePath(pts, width, height, Math.max(1.6, linePx * 0.9), Math.max(6, linePx * 3.4))}
          fill="none"
          stroke={s.color}
          strokeOpacity={Math.max(0.45, s.opacity)}
          strokeWidth={Math.max(1.3, linePx * 0.78)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {isSelected && (
          <path
            d={pathData}
            fill="none"
            stroke="#1F3F36"
            strokeWidth={linePx + 5}
            strokeOpacity={0.3}
            strokeDasharray="4 2"
          />
        )}
      </g>
    );
  }

  if (style === 'doubleUnderline') {
    let offX = 0;
    let offY = 2;
    if (s.points.length >= 2) {
      const p0 = s.points[0];
      const p1 = s.points[s.points.length - 1];
      const dx = (p1.x - p0.x) * width;
      const dy = (p1.y - p0.y) * height;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        offX = (-dy / len) * 2.1;
        offY = (dx / len) * 2.1;
      }
    }
    return (
      <g key={key}>
        <path
          d={pathData}
          fill="none"
          stroke={s.color}
          strokeOpacity={Math.max(0.45, s.opacity)}
          strokeWidth={Math.max(1.2, linePx * 0.72)}
          strokeLinecap="round"
          transform={`translate(${(-offX).toFixed(2)}, ${(-offY).toFixed(2)})`}
        />
        <path
          d={pathData}
          fill="none"
          stroke={s.color}
          strokeOpacity={Math.max(0.45, s.opacity)}
          strokeWidth={Math.max(1.2, linePx * 0.72)}
          strokeLinecap="round"
          transform={`translate(${offX.toFixed(2)}, ${offY.toFixed(2)})`}
        />
      </g>
    );
  }

  if (style === 'underline' || style === 'strikethrough') {
    return (
      <g key={key}>
        <path
          d={pathData}
          fill="none"
          stroke={s.color}
          strokeOpacity={Math.max(0.45, s.opacity)}
          strokeWidth={linePx}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {isSelected && (
          <path
            d={pathData}
            fill="none"
            stroke="#1F3F36"
            strokeWidth={linePx + 6}
            strokeOpacity={0.28}
            strokeDasharray="4 2"
          />
        )}
      </g>
    );
  }

  const last = pts[pts.length - 1];
  return (
    <g key={key}>
      <path
        d={pathData}
        fill="none"
        stroke={s.color}
        strokeOpacity={s.opacity}
        strokeWidth={strokePx}
        strokeLinecap="butt"
        strokeLinejoin="round"
        style={{ mixBlendMode: 'multiply' }}
      />
      {isSelected && (
        <path
          d={pathData}
          fill="none"
          stroke="#1F3F36"
          strokeWidth={strokePx + 4}
          strokeOpacity={0.28}
          strokeDasharray="4 2"
          strokeLinecap="butt"
          strokeLinejoin="round"
        />
      )}
      {s.comment && last && (
        <circle
          cx={last.x * width}
          cy={last.y * height}
          r={Math.max(3.5, width / 210)}
          fill="#1F3F36"
          stroke="#FAF8F4"
          strokeWidth={1.2}
        />
      )}
    </g>
  );
}

function renderSingleStroke(
  s: StrokeAnnotation,
  width: number,
  height: number,
  rotation: PageRotation,
  key: string,
  isSelected = false
) {
  if (s.tool === 'highlighter') {
    return renderHighlighterStroke(s, width, height, rotation, key, isSelected);
  }

  const pts = rotation === 0 ? s.points : s.points.map((pt) => rotatePointNorm(pt, rotation));
  const strokePx = Math.max(1, (s.width / 1000) * width);

  // Single tap crisp dot for pen strokes
  if (pts.length === 1) {
    const pFactor = typeof pts[0].p === 'number' && pts[0].p > 0 ? 0.55 + pts[0].p * 0.9 : 1;
    const r = Math.max(1, (strokePx * pFactor) / 2);
    return (
      <circle
        key={key}
        cx={pts[0].x * width}
        cy={pts[0].y * height}
        r={r}
        fill={s.color}
        fillOpacity={s.opacity}
      />
    );
  }

  // Variable-width filled ribbon for Fountain pens or real stylus pressure strokes
  const isFreehandPen = !s.shape && s.penStyle !== 'dashed' && s.penStyle !== 'dotted';
  if (isFreehandPen && (s.penStyle === 'fountain' || hasPressureVariation(pts))) {
    return (
      <path
        key={key}
        d={buildPressureRibbonPath(pts, width, height, strokePx, s.penStyle === 'fountain')}
        fill={s.color}
        fillOpacity={s.penStyle === 'pencil' ? Math.max(0.2, s.opacity * 0.72) : s.opacity}
      />
    );
  }

  const dashArray = getStrokeDashArray(s.penStyle, strokePx);
  const isPencil = s.penStyle === 'pencil';
  const isStraightShape =
    s.shape === 'rect' || s.shape === 'line' || s.shape === 'arrow' || s.shape === 'doubleArrow';
  const pathData = isStraightShape
    ? buildStraightSvgPath(pts, width, height)
    : buildStrokeSvgPath(pts, width, height);
  const arrowPaths =
    s.shape === 'arrow' || s.shape === 'doubleArrow'
      ? buildArrowHeadPaths(pts, width, height, strokePx, s.shape === 'doubleArrow')
      : [];

  return (
    <g key={key}>
      <path
        d={pathData}
        fill="none"
        stroke={s.color}
        strokeOpacity={isPencil ? Math.max(0.18, s.opacity * 0.68) : s.opacity}
        strokeWidth={strokePx}
        strokeDasharray={dashArray}
        strokeLinecap={s.shape === 'rect' ? 'square' : 'round'}
        strokeLinejoin={s.shape === 'rect' ? 'miter' : 'round'}
      />
      {isPencil && (
        <path
          d={pathData}
          fill="none"
          stroke={s.color}
          strokeOpacity={Math.max(0.1, s.opacity * 0.25)}
          strokeWidth={Math.max(1.5, strokePx * 1.45)}
          strokeDasharray="1.8 2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {arrowPaths.map((d, idx) => (
        <path
          key={idx}
          d={d}
          fill="none"
          stroke={s.color}
          strokeOpacity={s.opacity}
          strokeWidth={strokePx}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

interface StaticStrokesGroupProps {
  strokes: StrokeAnnotation[];
  selectedStrokeId: string | null;
  ghostStrokeIds: Set<string> | null;
  width: number;
  height: number;
  rotation: PageRotation;
}

const StaticStrokesGroup = React.memo(function StaticStrokesGroup({
  strokes,
  selectedStrokeId,
  ghostStrokeIds,
  width,
  height,
  rotation,
}: StaticStrokesGroupProps) {
  return (
    <>
      {strokes.map((s) => {
        const isGhost = Boolean(ghostStrokeIds && ghostStrokeIds.has(s.id));
        const node = renderSingleStroke(
          s,
          width,
          height,
          rotation,
          s.id,
          selectedStrokeId === s.id
        );
        if (!isGhost) return node;
        return (
          <g key={`ghost-${s.id}`} opacity={0.28} data-eraser-ghost="true">
            {node}
          </g>
        );
      })}
    </>
  );
});

export const StrokeLayer = React.memo(function StrokeLayer({
  strokes,
  activeStroke = null,
  selectedStrokeId = null,
  ghostStrokeIds = null,
  eraserRegionRect = null,
  laserTrails = [],
  width,
  height,
  rotation,
}: StrokeLayerProps) {
  const displayRegion =
    eraserRegionRect ? rotateRectNorm(eraserRegionRect, rotation) : null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
    >
      <StaticStrokesGroup
        strokes={strokes}
        selectedStrokeId={selectedStrokeId}
        ghostStrokeIds={ghostStrokeIds}
        width={width}
        height={height}
        rotation={rotation}
      />
      {activeStroke && renderSingleStroke(activeStroke, width, height, rotation, '__active__')}
      {displayRegion && (
        <rect
          x={displayRegion.x * width}
          y={displayRegion.y * height}
          width={Math.max(1, displayRegion.w * width)}
          height={Math.max(1, displayRegion.h * height)}
          rx={4}
          fill="#6E2B2A"
          fillOpacity={0.1}
          stroke="#6E2B2A"
          strokeWidth={1.75}
          strokeDasharray="5 3"
        />
      )}
      {laserTrails.map((trail) => {
        const pts =
          rotation === 0
            ? trail.points
            : trail.points.map((pt) => rotatePointNorm(pt, rotation));
        const d = buildStrokeSvgPath(pts, width, height);
        const w = Math.max(2, (trail.width / 1000) * width);
        return (
          <g key={trail.id} opacity={trail.opacity}>
            <path
              d={d}
              fill="none"
              stroke="#DC2626"
              strokeWidth={w * 2.6}
              strokeOpacity={0.28}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={d}
              fill="none"
              stroke="#EF4444"
              strokeWidth={w}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={d}
              fill="none"
              stroke="#FFF1F2"
              strokeWidth={Math.max(1, w * 0.42)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </svg>
  );
});
