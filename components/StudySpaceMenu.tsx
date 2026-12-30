'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Columns2,
  FilePlus2,
  Layers,
  Link2,
  PanelLeft,
  PanelRight,
  Pin,
} from 'lucide-react';
import type { PaperStyle } from '@/lib/types';

interface StudySpaceMenuProps {
  leftMarginEnabled: boolean;
  rightMarginEnabled: boolean;
  splitOpen: boolean;
  calloutMode: boolean;
  stickyPinMode: boolean;
  stickyCount: number;
  onToggleLeftMargin: () => void;
  onToggleRightMargin: () => void;
  onToggleSplit: () => void;
  onToggleCalloutMode: () => void;
  onToggleStickyPinMode: () => void;
  onCreateSheet: (paperStyle: PaperStyle, heightScale: number) => void;
}

export function StudySpaceMenu({
  leftMarginEnabled,
  rightMarginEnabled,
  splitOpen,
  calloutMode,
  stickyPinMode,
  stickyCount,
  onToggleLeftMargin,
  onToggleRightMargin,
  onToggleSplit,
  onToggleCalloutMode,
  onToggleStickyPinMode,
  onCreateSheet,
}: StudySpaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 64, left: 200 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const hasActiveSpace =
    leftMarginEnabled ||
    rightMarginEnabled ||
    splitOpen ||
    calloutMode ||
    stickyPinMode;

  const toggleMenu = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 264;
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

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="study-space-menu-btn"
        onClick={toggleMenu}
        aria-expanded={open}
        title="Writing space: Side margins, Sticky sheets, Callout dots, and Solving Sheet shortcuts"
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
          hasActiveSpace || open
            ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
            : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#35312C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1B1916] dark:text-[#DED7CC]'
        }`}
      >
        <Layers className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden md:inline">Space</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            data-testid="study-space-popover"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-[264px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3 shadow-[0_20px_50px_rgba(38,35,32,0.2)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <p className="mb-2 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Page Margins
            </p>

            <div className="mb-2.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="toggle-left-margin"
                aria-pressed={leftMarginEnabled}
                onClick={onToggleLeftMargin}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-medium transition-colors ${
                  leftMarginEnabled
                    ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                }`}
              >
                <PanelLeft className="h-3.5 w-3.5" />
                Left Margin
              </button>
              <button
                type="button"
                data-testid="toggle-right-margin"
                aria-pressed={rightMarginEnabled}
                onClick={onToggleRightMargin}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-medium transition-colors ${
                  rightMarginEnabled
                    ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'border-[#E2DCD0] bg-white text-[#4A443C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:bg-[#141210] dark:text-[#C4BCB0]'
                }`}
              >
                <PanelRight className="h-3.5 w-3.5" />
                Right Margin
              </button>
            </div>

            <div className="space-y-1 border-t border-[#E5DFD4] pt-2.5 dark:border-[#2C2822]">
              <p className="mb-1 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8A8276]">
                Place on PDF Page
              </p>
              <button
                type="button"
                data-testid="toggle-sticky-pin-mode-btn"
                aria-pressed={stickyPinMode}
                onClick={() => {
                  onToggleStickyPinMode();
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                  stickyPinMode
                    ? 'bg-[#8C6D3F] text-[#FAF8F4]'
                    : 'text-[#2E2A25] hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Pin className={`h-3.5 w-3.5 ${stickyPinMode ? '' : 'text-[#8C6D3F]'}`} />
                  {stickyPinMode ? 'Cancel Sticky Placement' : 'Place Sticky Sheet'}
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    stickyPinMode ? 'text-[#FAF8F4]/80' : 'text-[#8F877B]'
                  }`}
                >
                  {stickyCount}
                </span>
              </button>

              <button
                type="button"
                data-testid="toggle-callout-mode-btn"
                aria-pressed={calloutMode}
                onClick={() => {
                  onToggleCalloutMode();
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                  calloutMode
                    ? 'bg-[#8C6D3F] text-[#FAF8F4]'
                    : 'text-[#2E2A25] hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Link2 className="h-3.5 w-3.5" />
                  {calloutMode ? 'Cancel Callout Placement' : 'Place Callout Dot'}
                </span>
              </button>
            </div>

            <div className="mt-2.5 space-y-1 border-t border-[#E5DFD4] pt-2.5 dark:border-[#2C2822]">
              <p className="mb-1 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8A8276]">
                Solving Sheets
              </p>
              <button
                type="button"
                data-testid="toggle-scratchpad-btn"
                aria-pressed={splitOpen}
                onClick={() => {
                  onToggleSplit();
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                  splitOpen
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#2E2A25] hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Columns2 className="h-3.5 w-3.5" />
                  {splitOpen ? 'Hide Split View' : 'Open Split View'}
                </span>
              </button>

              <button
                type="button"
                data-testid="space-new-sheet-shortcut-btn"
                onClick={() => {
                  onCreateSheet('lined', 2);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#2E2A25] transition-colors hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]"
              >
                <span className="flex items-center gap-2">
                  <FilePlus2 className="h-3.5 w-3.5 text-[#1F3F36] dark:text-[#C9A96E]" />
                  New Lined Sheet
                </span>
                <span className="shrink-0 text-[10px] text-[#8F877B]">
                  {splitOpen ? 'in Split' : 'Full page'}
                </span>
              </button>
              <p className="px-2.5 pt-0.5 text-[10px] leading-snug text-[#8A8276]">
                Switch sheets, pick paper style, or recover archived sheets from the bar above the page.
              </p>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
