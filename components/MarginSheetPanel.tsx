'use client';

import React from 'react';
import { Trash2, X } from 'lucide-react';
import type { MarginSheetData, PaperStyle } from '@/lib/types';
import { PAPER_STYLE_OPTIONS } from '@/lib/studySpaceEngine';
import { StudyCanvasSurface, type ActiveToolConfig } from './StudyCanvasSurface';

interface MarginSheetPanelProps {
  side: 'left' | 'right';
  data: MarginSheetData;
  heightPx: number;
  darkMode?: boolean;
  activeTool: ActiveToolConfig;
  onChange: (next: MarginSheetData) => void;
  onClose: () => void;
  onRequestPanTool?: () => void;
  onFlushLocal?: () => void;
  onResetTextHistory?: () => void;
}

export function MarginSheetPanel({
  side,
  data,
  heightPx,
  darkMode = false,
  activeTool,
  onChange,
  onClose,
  onRequestPanTool,
  onFlushLocal,
  onResetTextHistory,
}: MarginSheetPanelProps) {
  const [confirmClear, setConfirmClear] = React.useState(false);
  return (
    <div
      data-testid={`margin-panel-${side}`}
      style={{ width: data.width || 320, height: heightPx }}
      className={`flex shrink-0 flex-col overflow-hidden bg-[#FFFFFF] shadow-[0_12px_36px_rgba(38,35,32,0.12)] ${
        side === 'left'
          ? 'rounded-l-2xl border-y border-l border-[#D8D0C2] dark:border-[#2C2822]'
          : 'rounded-r-2xl border-y border-r border-[#D8D0C2] dark:border-[#2C2822]'
      }`}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#E5DFD4] bg-[#F5F1E9] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#211E1A]">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] font-medium tracking-wider uppercase text-[#8C6D3F] dark:text-[#C9A96E]">
            {side === 'left' ? 'L' : 'R'}
          </span>
          <div className="flex items-center gap-0.5">
            {PAPER_STYLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ ...data, paperStyle: opt.id as PaperStyle })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                  data.paperStyle === opt.id
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#6B645A] hover:bg-[#EAE4D9] dark:text-[#AEA69A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          {confirmClear ? (
            <div className="inline-flex items-center gap-1 rounded border border-[#6E2B2A]/35 bg-[#FAF1F1] px-1.5 py-0.5 dark:border-[#E5A3A1]/35 dark:bg-[#241615]">
              <button
                type="button"
                onClick={() => {
                  onChange({ ...data, strokes: [], textNotes: [] });
                  setConfirmClear(false);
                }}
                className="rounded bg-[#6E2B2A] px-1.5 py-0.5 text-[9.5px] font-medium text-[#FAF8F4]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-0.5 text-[9.5px] text-[#615A52] dark:text-[#AEA69A]"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              title="Clear margin notes"
              disabled={data.strokes.length === 0 && data.textNotes.length === 0}
              onClick={() => setConfirmClear(true)}
              className="rounded p-1 text-[#6E2B2A] hover:bg-[#6E2B2A]/10 disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Collapse margin"
            onClick={onClose}
            className="rounded p-1 text-[#615A52] hover:bg-[#EAE4D9] dark:text-[#AEA69A]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <StudyCanvasSurface
        testId={`margin-canvas-${side}`}
        className="min-h-0 flex-1"
        strokes={data.strokes}
        textNotes={data.textNotes}
        paperStyle={data.paperStyle}
        darkMode={darkMode}
        activeTool={activeTool}
        emptyHint={`${side === 'left' ? 'Left' : 'Right'} margin ready for Pen & Text`}
        onRequestPanTool={onRequestPanTool}
        onFlushLocal={onFlushLocal}
        onResetTextHistory={onResetTextHistory}
        onChange={({ strokes, textNotes }) => onChange({ ...data, strokes, textNotes })}
      />
    </div>
  );
}
