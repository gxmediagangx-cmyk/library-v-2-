'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  CheckSquare,
  Copy,
  Files,
  Italic,
  List,
  Trash2,
  Underline,
} from 'lucide-react';
import type { TextAlignMode, TextAnnotation, TextBackgroundStyle, TextFontFamily } from '@/lib/types';
import {
  getFontFamilyClass,
  STICKY_CARD_COLORS,
  TEXT_INK_COLORS,
  toggleLinePrefix,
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
  onDragMoveDisplay?: (nx: number, ny: number) => void;
}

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
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    const id = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [autoFocus]);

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

  const handleHeaderPointerDown = (e: React.PointerEvent) => {
    if (eraserDeletesOnDown) {
      e.stopPropagation();
      onDelete();
      return;
    }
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
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleResizePointerDown = (e: React.PointerEvent) => {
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
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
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
        minWidth: isSelected ? Math.min(264, Math.max(168, stageWidth - 16)) : 160,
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
          onPointerDown={handleHeaderPointerDown}
          data-testid="rich-text-toolbar"
          className="flex cursor-move flex-wrap items-center gap-0.5 rounded-t-xl border-b border-[#E5DFD4] bg-[#FCFBF8]/95 px-1.5 py-1 text-[10px] text-[#555048]"
        >
          {(['paper', 'tint', 'callout', 'none'] as TextBackgroundStyle[]).map((bg) => (
            <button
              key={bg}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ background: bg });
              }}
              className={`rounded px-1 py-0.5 capitalize whitespace-nowrap ${
                (note.background || 'paper') === bg
                  ? 'bg-[#1F3F36] text-[#FAF8F4]'
                  : 'hover:bg-[#ECE7DD]'
              }`}
            >
              {bg === 'none' ? 'Plain' : bg === 'tint' ? 'Sticky' : bg}
            </button>
          ))}

          <span className="mx-0.5 h-3 w-px bg-[#DDD6C9]" />

          {(['serif', 'sans', 'mono'] as TextFontFamily[]).map((fam) => (
            <button
              key={fam}
              type="button"
              title={`${fam} font`}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ fontFamily: fam });
              }}
              className={`rounded px-1 py-0.5 text-[9.5px] font-medium whitespace-nowrap ${
                fam === 'serif' ? 'font-serif' : fam === 'mono' ? 'font-mono' : 'font-sans'
              } ${
                (note.fontFamily || 'serif') === fam
                  ? 'bg-[#1F3F36]/15 font-semibold text-[#1F3F36]'
                  : 'hover:bg-[#ECE7DD]'
              }`}
            >
              {fam === 'serif' ? 'Ser' : fam === 'sans' ? 'San' : 'Mon'}
            </button>
          ))}

          <span className="mx-0.5 h-3 w-px bg-[#DDD6C9]" />

          <button
            type="button"
            title="Bold"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate({ fontWeight: note.fontWeight === 'bold' ? 'normal' : 'bold' });
            }}
            className={`rounded p-0.5 ${
              note.fontWeight === 'bold' ? 'bg-[#1F3F36] text-white' : 'hover:bg-[#ECE7DD]'
            }`}
          >
            <Bold className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Italic"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate({ fontStyle: note.fontStyle === 'italic' ? 'normal' : 'italic' });
            }}
            className={`rounded p-0.5 ${
              note.fontStyle === 'italic' ? 'bg-[#1F3F36] text-white' : 'hover:bg-[#ECE7DD]'
            }`}
          >
            <Italic className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Underline"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate({ underline: !note.underline });
            }}
            className={`rounded p-0.5 ${
              note.underline ? 'bg-[#1F3F36] text-white' : 'hover:bg-[#ECE7DD]'
            }`}
          >
            <Underline className="h-3 w-3" />
          </button>

          <button
            type="button"
            title="Cycle text alignment"
            onClick={(e) => {
              e.stopPropagation();
              const order: TextAlignMode[] = ['left', 'center', 'right'];
              const next = order[(order.indexOf(note.textAlign || 'left') + 1) % order.length];
              onUpdate({ textAlign: next });
            }}
            className="rounded p-0.5 hover:bg-[#ECE7DD]"
          >
            {note.textAlign === 'center' ? (
              <AlignCenter className="h-3 w-3" />
            ) : note.textAlign === 'right' ? (
              <AlignRight className="h-3 w-3" />
            ) : (
              <AlignLeft className="h-3 w-3" />
            )}
          </button>

          <button
            type="button"
            title="Toggle bullet list"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate({ text: toggleLinePrefix(note.text || '', 'bullet') });
            }}
            className="rounded p-0.5 hover:bg-[#ECE7DD]"
          >
            <List className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Toggle checklist"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate({ text: toggleLinePrefix(note.text || '', 'check') });
            }}
            className="rounded p-0.5 hover:bg-[#ECE7DD]"
          >
            <CheckSquare className="h-3 w-3" />
          </button>

          <span className="mx-0.5 h-3 w-px bg-[#DDD6C9]" />

          {TEXT_INK_COLORS.slice(0, 4).map((hex) => (
            <button
              key={hex}
              type="button"
              title={`Ink ${hex}`}
              onClick={(e) => {
                e.stopPropagation();
                onUpdate({ color: hex });
              }}
              className={`h-3 w-3 rounded-full border ${
                note.color.toLowerCase() === hex.toLowerCase()
                  ? 'border-[#1F3F36] ring-1 ring-[#1F3F36]/40'
                  : 'border-black/20'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}

          {note.background === 'tint' &&
            STICKY_CARD_COLORS.slice(0, 4).map((hex) => (
              <button
                key={hex}
                type="button"
                title={`Card ${hex}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ cardColor: hex });
                }}
                className="h-3 w-3 rounded-sm border border-black/20"
                style={{ backgroundColor: hex }}
              />
            ))}

          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              title="Bring forward"
              onClick={(e) => {
                e.stopPropagation();
                onBringFront();
              }}
              className="rounded p-0.5 hover:bg-[#ECE7DD]"
            >
              <ArrowUpToLine className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Send back"
              onClick={(e) => {
                e.stopPropagation();
                onSendBack();
              }}
              className="rounded p-0.5 hover:bg-[#ECE7DD]"
            >
              <ArrowDownToLine className="h-3 w-3" />
            </button>
            <button
              type="button"
              title={copied ? 'Copied!' : 'Copy text'}
              onClick={handleCopy}
              className="rounded p-0.5 hover:bg-[#ECE7DD]"
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Duplicate note"
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate();
              }}
              className="rounded p-0.5 hover:bg-[#ECE7DD]"
            >
              <Files className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Delete note"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="rounded p-0.5 text-[#6E2B2A] hover:bg-[#6E2B2A]/10"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      <textarea
        ref={textareaRef}
        dir="auto"
        value={note.text}
        onChange={(e) => onUpdate({ text: e.target.value })}
        onFocus={onSelect}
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
        )} ${note.height ? 'h-[calc(100%-26px)] overflow-y-auto' : ''}`}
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
