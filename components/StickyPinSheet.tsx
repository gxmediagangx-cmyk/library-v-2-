'use client';

import React, { useRef, useState } from 'react';
import { Minimize2, Pin, Trash2 } from 'lucide-react';
import type { PaperStyle, StickySheetAnnotation } from '@/lib/types';
import {
  computeStickyPanelLayout,
  PAPER_STYLE_OPTIONS,
  PIN_COLORS,
} from '@/lib/studySpaceEngine';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';

interface StickyPinSheetProps {
  sheet: StickySheetAnnotation;
  indexNumber: number;
  stageWidth: number;
  stageHeight: number;
  darkMode?: boolean;
  activeTool: ActiveToolConfig;
  onChange: (next: StickySheetAnnotation) => void;
  onDelete: () => void;
  onRequestPanTool?: () => void;
  onFlushLocal?: () => void;
  onResetTextHistory?: () => void;
}

export function StickyPinSheet({
  sheet,
  indexNumber,
  stageWidth,
  stageHeight,
  darkMode = false,
  activeTool,
  onChange,
  onDelete,
  onRequestPanTool,
  onFlushLocal,
  onResetTextHistory,
}: StickyPinSheetProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const handlePinDragStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: sheet.x,
      origY: sheet.y,
      moved: false,
    };
    const w = Math.max(120, stageWidth);
    const h = Math.max(120, stageHeight);

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
      }
      onChange({
        ...sheet,
        x: Math.max(0.02, Math.min(0.94, dragRef.current.origX + dx / w)),
        y: Math.max(0.02, Math.min(0.94, dragRef.current.origY + dy / h)),
        updatedAt: Date.now(),
      });
    };
    const onUp = () => {
      const moved = dragRef.current?.moved;
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!moved) {
        onChange({ ...sheet, collapsed: !sheet.collapsed, updatedAt: Date.now() });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origW: sheet.width,
      origH: sheet.height,
    };
    const onMove = (ev: PointerEvent) => {
      if (!resizeRef.current) return;
      onChange({
        ...sheet,
        width: Math.max(240, Math.min(640, resizeRef.current.origW + (ev.clientX - resizeRef.current.startX))),
        height: Math.max(200, Math.min(600, resizeRef.current.origH + (ev.clientY - resizeRef.current.startY))),
        updatedAt: Date.now(),
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const layout = computeStickyPanelLayout({
    pinX: sheet.x,
    pinY: sheet.y,
    desiredWidth: sheet.width,
    desiredHeight: sheet.height,
    stageWidth,
    stageHeight,
  });

  return (
    <>
      <button
        type="button"
        data-testid={`sticky-pin-${indexNumber}`}
        data-sticky-pin="true"
        onPointerDown={handlePinDragStart}
        onClick={(e) => {
          e.stopPropagation();
        }}
        title={`${sheet.label} — click to ${sheet.collapsed ? 'expand' : 'collapse'}, drag to move`}
        className="absolute z-[42] flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-[#FCFBF8] text-[11px] font-semibold text-[#FAF8F4] shadow-[0_4px_12px_rgba(0,0,0,0.28)] transition-transform hover:scale-110"
        style={{
          left: `${sheet.x * 100}%`,
          top: `${sheet.y * 100}%`,
          backgroundColor: sheet.color,
        }}
      >
        {indexNumber}
      </button>

      {!sheet.collapsed && (
        <div
          data-testid={`sticky-sheet-${indexNumber}`}
          data-sticky-sheet="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
          }}
          className="absolute z-40 flex flex-col overflow-hidden rounded-2xl border border-[#D4CAB8] bg-[#FFFFFF] shadow-[0_22px_54px_rgba(38,35,32,0.24)] dark:border-[#342F28]"
        >
          <div className="flex shrink-0 items-center gap-1.5 border-b border-[#E5DFD4] bg-[#F5F1E9] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#221F1A]">
            <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: sheet.color }} />
            <input
              type="text"
              dir="auto"
              value={sheet.label}
              onChange={(e) =>
                onChange({ ...sheet, label: e.target.value, updatedAt: Date.now() })
              }
              className="min-w-0 flex-1 bg-transparent font-serif text-xs font-medium text-[#2A2622] outline-none dark:text-[#F0EAE0]"
            />
            <div className="flex items-center gap-1">
              {PIN_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChange({ ...sheet, color: hex, updatedAt: Date.now() })}
                  className={`h-3 w-3 rounded-full border ${
                    sheet.color === hex ? 'border-[#1F3F36] ring-1 ring-black/30' : 'border-black/15'
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Pin color ${hex}`}
                />
              ))}
            </div>
            <button
              type="button"
              title="Collapse sticky note to pin"
              onClick={() => onChange({ ...sheet, collapsed: true, updatedAt: Date.now() })}
              className="rounded-md p-1 text-[#615A52] hover:bg-[#E7E0D4] dark:text-[#AEA69A] dark:hover:bg-[#302B24]"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            {confirmDelete ? (
              <div className="inline-flex items-center gap-1 rounded-md border border-[#6E2B2A]/35 bg-[#FAF1F1] px-1.5 py-0.5 dark:border-[#E5A3A1]/35 dark:bg-[#241615]">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDelete();
                  }}
                  className="rounded bg-[#6E2B2A] px-1.5 py-0.5 text-[9.5px] font-medium text-[#FAF8F4]"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-0.5 text-[9.5px] text-[#615A52] dark:text-[#AEA69A]"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                title="Delete sticky note"
                onClick={() => setConfirmDelete(true)}
                className="rounded-md p-1 text-[#6E2B2A] hover:bg-[#6E2B2A]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between border-b border-[#EDE7DC] bg-[#FAF7F1] px-2.5 py-1 text-[10px] dark:border-[#26231E] dark:bg-[#1E1C18]">
            <div className="flex items-center gap-0.5">
              {PAPER_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...sheet,
                      paperStyle: opt.id as PaperStyle,
                      updatedAt: Date.now(),
                    })
                  }
                  className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                    sheet.paperStyle === opt.id
                      ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'text-[#6B645A] hover:bg-[#EAE4D9] dark:text-[#AEA69A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-[9.5px] text-[#8F877B]">
              Use top tools: Pen / Text
            </span>
          </div>

          <StudyCanvasSurface
            testId={`sticky-canvas-${indexNumber}`}
            className="min-h-0 flex-1"
            strokes={sheet.strokes}
            textNotes={sheet.textNotes}
            paperStyle={sheet.paperStyle}
            darkMode={darkMode}
            activeTool={activeTool}
            emptyHint="Write with Pen, Highlight, or click with Text..."
            onRequestPanTool={onRequestPanTool}
            onFlushLocal={onFlushLocal}
            onResetTextHistory={onResetTextHistory}
            onChange={({ strokes, textNotes }) =>
              onChange({ ...sheet, strokes, textNotes, updatedAt: Date.now() })
            }
          />

          <div
            role="presentation"
            title="Resize sticky sheet"
            onPointerDown={handleResizeStart}
            className="absolute right-0 bottom-0 h-4 w-4 cursor-nwse-resize rounded-br-2xl border-r-2 border-b-2 border-[#8C6D3F]/65"
          />
        </div>
      )}
    </>
  );
}
