'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Pin,
  SlidersHorizontal,
  Underline,
  X,
} from 'lucide-react';
import type { TextAlignMode, TextBackgroundStyle, TextFontFamily } from '@/lib/types';
import {
  STICKY_CARD_COLORS,
  TEXT_INK_COLORS,
  TEXT_SIZE_PRESETS,
  type TextStyleDefaults,
} from '@/lib/studySpaceEngine';

interface TextToolbarControlsProps {
  style: TextStyleDefaults;
  onChange: (patch: Partial<TextStyleDefaults>) => void;
  stickyPinMode: boolean;
  onToggleStickyPinMode: () => void;
}

export function TextToolbarControls({
  style,
  onChange,
  stickyPinMode,
  onToggleStickyPinMode,
}: TextToolbarControlsProps) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 100, left: 100 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const studioDialogId = `text-studio-${useId()}`;

  const toggleStudio = () => {
    if (studioOpen) {
      setStudioOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 296;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left));
      setPos({ top: rect.bottom + 8, left });
    }
    setStudioOpen(true);
  };

  useEffect(() => {
    if (!studioOpen) return;
    const focusRaf = requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(t) &&
        triggerRef.current &&
        !triggerRef.current.contains(t)
      ) {
        setStudioOpen(false);
      }
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setStudioOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      cancelAnimationFrame(focusRaf);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [studioOpen]);

  const presets = TEXT_SIZE_PRESETS.slice(0, 4);
  let closestSizeLabel = presets[0].label;
  let minDiff = Infinity;
  for (const p of presets) {
    const d = Math.abs(style.fontSize - p.size);
    if (d < minDiff) {
      minDiff = d;
      closestSizeLabel = p.label;
    }
  }

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
      {/* Placement Mode: Typed Box vs Collapsible Sticky Pin Sheet */}
      <div
        role="group"
        aria-label="Text placement mode"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <button
          type="button"
          data-testid="text-mode-box"
          onClick={() => stickyPinMode && onToggleStickyPinMode()}
          aria-pressed={!stickyPinMode}
          className={`inline-flex h-6.5 items-center rounded-lg px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
            !stickyPinMode
              ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
              : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
          }`}
        >
          Box
        </button>
        <button
          type="button"
          data-testid="text-mode-pin"
          onClick={() => !stickyPinMode && onToggleStickyPinMode()}
          aria-pressed={stickyPinMode}
          title="Tap the PDF page to place a collapsible sticky sheet (supports Pen & Text)"
          className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
            stickyPinMode
              ? 'bg-[#8C6D3F] text-[#FAF8F4]'
              : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
          }`}
        >
          <Pin className="h-3 w-3 shrink-0" />
          <span>Pin sheet</span>
        </button>
      </div>

      {/* Quick Font Family */}
      <div
        role="group"
        aria-label="Default font family"
        className="hidden shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 sm:inline-flex dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        {(['serif', 'sans', 'mono'] as TextFontFamily[]).map((fam) => (
          <button
            key={fam}
            type="button"
            onClick={() => onChange({ fontFamily: fam })}
            aria-pressed={style.fontFamily === fam}
            className={`inline-flex h-6.5 items-center rounded-lg px-1.5 text-[10.5px] capitalize transition-colors ${
              fam === 'serif' ? 'font-serif' : fam === 'mono' ? 'font-mono' : 'font-sans'
            } ${
              style.fontFamily === fam
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            {fam}
          </button>
        ))}
      </div>

      {/* Quick Ink Swatches */}
      <div className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-1.5 py-1 dark:border-[#2C2822] dark:bg-[#1B1916]">
        {TEXT_INK_COLORS.slice(0, 5).map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => onChange({ color: hex })}
            aria-label={`Text ink ${hex}`}
            aria-pressed={style.color.toLowerCase() === hex.toLowerCase()}
            className={`h-4.5 w-4.5 rounded-full border transition-transform ${
              style.color.toLowerCase() === hex.toLowerCase()
                ? 'scale-110 border-[#1F3F36] ring-2 ring-[#1F3F36]/30 dark:border-[#C9A96E]'
                : 'border-black/15 hover:scale-105'
            }`}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>

      {/* Quick Size Presets (single closest preset active) */}
      <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]">
        {presets.map((p) => {
          const active = p.label === closestSizeLabel;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange({ fontSize: p.size })}
              aria-pressed={active}
              className={`inline-flex h-6 min-w-5.5 items-center justify-center rounded-md px-1 font-mono text-[10px] font-medium transition-colors ${
                active
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Full Text Studio Popover */}
      <button
        ref={triggerRef}
        type="button"
        data-testid="text-studio-btn"
        onClick={toggleStudio}
        aria-haspopup="dialog"
        aria-expanded={studioOpen}
        aria-controls={studioOpen ? studioDialogId : undefined}
        title="More text styles, formatting, and card backgrounds"
        className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-xl border px-2 text-[10.5px] font-medium transition-colors whitespace-nowrap ${
          studioOpen
            ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
            : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#C4BCB0]'
        }`}
      >
        <SlidersHorizontal className="h-3 w-3 shrink-0" />
        <span className="hidden lg:inline">Style</span>
      </button>

      {studioOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            id={studioDialogId}
            role="dialog"
            aria-label="Text defaults"
            data-testid="text-studio-popover"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-[296px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3.5 shadow-[0_18px_48px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Text Defaults
              </p>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={() => {
                  setStudioOpen(false);
                  requestAnimationFrame(() => triggerRef.current?.focus());
                }}
                className="rounded-md p-1 text-[#736C62] hover:bg-[#F2EFE8] dark:hover:bg-[#24211C]"
                aria-label="Close text studio"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2DCD0] bg-[#F6F3EC] p-0.5 dark:border-[#2C2822] dark:bg-[#141210]">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ fontWeight: style.fontWeight === 'bold' ? 'normal' : 'bold' })
                    }
                    aria-pressed={style.fontWeight === 'bold'}
                    aria-label="Default bold"
                    className={`rounded-md p-1.5 ${
                      style.fontWeight === 'bold'
                        ? 'bg-[#1F3F36] text-[#FAF8F4]'
                        : 'text-[#615A52] hover:bg-[#ECE7DD]'
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ fontStyle: style.fontStyle === 'italic' ? 'normal' : 'italic' })
                    }
                    aria-pressed={style.fontStyle === 'italic'}
                    aria-label="Default italic"
                    className={`rounded-md p-1.5 ${
                      style.fontStyle === 'italic'
                        ? 'bg-[#1F3F36] text-[#FAF8F4]'
                        : 'text-[#615A52] hover:bg-[#ECE7DD]'
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ underline: !style.underline })}
                    aria-pressed={style.underline}
                    aria-label="Default underline"
                    className={`rounded-md p-1.5 ${
                      style.underline
                        ? 'bg-[#1F3F36] text-[#FAF8F4]'
                        : 'text-[#615A52] hover:bg-[#ECE7DD]'
                    }`}
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2DCD0] bg-[#F6F3EC] p-0.5 dark:border-[#2C2822] dark:bg-[#141210]">
                  {(
                    [
                      { id: 'left', icon: AlignLeft },
                      { id: 'center', icon: AlignCenter },
                      { id: 'right', icon: AlignRight },
                    ] as const
                  ).map(({ id, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChange({ textAlign: id as TextAlignMode })}
                      aria-pressed={style.textAlign === id}
                      aria-label={`Align ${id}`}
                      className={`rounded-md p-1.5 ${
                        style.textAlign === id
                          ? 'bg-[#1F3F36] text-[#FAF8F4]'
                          : 'text-[#615A52] hover:bg-[#ECE7DD]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 text-[11px] text-[#615A52] dark:text-[#AEA69A]">
                <span>Size</span>
                <input
                  type="range"
                  min={12}
                  max={48}
                  step={1}
                  value={style.fontSize}
                  onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                  className="w-36 accent-[#1F3F36] dark:accent-[#C9A96E]"
                />
                <span className="w-7 text-right font-mono tabular-nums">{style.fontSize}</span>
              </label>

              <div>
                <p className="mb-1.5 text-[10.5px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Note Card Style
                </p>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'paper', label: 'Paper' },
                      { id: 'tint', label: 'Sticky' },
                      { id: 'callout', label: 'Callout' },
                      { id: 'none', label: 'Plain' },
                    ] as ReadonlyArray<{ id: TextBackgroundStyle; label: string }>
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => onChange({ background: bg.id })}
                      aria-pressed={style.background === bg.id}
                      className={`rounded-lg border py-1 text-[10.5px] font-medium transition-colors ${
                        style.background === bg.id
                          ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                          : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                      }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                </div>
              </div>

              {style.background === 'tint' && (
                <div className="flex items-center gap-1.5">
                  {STICKY_CARD_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChange({ cardColor: hex })}
                      aria-label={`Card color ${hex}`}
                      className={`h-6 w-6 rounded-full border transition-transform ${
                        style.cardColor.toLowerCase() === hex.toLowerCase()
                          ? 'scale-110 border-[#1F3F36] ring-2 ring-[#1F3F36]/30'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}

              <div>
                <p className="mb-1.5 text-[10.5px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Ink Color
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TEXT_INK_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChange({ color: hex })}
                      aria-label={`Ink ${hex}`}
                      className={`h-5.5 w-5.5 rounded-full border ${
                        style.color.toLowerCase() === hex.toLowerCase()
                          ? 'scale-110 border-[#1F3F36] ring-2 ring-[#1F3F36]/30'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={style.color}
                    onChange={(e) => onChange({ color: e.target.value })}
                    aria-label="Custom text ink color"
                    className="h-5.5 w-5.5 cursor-pointer rounded border border-[#DDD6C9] bg-transparent p-0"
                  />
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
