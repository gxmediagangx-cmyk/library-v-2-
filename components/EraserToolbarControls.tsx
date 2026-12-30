'use client';

import React from 'react';
import {
  BoxSelect,
  CornerUpLeft,
  Eraser,
  Highlighter,
  PenTool,
  Scissors,
  Type,
} from 'lucide-react';
import { ERASER_SIZE_PRESETS, type EraserFilter, type EraserMode } from '@/lib/types';

interface EraserToolbarControlsProps {
  eraserMode: EraserMode;
  onChangeMode: (mode: EraserMode) => void;
  eraserSize: number;
  onChangeSize: (size: number) => void;
  eraserFilter: EraserFilter;
  onToggleFilter: (key: keyof EraserFilter) => void;
  autoReturn: boolean;
  onToggleAutoReturn: (next: boolean) => void;
}

export function EraserToolbarControls({
  eraserMode,
  onChangeMode,
  eraserSize,
  onChangeSize,
  eraserFilter,
  onToggleFilter,
  autoReturn,
  onToggleAutoReturn,
}: EraserToolbarControlsProps) {
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
      {/* Mode Selector: Partial / Whole / Region Box */}
      <div
        role="group"
        aria-label="Eraser mode"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <button
          type="button"
          data-testid="eraser-mode-partial"
          onClick={() => onChangeMode('partial')}
          aria-pressed={eraserMode === 'partial'}
          title="Partial eraser — splits freehand strokes & trims individual lines (E to cycle)"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
            eraserMode === 'partial'
              ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
              : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
          }`}
        >
          <Scissors className="h-3 w-3 shrink-0" />
          <span className="hidden sm:inline">Partial</span>
        </button>
        <button
          type="button"
          data-testid="eraser-mode-stroke"
          onClick={() => onChangeMode('stroke')}
          aria-pressed={eraserMode === 'stroke'}
          title="Whole-stroke eraser — removes the entire mark on touch"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
            eraserMode === 'stroke'
              ? 'bg-[#6E2B2A] text-[#FAF8F4]'
              : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
          }`}
        >
          <Eraser className="h-3 w-3 shrink-0" />
          <span className="hidden sm:inline">Whole</span>
        </button>
        <button
          type="button"
          data-testid="eraser-mode-region"
          onClick={() => onChangeMode('region')}
          aria-pressed={eraserMode === 'region'}
          title="Region box eraser — drag a rectangle to clear all matching marks inside"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
            eraserMode === 'region'
              ? 'bg-[#6E2B2A] text-[#FAF8F4]'
              : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
          }`}
        >
          <BoxSelect className="h-3 w-3 shrink-0" />
          <span className="hidden sm:inline">Box</span>
        </button>
      </div>

      {/* Layer Filters ("Erase Only") */}
      <div
        role="group"
        aria-label="Eraser layer filters"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <button
          type="button"
          data-testid="eraser-filter-pen"
          onClick={() => onToggleFilter('pen')}
          aria-pressed={eraserFilter.pen}
          title="Erase ink / pen strokes"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[10.5px] font-medium transition-all whitespace-nowrap ${
            eraserFilter.pen
              ? 'bg-[#1F3F36]/12 text-[#1F3F36] ring-1 ring-inset ring-[#1F3F36]/30 dark:bg-[#C9A96E]/20 dark:text-[#C9A96E] dark:ring-[#C9A96E]/40'
              : 'text-[#9B9388] line-through hover:bg-[#F2EFE8] dark:text-[#6E675E]'
          }`}
        >
          <PenTool className="h-3 w-3 shrink-0" />
          <span className="hidden xl:inline">Ink</span>
        </button>
        <button
          type="button"
          data-testid="eraser-filter-highlighter"
          onClick={() => onToggleFilter('highlighter')}
          aria-pressed={eraserFilter.highlighter}
          title="Erase highlights & markups"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[10.5px] font-medium transition-all whitespace-nowrap ${
            eraserFilter.highlighter
              ? 'bg-[#1F3F36]/12 text-[#1F3F36] ring-1 ring-inset ring-[#1F3F36]/30 dark:bg-[#C9A96E]/20 dark:text-[#C9A96E] dark:ring-[#C9A96E]/40'
              : 'text-[#9B9388] line-through hover:bg-[#F2EFE8] dark:text-[#6E675E]'
          }`}
        >
          <Highlighter className="h-3 w-3 shrink-0" />
          <span className="hidden xl:inline">Mark</span>
        </button>
        <button
          type="button"
          data-testid="eraser-filter-text"
          onClick={() => onToggleFilter('text')}
          aria-pressed={eraserFilter.text}
          title="Erase typed text notes (Whole & Box modes)"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[10.5px] font-medium transition-all whitespace-nowrap ${
            eraserFilter.text
              ? 'bg-[#1F3F36]/12 text-[#1F3F36] ring-1 ring-inset ring-[#1F3F36]/30 dark:bg-[#C9A96E]/20 dark:text-[#C9A96E] dark:ring-[#C9A96E]/40'
              : 'text-[#9B9388] line-through hover:bg-[#F2EFE8] dark:text-[#6E675E]'
          }`}
        >
          <Type className="h-3 w-3 shrink-0" />
          <span className="hidden xl:inline">Text</span>
        </button>
      </div>

      {/* Size Presets + Slider (always visible on ALL screen sizes when not in Box mode) */}
      {eraserMode !== 'region' && (
        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-1 py-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]">
          {ERASER_SIZE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeSize(preset.size)}
              aria-pressed={Math.abs(eraserSize - preset.size) <= 3}
              title={`${preset.label} eraser (${preset.size}px)`}
              className={`inline-flex h-6 min-w-5.5 items-center justify-center rounded-md px-1 font-mono text-[10px] font-medium transition-colors ${
                Math.abs(eraserSize - preset.size) <= 3
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <input
            type="range"
            min={8}
            max={60}
            step={2}
            value={eraserSize}
            onChange={(e) => onChangeSize(Number(e.target.value))}
            aria-label="Eraser size"
            className="ml-1 w-14 accent-[#1F3F36] 2xl:w-20 dark:accent-[#C9A96E]"
          />
          <span className="w-5.5 text-right font-mono text-[10px] text-[#736C62] tabular-nums dark:text-[#A39B8F]">
            {eraserSize}
          </span>
        </div>
      )}

      {/* Auto-Return ("Tap to erase" back to Pen/Highlighter) */}
      <button
        type="button"
        data-testid="eraser-auto-return-btn"
        onClick={() => onToggleAutoReturn(!autoReturn)}
        aria-pressed={autoReturn}
        title="Auto-return to your previous drawing tool after lifting the eraser"
        className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-xl border px-2 text-[10.5px] font-medium transition-colors whitespace-nowrap ${
          autoReturn
            ? 'border-[#1F3F36]/50 bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
            : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#615A52] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#AEA69A]'
        }`}
      >
        <CornerUpLeft className="h-3 w-3 shrink-0" />
        <span className="hidden xl:inline">Auto-back</span>
      </button>
    </div>
  );
}
