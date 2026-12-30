'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FilePlus2,
  Layers,
  Link2,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Pin,
} from 'lucide-react';
import type { PaperStyle, SolvingSheetRecord } from '@/lib/types';
import { PAPER_STYLE_OPTIONS } from '@/lib/studySpaceEngine';

interface StudySpaceMenuProps {
  leftMarginEnabled: boolean;
  rightMarginEnabled: boolean;
  scratchpadOpen: boolean;
  calloutMode: boolean;
  stickyCount: number;
  sheets: SolvingSheetRecord[];
  activeSheetId: string | null;
  onToggleLeftMargin: () => void;
  onToggleRightMargin: () => void;
  onToggleScratchpad: () => void;
  onToggleCalloutMode: () => void;
  onAddStickyPin: () => void;
  onInsertFullPageSheet: (paperStyle: PaperStyle) => void;
  onSelectFullPageSheet: (id: string | null) => void;
}

export function StudySpaceMenu({
  leftMarginEnabled,
  rightMarginEnabled,
  scratchpadOpen,
  calloutMode,
  stickyCount,
  sheets,
  activeSheetId,
  onToggleLeftMargin,
  onToggleRightMargin,
  onToggleScratchpad,
  onToggleCalloutMode,
  onAddStickyPin,
  onInsertFullPageSheet,
  onSelectFullPageSheet,
}: StudySpaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 64, left: 200 });
  const [newPagePaper, setNewPagePaper] = useState<PaperStyle>('lined');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const hasActiveSpace =
    leftMarginEnabled ||
    rightMarginEnabled ||
    scratchpadOpen ||
    calloutMode ||
    activeSheetId !== null;

  const toggleMenu = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = 276;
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
        title="Add writing space: Side margins, Sticky Pin sheets, Callout dots, Scratchpad, Extra Study Pages"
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
            className="fixed z-50 w-[276px] rounded-2xl border border-[#DDD6C9] bg-[#FCFBF8] p-3 shadow-[0_20px_50px_rgba(38,35,32,0.2)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <p className="mb-2 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Extra Writing Space
            </p>

            <div className="mb-2.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="toggle-left-margin"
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

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  onAddStickyPin();
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs text-[#2E2A25] transition-colors hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]"
              >
                <span className="flex items-center gap-2">
                  <Pin className="h-3.5 w-3.5 text-[#8C6D3F]" />
                  Drop Sticky Pin Sheet
                </span>
                <span className="font-mono text-[10px] text-[#8F877B]">{stickyCount}</span>
              </button>

              <button
                type="button"
                data-testid="toggle-callout-mode-btn"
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
                  {calloutMode ? 'Click PDF to drop Callout' : 'Add Callout Connector Dot'}
                </span>
              </button>

              <button
                type="button"
                data-testid="toggle-scratchpad-btn"
                onClick={() => {
                  onToggleScratchpad();
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                  scratchpadOpen
                    ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                    : 'text-[#2E2A25] hover:bg-[#F2EFE8] dark:text-[#E7E1D7] dark:hover:bg-[#25221D]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <NotebookPen className="h-3.5 w-3.5" />
                  {scratchpadOpen ? 'Hide Split Scratchpad' : 'Open Split Scratchpad'}
                </span>
              </button>
            </div>

            <div className="mt-2.5 border-t border-[#E5DFD4] pt-2.5 dark:border-[#2C2822]">
              <p className="mb-1.5 text-[10px] font-medium tracking-wider uppercase text-[#8A8276]">
                Insert Study Page After This Page
              </p>
              <div className="mb-2 grid grid-cols-4 gap-1">
                {PAPER_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNewPagePaper(opt.id)}
                    className={`rounded-lg py-1 text-[10px] font-medium transition-colors ${
                      newPagePaper === opt.id
                        ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                        : 'border border-[#E2DCD0] text-[#615A52] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:text-[#AEA69A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="insert-extra-page-btn"
                onClick={() => {
                  onInsertFullPageSheet(newPagePaper);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#1F3F36] px-3 py-2 text-xs font-medium text-[#FAF8F4] hover:opacity-95 dark:bg-[#C9A96E] dark:text-[#131210]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Insert {newPagePaper} page
              </button>

              {sheets.length > 0 && (
                <div className="mt-2 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectFullPageSheet(null);
                      setOpen(false);
                    }}
                    className={`w-full rounded-lg px-2 py-1 text-left text-[11px] font-medium ${
                      activeSheetId === null
                        ? 'bg-[#ECE7DD] text-[#1F3F36] dark:bg-[#2A2620] dark:text-[#C9A96E]'
                        : 'text-[#615A52] hover:bg-[#F2EFE8] dark:text-[#AEA69A]'
                    }`}
                  >
                    Back to PDF Page
                  </button>
                  {sheets.map((sheet, i) => (
                    <button
                      key={sheet.id}
                      type="button"
                      onClick={() => {
                        onSelectFullPageSheet(sheet.id);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11px] ${
                        activeSheetId === sheet.id
                          ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                          : 'text-[#4A443C] hover:bg-[#F2EFE8] dark:text-[#C4BCB0]'
                      }`}
                    >
                      <span className="truncate">{sheet.title || `Sheet ${i + 1}`}</span>
                      <span className="ml-2 shrink-0 font-mono text-[9.5px] opacity-75">
                        {sheet.paperStyle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
