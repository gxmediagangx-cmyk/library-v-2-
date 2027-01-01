'use client';

import React, { useCallback, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  BoxSelect,
  Highlighter,
  Minus,
  Strikethrough,
  Trash2,
  Underline,
  Waves,
  X,
} from 'lucide-react';
import {
  HIGHLIGHT_COLORS,
  HIGHLIGHT_TAG_META,
  type HighlightTag,
  type MarkupStyle,
  type StrokeAnnotation,
} from '@/lib/types';

interface HighlightEditPopoverProps {
  stroke: StrokeAnnotation;
  anchorRect: { left: number; top: number; bottom: number; width: number };
  onUpdate: (patch: Partial<StrokeAnnotation>) => void;
  onDelete: () => void;
  onClose: () => void;
}

const STYLE_OPTIONS: Array<{
  id: MarkupStyle;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'highlight', label: 'Highlight', icon: Highlighter },
  { id: 'underline', label: 'Underline', icon: Underline },
  { id: 'doubleUnderline', label: 'Double', icon: Minus },
  { id: 'squiggly', label: 'Squiggly', icon: Waves },
  { id: 'strikethrough', label: 'Strike', icon: Strikethrough },
  { id: 'area', label: 'Area', icon: BoxSelect },
];

export function HighlightEditPopover({
  stroke,
  anchorRect,
  onUpdate,
  onDelete,
  onClose,
}: HighlightEditPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const dialogId = `highlight-edit-${useId()}`;

  const handleCloseWithFocus = useCallback(() => {
    const prev = prevFocusRef.current;
    onClose();
    requestAnimationFrame(() => {
      if (prev && prev.isConnected && !ref.current?.contains(prev)) {
        prev.focus();
      }
    });
  }, [onClose]);

  useEffect(() => {
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      !ref.current?.contains(document.activeElement)
    ) {
      prevFocusRef.current = document.activeElement;
    }
    const focusRaf = requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleCloseWithFocus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      cancelAnimationFrame(focusRaf);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [handleCloseWithFocus, onClose]);

  if (typeof document === 'undefined') return null;

  const popW = 280;
  const popH = 310;
  const left = Math.max(
    12,
    Math.min(window.innerWidth - popW - 12, anchorRect.left + anchorRect.width / 2 - popW / 2)
  );
  const spaceBelow = window.innerHeight - anchorRect.bottom;
  const top =
    spaceBelow > popH + 16
      ? anchorRect.bottom + 8
      : Math.max(12, anchorRect.top - popH - 8);

  const currentStyle: MarkupStyle = stroke.markupStyle || 'highlight';

  return createPortal(
    <div
      ref={ref}
      id={dialogId}
      role="dialog"
      aria-label="Edit highlight"
      data-testid="highlight-edit-popover"
      style={{ top, left }}
      className="fixed z-50 w-[280px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3.5 shadow-[0_18px_48px_rgba(38,35,32,0.20)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
          Edit Highlight
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="delete-highlight-btn"
            aria-label="Delete highlight"
            onClick={onDelete}
            className="rounded-md p-1 text-[#736C62] hover:bg-[#6E2B2A]/10 hover:text-[#6E2B2A]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close highlight editor"
            onClick={handleCloseWithFocus}
            className="rounded-md p-1 text-[#736C62] hover:bg-[#F2EFE8] dark:hover:bg-[#24211C]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Colors */}
      <div className="mt-2.5 flex items-center gap-1.5">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Change highlight color to ${c}`}
            onClick={() => onUpdate({ color: c })}
            className={`h-5 w-5 rounded-full transition-transform ${
              stroke.color.toLowerCase() === c.toLowerCase()
                ? 'scale-110 ring-2 ring-[#262320] ring-offset-1 ring-offset-[#FCFBF8] dark:ring-[#C9A96E] dark:ring-offset-[#1B1916]'
                : 'border border-black/15'
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
        <input
          type="color"
          aria-label="Custom color for this highlight"
          value={stroke.color}
          onChange={(e) => onUpdate({ color: e.target.value })}
          className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
        />
      </div>

      {/* Markup Style Switcher */}
      <div className="mt-2.5 grid grid-cols-6 gap-1 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-0.5 dark:border-[#2C2822] dark:bg-[#131210]">
        {STYLE_OPTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={currentStyle === id}
            onClick={() =>
              onUpdate({
                markupStyle: id,
                opacity:
                  id === 'highlight' ? 0.42 : id === 'area' ? 0.26 : 0.92,
              })
            }
            className={`inline-flex h-6.5 items-center justify-center rounded-lg transition-colors ${
              currentStyle === id
                ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                : 'text-[#615A52] hover:bg-[#EAE5DC] dark:text-[#AEA69A]'
            }`}
          >
            <Icon className="h-3 w-3" />
          </button>
        ))}
      </div>

      {/* Meaning Tags */}
      <div className="mt-2.5 flex flex-wrap gap-1">
        {HIGHLIGHT_TAG_META.map((t) => {
          const active = stroke.highlightTag === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                onUpdate({
                  highlightTag: active ? undefined : (t.id as HighlightTag),
                })
              }
              aria-pressed={active}
              className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'border-[#DDD6C9] bg-[#FFFFFF] text-[#615A52] dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#AEA69A]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Extracted Quote Preview */}
      {stroke.quote && (
        <blockquote className="mt-2.5 max-h-16 overflow-y-auto rounded-lg border-l-2 bg-[#F5F2EB] px-2.5 py-1.5 text-[11px] leading-snug italic text-[#4A443C] dark:bg-[#131210] dark:text-[#C4BCB0]" style={{ borderColor: stroke.color }}>
          &ldquo;{stroke.quote}&rdquo;
        </blockquote>
      )}

      {/* Quick Margin Comment */}
      <textarea
        data-testid="highlight-comment-input"
        value={stroke.comment ?? ''}
        onChange={(e) => onUpdate({ comment: e.target.value })}
        placeholder="Add a note about this highlight..."
        rows={3}
        className="mt-2.5 w-full resize-none rounded-xl border border-[#E5DFD4] bg-[#FFFFFF] p-2.5 text-xs leading-relaxed text-[#262320] focus:border-[#1F3F36] focus:outline-none dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
      />
    </div>,
    document.body
  );
}
