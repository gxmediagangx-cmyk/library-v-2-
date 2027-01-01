'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Check,
  CheckSquare,
  Copy,
  Files,
  GripHorizontal,
  Italic,
  List,
  MoreHorizontal,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import type { TextAlignMode, TextAnnotation, TextBackgroundStyle, TextFontFamily } from '@/lib/types';
import {
  computeClampedPopoverPosition,
  getFontFamilyClass,
  STICKY_CARD_COLORS,
  TEXT_INK_COLORS,
  toggleLinePrefix,
  type ClampedPopoverPosition,
} from '@/lib/studySpaceEngine';

interface RichTextNoteCardProps {
  note: TextAnnotation;
  displayX: number; // 0..1
  displayY: number; // 0..1
  stageWidth: number;
  stageHeight: number;
  isSelected: boolean;
  autoFocus?: boolean;
  isGhost?: boolean;
  eraserDeletesOnDown?: boolean;
  onSelect: () => void;
  onUpdate: (patch: Partial<TextAnnotation>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onBringFront: () => void;
  onSendBack: () => void;
  onDone?: () => void;
  onBlur?: () => void;
  onDragMoveDisplay?: (nx: number, ny: number) => void;
}

const NOTE_OPTIONS_WIDTH = 280;
const NOTE_OPTIONS_HEIGHT = 400;

export function RichTextNoteCard({
  note,
  displayX,
  displayY,
  stageWidth,
  stageHeight,
  isSelected,
  autoFocus = false,
  isGhost = false,
  eraserDeletesOnDown = false,
  onSelect,
  onUpdate,
  onDelete,
  onDuplicate,
  onBringFront,
  onSendBack,
  onDone,
  onBlur,
  onDragMoveDisplay,
}: RichTextNoteCardProps) {
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const optionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const optionsPopoverRef = useRef<HTMLDivElement | null>(null);
  const closeOptionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const optionsDialogId = `rich-text-options-${useId()}`;
  const [copied, setCopied] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<ClampedPopoverPosition>({
    top: 120,
    left: 16,
    width: NOTE_OPTIONS_WIDTH,
    maxHeight: 360,
  });

  const effectiveOptionsOpen = isSelected && optionsOpen;

  const updatePopoverPosition = useCallback(() => {
    const el = optionsBtnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    setMenuPos(
      computeClampedPopoverPosition({
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
        anchorLeft: rect.left,
        anchorRight: rect.right,
        preferredWidth: NOTE_OPTIONS_WIDTH,
        preferredHeight: NOTE_OPTIONS_HEIGHT,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        align: 'right',
      })
    );
  }, []);

  useEffect(() => {
    if (!autoFocus) return;
    const id = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [autoFocus]);

  useEffect(() => {
    if (!isSelected && optionsOpen) {
      queueMicrotask(() => setOptionsOpen(false));
    }
  }, [isSelected, optionsOpen]);

  useEffect(() => {
    if (!effectiveOptionsOpen) return;
    updatePopoverPosition();
    const focusRaf = requestAnimationFrame(() => {
      closeOptionsBtnRef.current?.focus();
    });

    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOptionsOpen(false);
        requestAnimationFrame(() => optionsBtnRef.current?.focus());
      }
    };
    const onPointerDownOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        optionsPopoverRef.current &&
        !optionsPopoverRef.current.contains(target) &&
        optionsBtnRef.current &&
        !optionsBtnRef.current.contains(target)
      ) {
        setOptionsOpen(false);
      }
    };
    const onViewportChange = () => updatePopoverPosition();

    window.addEventListener('keydown', onKeyCapture, true);
    window.addEventListener('mousedown', onPointerDownOutside);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      cancelAnimationFrame(focusRaf);
      window.removeEventListener('keydown', onKeyCapture, true);
      window.removeEventListener('mousedown', onPointerDownOutside);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [effectiveOptionsOpen, updatePopoverPosition]);

  const fontPx = Math.max(11, (note.fontSize / 1000) * Math.max(320, stageWidth));
  const bgStyle: React.CSSProperties = {};
  let bgClass = 'rounded-xl border';

  if (note.background === 'paper' || !note.background) {
    bgClass +=
      ' bg-[#FCFBF8]/96 border-[#DDD6C9] shadow-[0_4px_16px_rgba(38,35,32,0.08)]';
  } else if (note.background === 'tint') {
    bgClass += ' border-[#D8C597] shadow-[0_4px_16px_rgba(38,35,32,0.07)]';
    bgStyle.backgroundColor = note.cardColor || '#FAF3DE';
  } else if (note.background === 'callout') {
    bgClass +=
      ' bg-[#FCFBF8]/98 border-l-4 border-l-[#1F3F36] border-[#DDD6C9] shadow-[0_6px_18px_rgba(38,35,32,0.10)]';
  } else {
    bgClass += isSelected
      ? ' bg-transparent border-dashed border-[#A39B8F]/85'
      : ' bg-transparent border-transparent hover:border-dashed hover:border-[#A39B8F]/60';
  }

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(note.text || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDragPointerDown = (e: React.PointerEvent) => {
    if (eraserDeletesOnDown) {
      e.stopPropagation();
      onDelete();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: displayX,
      origY: displayY,
    };
    const w = Math.max(120, stageWidth);
    const h = Math.max(120, stageHeight);

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const nx = Math.max(0, Math.min(0.9, dragRef.current.origX + (ev.clientX - dragRef.current.startX) / w));
      const ny = Math.max(0, Math.min(0.92, dragRef.current.origY + (ev.clientY - dragRef.current.startY) / h));
      if (onDragMoveDisplay) onDragMoveDisplay(nx, ny);
      else onUpdate({ x: nx, y: ny });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleResizePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const w = Math.max(120, stageWidth);
    const h = Math.max(120, stageHeight);
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origW: note.width,
      origH: note.height || 0.12,
    };
    const onMove = (ev: PointerEvent) => {
      if (!resizeRef.current) return;
      const nw = Math.max(0.14, Math.min(0.94, resizeRef.current.origW + (ev.clientX - resizeRef.current.startX) / w));
      const nh = Math.max(0.05, Math.min(0.85, resizeRef.current.origH + (ev.clientY - resizeRef.current.startY) / h));
      onUpdate({
        width: Math.round(nw * 1000) / 1000,
        height: Math.round(nh * 1000) / 1000,
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleToggleOptions = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!effectiveOptionsOpen) {
      updatePopoverPosition();
      setOptionsOpen(true);
    } else {
      setOptionsOpen(false);
    }
  };

  const handleDoneClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOptionsOpen(false);
    textareaRef.current?.blur();
    onDone?.();
  };

  const safeLeftPct = Math.min(90, Math.max(0, displayX * 100));

  return (
    <div
      data-text-note="true"
      data-eraser-ghost={isGhost ? 'true' : undefined}
      className={`group absolute transition-shadow ${bgClass} ${
        isGhost
          ? 'opacity-35 ring-2 ring-[#6E2B2A]/60'
          : isSelected
          ? 'ring-2 ring-[#1F3F36]/40'
          : ''
      }`}
      style={{
        ...bgStyle,
        left: `${safeLeftPct}%`,
        top: `${Math.min(0.92, Math.max(0, displayY)) * 100}%`,
        width: `${Math.max(14, Math.min(96, note.width * 100))}%`,
        minWidth: isSelected ? Math.min(184, Math.max(150, stageWidth - 16)) : 140,
        maxWidth: `calc(100% - ${safeLeftPct}% - 4px)`,
        height: note.height ? `${Math.max(6, Math.min(85, note.height * 100))}%` : undefined,
        zIndex: isSelected ? 35 : 10 + (note.zIndex || 0),
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onPointerDown={(e) => {
        if (eraserDeletesOnDown) {
          e.stopPropagation();
          onDelete();
          return;
        }
        e.stopPropagation();
      }}
    >
      {isSelected && (
        <div
          data-testid="rich-text-toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="flex items-center justify-between gap-1 rounded-t-xl border-b border-[#E5DFD4] bg-[#FCFBF8]/95 px-1.5 py-1 text-[10px] text-[#555048] dark:border-[#2E2A24] dark:bg-[#1B1916]/95 dark:text-[#C4BCB0]"
        >
          {/* Dedicated Drag Handle — only this region moves the note */}
          <button
            type="button"
            data-testid="rich-text-drag-handle"
            aria-label="Drag to move note"
            title="Drag to move note"
            onPointerDown={handleDragPointerDown}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-6 shrink-0 cursor-grab items-center gap-1 rounded-md px-1.5 text-[#6B645A] touch-none hover:bg-[#ECE7DD] active:cursor-grabbing dark:text-[#AEA69A] dark:hover:bg-[#2A2620]"
          >
            <GripHorizontal className="h-3.5 w-3.5" />
            <span className="hidden text-[10px] font-medium sm:inline">Move</span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              ref={optionsBtnRef}
              type="button"
              data-testid="rich-text-options-btn"
              aria-label="Note options"
              aria-haspopup="dialog"
              aria-expanded={effectiveOptionsOpen}
              aria-controls={effectiveOptionsOpen ? optionsDialogId : undefined}
              title="Formatting, styles, and note actions"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleToggleOptions}
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
                effectiveOptionsOpen
                  ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                  : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#ECE7DD] dark:border-[#2E2A24] dark:bg-[#141210] dark:text-[#C4BCB0] dark:hover:bg-[#2A2620]'
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              data-testid="rich-text-done-btn"
              aria-label="Done editing note"
              title="Finish editing note and return to Pan"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleDoneClick}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-[#1F3F36] px-2 text-[10.5px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#163029] dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D8BB82]"
            >
              <Check className="h-3 w-3 shrink-0" />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}

      {/* Viewport-clamped Note Options Dialog (normal Tab order) */}
      {effectiveOptionsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={optionsPopoverRef}
            id={optionsDialogId}
            role="dialog"
            aria-label="Note options"
            data-testid="rich-text-options-popover"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
            }}
            className="study-scroll fixed z-50 overflow-y-auto rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3 text-[#262320] shadow-[0_18px_48px_rgba(38,35,32,0.2)] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#F2EFE7]"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
                Note Options
              </span>
              <button
                ref={closeOptionsBtnRef}
                type="button"
                aria-label="Close note options"
                onClick={() => {
                  setOptionsOpen(false);
                  requestAnimationFrame(() => optionsBtnRef.current?.focus());
                }}
                className="rounded-md p-1 text-[#736C62] hover:bg-[#F2EFE8] dark:text-[#AEA69A] dark:hover:bg-[#2A2620]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* Card Style */}
              <div>
                <p className="mb-1.5 text-[10px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Card Style
                </p>
                <div className="grid grid-cols-4 gap-1">
                  {(['paper', 'tint', 'callout', 'none'] as TextBackgroundStyle[]).map((bg) => {
                    const active = (note.background || 'paper') === bg;
                    return (
                      <button
                        key={bg}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdate({ background: bg })}
                        className={`rounded-lg border py-1 text-[10.5px] font-medium capitalize transition-colors ${
                          active
                            ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                        }`}
                      >
                        {bg === 'none' ? 'Plain' : bg === 'tint' ? 'Sticky' : bg}
                      </button>
                    );
                  })}
                </div>
                {note.background === 'tint' && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {STICKY_CARD_COLORS.map((hex) => {
                      const active = (note.cardColor || '#FAF3DE').toLowerCase() === hex.toLowerCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Card color ${hex}`}
                          aria-pressed={active}
                          onClick={() => onUpdate({ cardColor: hex })}
                          className={`h-5 w-5 rounded-full border transition-transform ${
                            active
                              ? 'scale-110 border-[#1F3F36] ring-2 ring-[#1F3F36]/30 dark:border-[#C9A96E]'
                              : 'border-black/20 hover:scale-105'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Font Family */}
              <div>
                <p className="mb-1.5 text-[10px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Font
                </p>
                <div className="grid grid-cols-3 gap-1">
                  {(['serif', 'sans', 'mono'] as TextFontFamily[]).map((fam) => {
                    const active = (note.fontFamily || 'serif') === fam;
                    return (
                      <button
                        key={fam}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdate({ fontFamily: fam })}
                        className={`rounded-lg border py-1 text-[10.5px] font-medium capitalize transition-colors ${
                          fam === 'serif' ? 'font-serif' : fam === 'mono' ? 'font-mono' : 'font-sans'
                        } ${
                          active
                            ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                        }`}
                      >
                        {fam}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Formatting & Lists */}
              <div>
                <p className="mb-1.5 text-[10px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Formatting
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    aria-label="Bold"
                    aria-pressed={note.fontWeight === 'bold'}
                    title="Bold"
                    onClick={() =>
                      onUpdate({ fontWeight: note.fontWeight === 'bold' ? 'normal' : 'bold' })
                    }
                    className={`rounded-lg border p-1.5 transition-colors ${
                      note.fontWeight === 'bold'
                        ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Italic"
                    aria-pressed={note.fontStyle === 'italic'}
                    title="Italic"
                    onClick={() =>
                      onUpdate({ fontStyle: note.fontStyle === 'italic' ? 'normal' : 'italic' })
                    }
                    className={`rounded-lg border p-1.5 transition-colors ${
                      note.fontStyle === 'italic'
                        ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Underline"
                    aria-pressed={Boolean(note.underline)}
                    title="Underline"
                    onClick={() => onUpdate({ underline: !note.underline })}
                    className={`rounded-lg border p-1.5 transition-colors ${
                      note.underline
                        ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                    }`}
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>

                  <span className="mx-0.5 h-4 w-px bg-[#DDD6C9] dark:bg-[#2E2A24]" />

                  <button
                    type="button"
                    aria-label={`Text alignment: ${note.textAlign || 'left'}. Activate to cycle alignment.`}
                    title="Cycle text alignment"
                    onClick={() => {
                      const order: TextAlignMode[] = ['left', 'center', 'right'];
                      const next = order[(order.indexOf(note.textAlign || 'left') + 1) % order.length];
                      onUpdate({ textAlign: next });
                    }}
                    className="rounded-lg border border-[#E2DCD0] bg-white p-1.5 text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    {note.textAlign === 'center' ? (
                      <AlignCenter className="h-3.5 w-3.5" />
                    ) : note.textAlign === 'right' ? (
                      <AlignRight className="h-3.5 w-3.5" />
                    ) : (
                      <AlignLeft className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle bullet list"
                    title="Toggle bullet list"
                    onClick={() => onUpdate({ text: toggleLinePrefix(note.text || '', 'bullet') })}
                    className="rounded-lg border border-[#E2DCD0] bg-white p-1.5 text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle checklist"
                    title="Toggle checklist"
                    onClick={() => onUpdate({ text: toggleLinePrefix(note.text || '', 'check') })}
                    className="rounded-lg border border-[#E2DCD0] bg-white p-1.5 text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Ink Color */}
              <div>
                <p className="mb-1.5 text-[10px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Ink Color
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TEXT_INK_COLORS.map((hex) => {
                    const active = note.color.toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Ink ${hex}`}
                        aria-pressed={active}
                        onClick={() => onUpdate({ color: hex })}
                        className={`h-5.5 w-5.5 rounded-full border transition-transform ${
                          active
                            ? 'scale-110 border-[#1F3F36] ring-2 ring-[#1F3F36]/35 dark:border-[#C9A96E]'
                            : 'border-black/20 hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Layering & Note Actions */}
              <div className="border-t border-[#ECE7DD] pt-2.5 dark:border-[#28241F]">
                <p className="mb-1.5 text-[10px] font-medium text-[#615A52] dark:text-[#AEA69A]">
                  Arrange & Actions
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onBringFront}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DCD0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <ArrowUpToLine className="h-3.5 w-3.5 shrink-0" />
                    <span>Bring forward</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSendBack}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DCD0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" />
                    <span>Send back</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DCD0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                    <span>{copied ? 'Copied!' : 'Copy text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOptionsOpen(false);
                      onDuplicate();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DCD0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]"
                  >
                    <Files className="h-3.5 w-3.5 shrink-0" />
                    <span>Duplicate</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOptionsOpen(false);
                    onDelete();
                  }}
                  className="mt-1.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#6E2B2A]/30 bg-[#FAF1F1] px-2 py-1.5 text-[11px] font-medium text-[#6E2B2A] hover:bg-[#6E2B2A]/12 dark:border-[#E5A3A1]/30 dark:bg-[#241615] dark:text-[#F0C2C1]"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Delete note</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <textarea
        ref={textareaRef}
        dir="auto"
        value={note.text}
        onChange={(e) => onUpdate({ text: e.target.value })}
        onFocus={onSelect}
        onBlur={() => onBlur?.()}
        onPointerDown={(e) => {
          if (eraserDeletesOnDown) {
            e.stopPropagation();
            onDelete();
            return;
          }
          e.stopPropagation();
        }}
        placeholder="Type your note..."
        rows={Math.max(2, note.text.split('\n').length)}
        className={`w-full resize-none bg-transparent px-2.5 py-2 leading-snug outline-none placeholder:text-[#9B9388] ${getFontFamilyClass(
          note.fontFamily
        )} ${note.height ? 'h-[calc(100%-34px)] overflow-y-auto' : ''}`}
        style={{
          color: note.color,
          fontSize: fontPx,
          fontWeight: note.fontWeight === 'bold' ? 700 : 400,
          fontStyle: note.fontStyle === 'italic' ? 'italic' : 'normal',
          textDecoration: note.underline ? 'underline' : 'none',
          textAlign: note.textAlign || 'left',
        }}
      />

      {isSelected && (
        <div
          role="presentation"
          title="Drag to resize note"
          data-testid="rich-text-resize-handle"
          onPointerDown={handleResizePointerDown}
          className="absolute right-0 bottom-0 h-3.5 w-3.5 cursor-nwse-resize rounded-br-xl border-r-2 border-b-2 border-[#1F3F36]/55"
        />
      )}
    </div>
  );
}
