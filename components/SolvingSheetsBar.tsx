'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Columns2,
  FilePlus2,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { PaperStyle, SolvingSheetRecord } from '@/lib/types';
import { PAPER_STYLE_OPTIONS } from '@/lib/studySpaceEngine';
import { hasSheetContent, normalizeSheetHeightPreset, SHEET_HEIGHT_PRESETS } from '@/lib/unifiedSheets';

interface SolvingSheetsBarProps {
  pageNumber: number;
  sheets: SolvingSheetRecord[];
  archivedSheets: SolvingSheetRecord[];
  activeSheetId: string | null;
  splitSheetId?: string | null;
  splitOpen: boolean;
  onSelectPdfPage: () => void;
  onSelectSheet: (sheetId: string) => void;
  onCreateSheet: (paperStyle: PaperStyle, heightScale: number) => void;
  onToggleSplit: () => void;
  onRestoreSheet: (sheetId: string) => void;
}

export function SolvingSheetsBar({
  pageNumber,
  sheets,
  archivedSheets,
  activeSheetId,
  splitSheetId = null,
  splitOpen,
  onSelectPdfPage,
  onSelectSheet,
  onCreateSheet,
  onToggleSplit,
  onRestoreSheet,
}: SolvingSheetsBarProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>('lined');
  const [heightScale, setHeightScale] = useState<number>(2);
  const [menuPos, setMenuPos] = useState({ top: 96, left: 16 });
  const addBtnRef = useRef<HTMLButtonElement | null>(null);
  const recoverBtnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!addOpen && !recoverOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(target) &&
        (!addBtnRef.current || !addBtnRef.current.contains(target)) &&
        (!recoverBtnRef.current || !recoverBtnRef.current.contains(target))
      ) {
        setAddOpen(false);
        setRecoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAddOpen(false);
        setRecoverOpen(false);
      }
    };
    const onViewportChange = () => {
      setAddOpen(false);
      setRecoverOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [addOpen, recoverOpen]);

  const computePopoverPos = (rect: DOMRect, width: number, estimatedHeight: number, alignRight: boolean) => {
    const left = Math.max(
      12,
      Math.min(window.innerWidth - width - 12, alignRight ? rect.right - width : rect.left)
    );
    const fitsBelow = rect.bottom + 6 + estimatedHeight <= window.innerHeight - 12;
    const top = fitsBelow
      ? rect.bottom + 6
      : Math.max(12, rect.top - estimatedHeight - 6);
    return { top, left };
  };

  const openAddMenu = () => {
    if (addOpen) {
      setAddOpen(false);
      return;
    }
    setRecoverOpen(false);
    const el = addBtnRef.current;
    if (el) {
      setMenuPos(computePopoverPos(el.getBoundingClientRect(), 236, 210, false));
    }
    setAddOpen(true);
  };

  const openRecoverMenu = () => {
    if (recoverOpen) {
      setRecoverOpen(false);
      return;
    }
    setAddOpen(false);
    const el = recoverBtnRef.current;
    if (el) {
      setMenuPos(computePopoverPos(el.getBoundingClientRect(), 240, 220, true));
    }
    setRecoverOpen(true);
  };

  return (
    <div
      data-testid="solving-sheets-bar"
      className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-[#E5DFD4] bg-[#F4F0E7]/95 px-2.5 py-1.5 backdrop-blur-sm sm:px-4 dark:border-[#26231E] dark:bg-[#161411]/95"
    >
      <button
        type="button"
        data-testid="sheet-tab-pdf"
        onClick={onSelectPdfPage}
        className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
          activeSheetId === null
            ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
            : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1F1C18] dark:text-[#CFC8BC]'
        }`}
      >
        <BookOpen className="h-3 w-3 shrink-0" />
        p. {pageNumber}
      </button>

      {sheets.length > 0 && (
        <span className="h-4 w-px shrink-0 bg-[#DDD6C9] dark:bg-[#2C2822]" aria-hidden="true" />
      )}

      {sheets.map((sheet, idx) => {
        const isFullActive = activeSheetId === sheet.id;
        const isSplitActive = splitOpen && !isFullActive && splitSheetId === sheet.id;
        const filled = hasSheetContent(sheet);
        const presetScale = normalizeSheetHeightPreset(sheet.heightScale);
        return (
          <button
            key={sheet.id}
            type="button"
            data-testid={`sheet-tab-${idx}`}
            onClick={() => onSelectSheet(sheet.id)}
            title={`${sheet.title} · ${sheet.paperStyle} · ${presetScale}× height${
              isSplitActive ? ' (open in Split view)' : ''
            }`}
            className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
              isFullActive
                ? 'border-[#1F3F36] bg-[#1F3F36] text-[#FAF8F4] dark:border-[#C9A96E] dark:bg-[#C9A96E] dark:text-[#131210]'
                : isSplitActive
                ? 'border-[#8C6D3F] bg-[#FAF3DE] text-[#6C5123] dark:border-[#C9A96E] dark:bg-[#282214] dark:text-[#DFC487]'
                : 'border-[#DDD6C9] bg-[#FFFFFF] text-[#3C3731] hover:border-[#8C6D3F] dark:border-[#2E2A24] dark:bg-[#1F1C18] dark:text-[#D5CEC2] dark:hover:border-[#C9A96E]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                filled
                  ? isFullActive
                    ? 'bg-[#C9A96E] dark:bg-[#1F3F36]'
                    : 'bg-[#1F3F36] dark:bg-[#C9A96E]'
                  : 'bg-[#CBC2B3] dark:bg-[#49433B]'
              }`}
              aria-hidden="true"
            />
            <span className="max-w-[120px] truncate">{sheet.title}</span>
          </button>
        );
      })}

      <button
        ref={addBtnRef}
        type="button"
        data-testid="sheets-bar-add-btn"
        onClick={openAddMenu}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-lg border border-dashed border-[#B7AD9D] bg-transparent px-2 text-[11px] font-medium text-[#3C3731] transition-colors hover:border-[#1F3F36] hover:bg-white/70 whitespace-nowrap dark:border-[#49433B] dark:text-[#D5CEC2] dark:hover:border-[#C9A96E] dark:hover:bg-[#23201B]"
      >
        <Plus className="h-3 w-3 shrink-0" />
        Sheet
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
        {archivedSheets.length > 0 && (
          <button
            ref={recoverBtnRef}
            type="button"
            data-testid="sheets-bar-recover-btn"
            onClick={openRecoverMenu}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-lg border border-[#D8C597] bg-[#FAF3DE] px-2 text-[10.5px] font-medium text-[#6C5123] hover:bg-[#F5EACA] whitespace-nowrap dark:border-[#4D3F22] dark:bg-[#282214] dark:text-[#DFC487]"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            Recover ({archivedSheets.length})
          </button>
        )}

        <button
          type="button"
          data-testid="sheets-bar-split-btn"
          onClick={onToggleSplit}
          aria-pressed={splitOpen}
          title={splitOpen ? 'Hide Split View' : 'Show solving sheet side by side with this page'}
          className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
            splitOpen
              ? 'border-[#1F3F36] bg-[#1F3F36]/12 text-[#1F3F36] dark:border-[#C9A96E] dark:bg-[#C9A96E]/15 dark:text-[#C9A96E]'
              : 'border-[#DDD6C9] bg-[#FCFBF8] text-[#4A443C] hover:border-[#1F3F36] dark:border-[#2E2A24] dark:bg-[#1F1C18] dark:text-[#CFC8BC]'
          }`}
        >
          <Columns2 className="h-3 w-3 shrink-0" />
          <span className="hidden sm:inline">Split</span>
        </button>
      </div>

      {addOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            data-testid="sheets-bar-add-popover"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-[236px] rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] p-3 shadow-[0_18px_40px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <p className="mb-1.5 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              New Solving Sheet · p. {pageNumber}
            </p>
            <p className="mb-2 text-[10.5px] text-[#736C62] dark:text-[#A39B8F]">
              {splitOpen
                ? 'Opens in Split View beside this PDF page.'
                : 'Opens full page for this PDF page.'}
            </p>
            <div className="mb-2 grid grid-cols-4 gap-1">
              {PAPER_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaperStyle(opt.id)}
                  className={`rounded-lg py-1 text-[10px] font-medium transition-colors ${
                    paperStyle === opt.id
                      ? 'bg-[#1F3F36] text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                      : 'border border-[#E2DCD0] text-[#5C554C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:text-[#B5ADA1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="mb-2.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] text-[#736C62] dark:text-[#A39B8F]">Length</span>
              <div className="flex items-center gap-1">
                {SHEET_HEIGHT_PRESETS.map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() => setHeightScale(mult)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                      heightScale === mult
                        ? 'bg-[#8C6D3F] text-white'
                        : 'border border-[#E2DCD0] text-[#5C554C] hover:bg-[#F2EFE8] dark:border-[#2C2822] dark:text-[#B5ADA1]'
                    }`}
                  >
                    {mult}×
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              data-testid="sheets-bar-confirm-add-btn"
              onClick={() => {
                onCreateSheet(paperStyle, heightScale);
                setAddOpen(false);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1F3F36] px-3 py-1.5 text-xs font-medium text-[#FAF8F4] transition-opacity hover:opacity-95 dark:bg-[#C9A96E] dark:text-[#131210]"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Add {paperStyle} sheet ({heightScale}×)
            </button>
          </div>,
          document.body
        )}

      {recoverOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            data-testid="sheets-bar-recover-popover"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-[240px] rounded-xl border border-[#DDD6C9] bg-[#FCFBF8] p-2.5 shadow-[0_18px_40px_rgba(38,35,32,0.18)] dark:border-[#2E2A24] dark:bg-[#1B1916]"
          >
            <p className="mb-1.5 px-1 text-[10px] font-medium tracking-[0.12em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Archived Sheets ({archivedSheets.length})
            </p>
            <div className="max-h-52 space-y-1 overflow-y-auto">
              {archivedSheets.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DD] bg-[#FFFFFF] px-2.5 py-1.5 dark:border-[#2C2822] dark:bg-[#141210]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#262320] dark:text-[#F2EFE7]">
                      {s.title}
                    </p>
                    <p className="font-mono text-[9.5px] text-[#8A8276]">
                      {s.strokes.length} ink · {s.textNotes.length} text
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreSheet(s.id);
                      setRecoverOpen(false);
                    }}
                    className="shrink-0 rounded-md border border-[#1F3F36]/25 bg-[#1F3F36]/8 px-2 py-1 text-[10px] font-medium text-[#1F3F36] hover:bg-[#1F3F36]/15 dark:border-[#C9A96E]/35 dark:bg-[#C9A96E]/10 dark:text-[#C9A96E]"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
