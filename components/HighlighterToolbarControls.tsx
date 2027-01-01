'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft,
  BoxSelect,
  ChevronDown,
  Highlighter,
  Minus,
  Pencil,
  Plus,
  Star,
  Strikethrough,
  Tag,
  Underline,
  Waves,
  X,
} from 'lucide-react';
import {
  HIGHLIGHT_COLORS,
  HIGHLIGHT_SIZE_PRESETS,
  HIGHLIGHT_TAG_META,
  type HighlightTag,
  type MarkupStyle,
} from '@/lib/types';

export interface HighlightFavoritePreset {
  id: string;
  color: string;
  width: number;
  opacity: number;
  markupStyle: MarkupStyle;
  highlightTag?: HighlightTag;
}

interface HighlighterToolbarControlsProps {
  highlightColor: string;
  onChangeColor: (color: string) => void;
  recentColors: string[];
  highlightWidth: number;
  onChangeWidth: (w: number) => void;
  highlightOpacity: number;
  onChangeOpacity: (op: number) => void;
  highlightSnap: boolean;
  onChangeSnap: (snap: boolean) => void;
  markupStyle: MarkupStyle;
  onChangeMarkupStyle: (style: MarkupStyle) => void;
  highlightTag: HighlightTag | null;
  onChangeTag: (tag: HighlightTag | null) => void;
  favorites: HighlightFavoritePreset[];
  onSaveFavorite: () => void;
  onApplyFavorite: (preset: HighlightFavoritePreset) => void;
  onRemoveFavorite: (id: string) => void;
  showSnap?: boolean;
  showTag?: boolean;
}

const MARKUP_STYLE_ITEMS: Array<{
  id: MarkupStyle;
  label: string;
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'highlight', label: 'Highlight', short: 'Mark', icon: Highlighter },
  { id: 'underline', label: 'Underline', short: 'Line', icon: Underline },
  { id: 'doubleUnderline', label: 'Double Underline', short: 'Dbl', icon: Minus },
  { id: 'squiggly', label: 'Squiggly', short: 'Wave', icon: Waves },
  { id: 'strikethrough', label: 'Strikethrough', short: 'Strike', icon: Strikethrough },
  { id: 'area', label: 'Area Box', short: 'Area', icon: BoxSelect },
];

export function HighlighterToolbarControls({
  highlightColor,
  onChangeColor,
  recentColors,
  highlightWidth,
  onChangeWidth,
  highlightOpacity,
  onChangeOpacity,
  highlightSnap,
  onChangeSnap,
  markupStyle,
  onChangeMarkupStyle,
  highlightTag,
  onChangeTag,
  favorites,
  onSaveFavorite,
  onApplyFavorite,
  onRemoveFavorite,
  showSnap = true,
  showTag = true,
}: HighlighterToolbarControlsProps) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 120, left: 16 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const studioDialogId = `highlighter-studio-${useId()}`;

  const openStudio = () => {
    if (studioOpen) {
      setStudioOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 286;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left));
      setMenuPos({ top: rect.bottom + 8, left });
    }
    setStudioOpen(true);
  };

  useEffect(() => {
    if (!studioOpen) return;
    const focusRaf = requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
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

  const activeTagMeta = highlightTag
    ? HIGHLIGHT_TAG_META.find((t) => t.id === highlightTag)
    : null;

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
      {/* Studio Trigger */}
      <button
        ref={triggerRef}
        type="button"
        data-testid="highlighter-studio-btn"
        onClick={openStudio}
        aria-label="Open highlighter color and markup studio"
        aria-haspopup="dialog"
        aria-expanded={studioOpen}
        aria-controls={studioOpen ? studioDialogId : undefined}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-1.5 text-[11px] font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7]"
      >
        <span
          className="h-4 w-4 rounded-full border border-black/20 shadow-inner"
          style={{
            backgroundColor: highlightColor,
            opacity: Math.max(0.35, highlightOpacity),
          }}
        />
        <span className="font-mono text-[10px] tabular-nums text-[#615A52] dark:text-[#AEA69A]">
          {activeTagMeta ? activeTagMeta.short : `${Math.round(highlightOpacity * 100)}%`}
        </span>
        <ChevronDown className="h-3 w-3 text-[#736C62]" />
      </button>

      {/* Freehand vs Multi-line Snap Mode */}
      {showSnap && markupStyle !== 'area' && (
        <div
          role="group"
          aria-label="Highlighter mode"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
        >
          <button
            type="button"
            onClick={() => onChangeSnap(false)}
            aria-pressed={!highlightSnap}
            data-testid="highlight-freehand-btn"
            title="Freehand stroke (hold still at end to snap straight line)"
            className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
              !highlightSnap
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            <Pencil className="h-3 w-3 shrink-0" />
            <span className="hidden lg:inline">Free</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeSnap(true)}
            aria-pressed={highlightSnap}
            data-testid="highlight-snap-btn"
            title="Multi-line Snap to PDF text (S)"
            className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
              highlightSnap
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            <AlignLeft className="h-3 w-3 shrink-0" />
            <span className="hidden lg:inline">Snap</span>
          </button>
        </div>
      )}

      {/* Acrobat Markup Style Selector */}
      <div
        role="group"
        aria-label="Markup style"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        {MARKUP_STYLE_ITEMS.map(({ id, label, short, icon: Icon }) => (
          <button
            key={id}
            type="button"
            data-testid={`highlight-style-${id}`}
            onClick={() => onChangeMarkupStyle(id)}
            aria-pressed={markupStyle === id}
            title={label}
            className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
              markupStyle === id
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            <Icon className="h-3 w-3 shrink-0" />
            <span className="hidden xl:inline">{short}</span>
          </button>
        ))}
      </div>

      {/* Width Presets + Slider (always visible on ALL screen sizes!) */}
      {markupStyle !== 'area' && (
        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-1 py-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]">
          {HIGHLIGHT_SIZE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeWidth(preset.width)}
              aria-pressed={Math.abs(highlightWidth - preset.width) <= 3}
              title={`${preset.label} (${preset.width}px)`}
              className={`inline-flex h-6 min-w-5.5 items-center justify-center rounded-md px-1 font-mono text-[10px] font-medium transition-colors ${
                Math.abs(highlightWidth - preset.width) <= 3
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <input
            type="range"
            min={6}
            max={48}
            step={2}
            value={highlightWidth}
            onChange={(e) => onChangeWidth(Number(e.target.value))}
            aria-label="Highlighter width"
            className="ml-1 w-14 accent-[#1F3F36] 2xl:w-20 dark:accent-[#C9A96E]"
          />
          <span className="w-5.5 text-right font-mono text-[10px] text-[#736C62] tabular-nums dark:text-[#A39B8F]">
            {highlightWidth}
          </span>
        </div>
      )}

      {/* Portal Highlighter Studio Popover */}
      {studioOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={studioDialogId}
            role="dialog"
            aria-label="Highlight studio"
            data-testid="highlighter-studio-popover"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-[286px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-4 shadow-[0_18px_48px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Highlight Studio
              </span>
              <button
                ref={closeBtnRef}
                type="button"
                aria-label="Close highlight studio"
                onClick={() => {
                  setStudioOpen(false);
                  requestAnimationFrame(() => triggerRef.current?.focus());
                }}
                className="rounded-md p-0.5 text-[#736C62] hover:bg-[#F2EFE8] dark:hover:bg-[#24211C]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Archival Swatches */}
            <div className="mt-3 grid grid-cols-8 gap-1.5">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Highlighter color ${c}`}
                  onClick={() => onChangeColor(c)}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    highlightColor.toLowerCase() === c.toLowerCase()
                      ? 'scale-110 ring-2 ring-[#262320] ring-offset-2 ring-offset-[#FCFBF8] dark:ring-[#C9A96E] dark:ring-offset-[#1B1916]'
                      : 'border border-black/15 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>

            {/* Custom Color Picker */}
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#131210]">
              <input
                type="color"
                aria-label="Custom highlighter color"
                value={highlightColor}
                onChange={(e) => onChangeColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span className="flex-1 font-mono text-[11px] uppercase text-[#4A443C] dark:text-[#C4BCB0]">
                {highlightColor}
              </span>
              <span className="text-[10px] text-[#736C62] dark:text-[#A39B8F]">Custom</span>
            </div>

            {/* Recent Colors */}
            {recentColors.length > 0 && (
              <div className="mt-3">
                <span className="text-[10px] font-medium text-[#736C62] dark:text-[#A39B8F]">
                  Recent
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {recentColors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Recent highlighter color ${c}`}
                      onClick={() => onChangeColor(c)}
                      className="h-5 w-5 rounded-full border border-black/15 hover:scale-110 transition-transform"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Meaning Tags */}
            {showTag && (
              <div className="mt-3.5">
              <span className="flex items-center gap-1 text-[11px] text-[#615A52] dark:text-[#AEA69A]">
                <Tag className="h-3 w-3" />
                Meaning tag
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => onChangeTag(null)}
                  aria-pressed={highlightTag === null}
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    highlightTag === null
                      ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'border-[#DDD6C9] bg-[#FFFFFF] text-[#615A52] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#AEA69A]'
                  }`}
                >
                  None
                </button>
                {HIGHLIGHT_TAG_META.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`highlight-tag-${t.id}`}
                    onClick={() => onChangeTag(highlightTag === t.id ? null : t.id)}
                    aria-pressed={highlightTag === t.id}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      highlightTag === t.id
                        ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border-[#DDD6C9] bg-[#FFFFFF] text-[#615A52] hover:border-[#B4955F] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#AEA69A]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              </div>
            )}

            {/* Opacity Slider */}
            <div className="mt-3.5">
              <div className="flex items-center justify-between text-[11px] text-[#615A52] dark:text-[#AEA69A]">
                <span>Opacity</span>
                <span className="font-mono tabular-nums">{Math.round(highlightOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={highlightOpacity}
                onChange={(e) => onChangeOpacity(Number(e.target.value))}
                aria-label="Highlighter opacity"
                className="mt-1 w-full accent-[#1F3F36] dark:accent-[#C9A96E]"
              />
            </div>

            {/* Saved Favorite Highlighters */}
            <div className="mt-3.5 border-t border-[#ECE7DD] pt-3 dark:border-[#28241F]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[10px] font-medium text-[#736C62] dark:text-[#A39B8F]">
                  <Star className="h-3 w-3" />
                  Saved highlighters
                </span>
                <button
                  type="button"
                  data-testid="save-highlight-preset-btn"
                  onClick={onSaveFavorite}
                  className="inline-flex items-center gap-0.5 rounded-md bg-[#F2EFE8] px-1.5 py-0.5 text-[10px] font-medium text-[#262320] hover:bg-[#E5DFD4] dark:bg-[#24211C] dark:text-[#F2EFE7]"
                >
                  <Plus className="h-2.5 w-2.5" />
                  Save
                </button>
              </div>
              {favorites.length === 0 ? (
                <p className="mt-1.5 text-[10px] text-[#8B8379] dark:text-[#8E867B]">
                  {showTag
                    ? 'Save color, markup style, and tag combos for one-tap highlighting.'
                    : 'Save color, width, opacity, and style combos for one-tap highlighting.'}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {favorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DDD6C9] bg-[#FFFFFF] py-0.5 pr-1 pl-1.5 text-[10px] dark:border-[#2E2A24] dark:bg-[#131210]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onApplyFavorite(fav);
                          setStudioOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 text-[#3B3631] dark:text-[#D9D2C7]"
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: fav.color, opacity: Math.max(0.4, fav.opacity) }}
                        />
                        <span className="capitalize">
                          {fav.highlightTag
                            ? HIGHLIGHT_TAG_META.find((t) => t.id === fav.highlightTag)?.short
                            : fav.markupStyle.slice(0, 4)}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="Remove saved highlighter"
                        onClick={() => onRemoveFavorite(fav.id)}
                        className="rounded-full p-0.5 text-[#8B8379] hover:text-[#6E2B2A]"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
