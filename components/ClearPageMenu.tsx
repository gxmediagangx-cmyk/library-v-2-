'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Highlighter, PenTool, Trash2, Type } from 'lucide-react';

interface ClearPageMenuProps {
  penCount: number;
  highlightCount: number;
  textCount: number;
  onClearLayer: (layer: 'pen' | 'highlighter' | 'text' | 'all') => void;
}

export function ClearPageMenu({
  penCount,
  highlightCount,
  textCount,
  onClearLayer,
}: ClearPageMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 100, left: 100 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const total = penCount + highlightCount + textCount;

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 228;
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
      setPos({ top: rect.bottom + 8, left });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(t) &&
        triggerRef.current &&
        !triggerRef.current.contains(t)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handlePick = (layer: 'pen' | 'highlighter' | 'text' | 'all') => {
    onClearLayer(layer);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="clear-page-menu-btn"
        onClick={toggle}
        disabled={total === 0}
        aria-label="Clear annotations on this page"
        aria-expanded={open}
        title="Clear page layer (undoable)"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD6C9] bg-[#FCFBF8] text-[#615A52] transition-colors hover:border-[#6E2B2A] hover:text-[#6E2B2A] disabled:opacity-35 dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#AEA69A]"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            data-testid="clear-page-popover"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-[228px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-2 shadow-[0_18px_48px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Clear on this page
            </p>
            <div className="space-y-0.5">
              <button
                type="button"
                data-testid="clear-layer-pen"
                disabled={penCount === 0}
                onClick={() => handlePick('pen')}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[#262320] transition-colors hover:bg-[#F2EFE8] disabled:opacity-35 dark:text-[#F2EFE7] dark:hover:bg-[#24211C]"
              >
                <span className="flex items-center gap-2">
                  <PenTool className="h-3.5 w-3.5 text-[#736C62]" />
                  Clear ink only
                </span>
                <span className="font-mono text-[10px] text-[#736C62] tabular-nums">{penCount}</span>
              </button>
              <button
                type="button"
                data-testid="clear-layer-highlighter"
                disabled={highlightCount === 0}
                onClick={() => handlePick('highlighter')}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[#262320] transition-colors hover:bg-[#F2EFE8] disabled:opacity-35 dark:text-[#F2EFE7] dark:hover:bg-[#24211C]"
              >
                <span className="flex items-center gap-2">
                  <Highlighter className="h-3.5 w-3.5 text-[#736C62]" />
                  Clear highlights only
                </span>
                <span className="font-mono text-[10px] text-[#736C62] tabular-nums">
                  {highlightCount}
                </span>
              </button>
              <button
                type="button"
                data-testid="clear-layer-text"
                disabled={textCount === 0}
                onClick={() => handlePick('text')}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[#262320] transition-colors hover:bg-[#F2EFE8] disabled:opacity-35 dark:text-[#F2EFE7] dark:hover:bg-[#24211C]"
              >
                <span className="flex items-center gap-2">
                  <Type className="h-3.5 w-3.5 text-[#736C62]" />
                  Clear text notes only
                </span>
                <span className="font-mono text-[10px] text-[#736C62] tabular-nums">{textCount}</span>
              </button>
              <div className="my-1 border-t border-[#ECE7DD] dark:border-[#28241F]" />
              <button
                type="button"
                data-testid="clear-layer-all"
                onClick={() => handlePick('all')}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-[#6E2B2A] transition-colors hover:bg-[#6E2B2A]/8 dark:text-[#E5989B]"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear everything
                </span>
                <span className="font-mono text-[10px] tabular-nums">{total}</span>
              </button>
            </div>
            <p className="mt-1 px-2.5 pb-1 text-[10px] text-[#8B8379] dark:text-[#8E867B]">
              Undo anytime with Ctrl+Z.
            </p>
          </div>,
          document.body
        )}
    </>
  );
}
