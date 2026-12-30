'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronDown,
  Circle,
  Dot,
  Feather,
  Hand,
  Minus,
  MoveHorizontal,
  PenTool,
  Pencil,
  Plus,
  Square,
  Star,
  Wand2,
  X,
} from 'lucide-react';
import {
  PEN_COLORS,
  PEN_SIZE_PRESETS,
  type PenShape,
  type PenStyle,
  type SavedPenStyle,
} from '@/lib/types';

export interface PenFavoritePreset {
  id: string;
  color: string;
  width: number;
  opacity: number;
  style: SavedPenStyle;
}

interface PenToolbarControlsProps {
  penColor: string;
  onChangeColor: (color: string) => void;
  recentColors: string[];
  penWidth: number;
  onChangeWidth: (w: number) => void;
  penOpacity: number;
  onChangeOpacity: (op: number) => void;
  penStyle: PenStyle;
  onChangeStyle: (style: PenStyle) => void;
  penShape: PenShape;
  onChangeShape: (shape: PenShape) => void;
  smoothing: 0 | 1 | 2;
  onChangeSmoothing: (level: 0 | 1 | 2) => void;
  palmRejection: boolean;
  onTogglePalmRejection: (next: boolean) => void;
  favorites: PenFavoritePreset[];
  onSaveFavorite: () => void;
  onApplyFavorite: (preset: PenFavoritePreset) => void;
  onRemoveFavorite: (id: string) => void;
}

const PEN_STYLE_ITEMS: Array<{ id: PenStyle; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ballpoint', label: 'Ballpoint', icon: PenTool },
  { id: 'fountain', label: 'Fountain', icon: Feather },
  { id: 'pencil', label: 'Pencil', icon: Pencil },
  { id: 'dashed', label: 'Dashed', icon: Minus },
  { id: 'dotted', label: 'Dotted', icon: Dot },
  { id: 'laser', label: 'Laser', icon: Wand2 },
];

const PEN_SHAPE_ITEMS: Array<{ id: PenShape; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'free', label: 'Free', icon: Pencil },
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'arrow', label: 'Arrow', icon: ArrowRight },
  { id: 'doubleArrow', label: 'Double', icon: MoveHorizontal },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'ellipse', label: 'Oval', icon: Circle },
];

export function PenToolbarControls({
  penColor,
  onChangeColor,
  recentColors,
  penWidth,
  onChangeWidth,
  penOpacity,
  onChangeOpacity,
  penStyle,
  onChangeStyle,
  penShape,
  onChangeShape,
  smoothing,
  onChangeSmoothing,
  palmRejection,
  onTogglePalmRejection,
  favorites,
  onSaveFavorite,
  onApplyFavorite,
  onRemoveFavorite,
}: PenToolbarControlsProps) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 120, left: 16 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const openStudio = () => {
    if (studioOpen) {
      setStudioOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 280;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left));
      setMenuPos({ top: rect.bottom + 8, left });
    }
    setStudioOpen(true);
  };

  useEffect(() => {
    if (!studioOpen) return;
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStudioOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [studioOpen]);

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
      {/* Ink Color & Studio Trigger */}
      <button
        ref={triggerRef}
        type="button"
        data-testid="pen-studio-btn"
        onClick={openStudio}
        aria-label="Open pen color and ink studio"
        aria-expanded={studioOpen}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] px-1.5 text-[11px] font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7]"
      >
        <span
          className="h-4 w-4 rounded-full border border-black/20 shadow-inner"
          style={{ backgroundColor: penStyle === 'laser' ? '#EF4444' : penColor, opacity: penStyle === 'laser' ? 1 : penOpacity }}
        />
        <span className="font-mono text-[10px] tabular-nums text-[#615A52] dark:text-[#AEA69A]">
          {penStyle === 'laser' ? 'Laser' : `${Math.round(penOpacity * 100)}%`}
        </span>
        <ChevronDown className="h-3 w-3 text-[#736C62]" />
      </button>

      {/* Quick Inline Color Dots (desktop) */}
      <div className="hidden items-center gap-1 2xl:flex">
        {PEN_COLORS.slice(0, 5).map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Pen color ${c}`}
            onClick={() => {
              onChangeColor(c);
              if (penStyle === 'laser') onChangeStyle('ballpoint');
            }}
            className={`h-4.5 w-4.5 rounded-full transition-transform ${
              penColor.toLowerCase() === c.toLowerCase() && penStyle !== 'laser'
                ? 'scale-110 ring-2 ring-[#262320] ring-offset-1 ring-offset-[#F5F2EB] dark:ring-[#C9A96E] dark:ring-offset-[#161513]'
                : 'border border-black/20'
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      {/* Pen Style Selector */}
      <div
        role="group"
        aria-label="Pen style"
        className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        {PEN_STYLE_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            data-testid={`pen-style-${id}`}
            onClick={() => onChangeStyle(id)}
            aria-pressed={penStyle === id}
            title={id === 'laser' ? 'Laser pointer (fading temporary trail, L)' : label}
            className={`inline-flex h-6.5 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
              penStyle === id
                ? id === 'laser'
                  ? 'bg-[#B91C1C] text-white'
                  : 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            <Icon className="h-3 w-3 shrink-0" />
            <span className="hidden xl:inline">{label}</span>
          </button>
        ))}
      </div>

      {/* Shape Selector (hidden when Laser is active) */}
      {penStyle !== 'laser' && (
        <div
          role="group"
          aria-label="Pen shape"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] p-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]"
        >
          {PEN_SHAPE_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`pen-shape-${id}`}
              onClick={() => onChangeShape(id)}
              aria-pressed={penShape === id}
              title={
                id === 'free'
                  ? 'Freehand (hold still at end to snap straight line)'
                  : `${label} (hold Shift for exact angle / square / circle)`
              }
              className={`inline-flex h-6.5 w-6 items-center justify-center rounded-lg transition-all ${
                penShape === id
                  ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
              }`}
            >
              <Icon className="h-3 w-3" />
            </button>
          ))}
        </div>
      )}

      {/* Nib Size Presets + Slider (always accessible on ALL screen sizes!) */}
      <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-1 py-0.5 dark:border-[#2C2822] dark:bg-[#1B1916]">
        {PEN_SIZE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChangeWidth(preset.width)}
            aria-pressed={Math.abs(penWidth - preset.width) < 0.4}
            title={`${preset.label} nib (${preset.width}px)`}
            className={`inline-flex h-6 min-w-5.5 items-center justify-center rounded-md px-1 font-mono text-[10px] font-medium transition-colors ${
              Math.abs(penWidth - preset.width) < 0.4
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
            }`}
          >
            {preset.label}
          </button>
        ))}
        <input
          type="range"
          min={1}
          max={18}
          step={0.5}
          value={penWidth}
          onChange={(e) => onChangeWidth(Number(e.target.value))}
          aria-label="Pen thickness"
          className="ml-1 w-14 accent-[#1F3F36] 2xl:w-20 dark:accent-[#C9A96E]"
        />
        <span className="w-5.5 text-right font-mono text-[10px] text-[#736C62] tabular-nums dark:text-[#A39B8F]">
          {penWidth}
        </span>
      </div>

      {/* Portal Ink Studio Popover (never clipped by scrollable toolbar!) */}
      {studioOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid="pen-studio-popover"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-[280px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-4 shadow-[0_18px_48px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Ink Studio
              </span>
              <button
                type="button"
                aria-label="Close ink studio"
                onClick={() => setStudioOpen(false)}
                className="rounded-md p-0.5 text-[#736C62] hover:bg-[#F2EFE8] dark:hover:bg-[#24211C]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Curated Archival Swatches */}
            <div className="mt-3 grid grid-cols-8 gap-1.5">
              {PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Select ink ${c}`}
                  onClick={() => {
                    onChangeColor(c);
                    if (penStyle === 'laser') onChangeStyle('ballpoint');
                  }}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    penColor.toLowerCase() === c.toLowerCase()
                      ? 'scale-110 ring-2 ring-[#262320] ring-offset-2 ring-offset-[#FCFBF8] dark:ring-[#C9A96E] dark:ring-offset-[#1B1916]'
                      : 'border border-black/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>

            {/* Custom Color Picker */}
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#131210]">
              <input
                type="color"
                aria-label="Custom ink color"
                value={penColor}
                onChange={(e) => {
                  onChangeColor(e.target.value);
                  if (penStyle === 'laser') onChangeStyle('ballpoint');
                }}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span className="flex-1 font-mono text-[11px] uppercase text-[#4A443C] dark:text-[#C4BCB0]">
                {penColor}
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
                      aria-label={`Recent color ${c}`}
                      onClick={() => onChangeColor(c)}
                      className="h-5 w-5 rounded-full border border-black/20 hover:scale-110 transition-transform"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Opacity Slider */}
            <div className="mt-3.5">
              <div className="flex items-center justify-between text-[11px] text-[#615A52] dark:text-[#AEA69A]">
                <span>Opacity</span>
                <span className="font-mono tabular-nums">{Math.round(penOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={penOpacity}
                onChange={(e) => onChangeOpacity(Number(e.target.value))}
                aria-label="Pen opacity"
                className="mt-1 w-full accent-[#1F3F36] dark:accent-[#C9A96E]"
              />
            </div>

            {/* Smoothing Control */}
            <div className="mt-3.5">
              <span className="text-[11px] text-[#615A52] dark:text-[#AEA69A]">Smoothing</span>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-0.5 dark:border-[#2C2822] dark:bg-[#131210]">
                {(
                  [
                    { level: 0, label: 'Raw' },
                    { level: 1, label: 'Balanced' },
                    { level: 2, label: 'Smooth' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => onChangeSmoothing(item.level)}
                    aria-pressed={smoothing === item.level}
                    className={`rounded-lg py-1 text-[10px] font-medium transition-colors ${
                      smoothing === item.level
                        ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'text-[#615A52] hover:bg-[#EAE5DC] dark:text-[#AEA69A]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Palm Rejection Toggle */}
            <button
              type="button"
              onClick={() => onTogglePalmRejection(!palmRejection)}
              aria-pressed={palmRejection}
              className={`mt-3.5 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-[11px] transition-colors ${
                palmRejection
                  ? 'border-[#1F3F36]/50 bg-[#1F3F36]/8 text-[#1F3F36] dark:border-[#C9A96E]/60 dark:bg-[#C9A96E]/12 dark:text-[#C9A96E]'
                  : 'border-[#E2DCD0] bg-[#FFFFFF] text-[#4A443C] dark:border-[#2C2822] dark:bg-[#131210] dark:text-[#C4BCB0]'
              }`}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Hand className="h-3.5 w-3.5" />
                Stylus only (fingers scroll)
              </span>
              <span className="font-mono text-[10px]">{palmRejection ? 'ON' : 'OFF'}</span>
            </button>

            {/* Saved Favorite Ink Presets */}
            <div className="mt-3.5 border-t border-[#ECE7DD] pt-3 dark:border-[#28241F]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[10px] font-medium text-[#736C62] dark:text-[#A39B8F]">
                  <Star className="h-3 w-3" />
                  Saved pens
                </span>
                {penStyle !== 'laser' && (
                  <button
                    type="button"
                    data-testid="save-pen-preset-btn"
                    onClick={onSaveFavorite}
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#F2EFE8] px-1.5 py-0.5 text-[10px] font-medium text-[#262320] hover:bg-[#E5DFD4] dark:bg-[#24211C] dark:text-[#F2EFE7]"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    Save
                  </button>
                )}
              </div>
              {favorites.length === 0 ? (
                <p className="mt-1.5 text-[10px] text-[#8B8379] dark:text-[#8E867B]">
                  Save your favorite color + nib combinations for one-tap access.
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
                          className="h-3 w-3 rounded-full border border-black/20"
                          style={{ backgroundColor: fav.color, opacity: fav.opacity }}
                        />
                        <span className="capitalize">{fav.style.slice(0, 4)}</span>
                        <span className="font-mono text-[#8E7043]">{fav.width}</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Remove saved pen"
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
