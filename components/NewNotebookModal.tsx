'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Plus, X } from 'lucide-react';
import type {
  BookScope,
  LessonRecord,
  NotebookMeta,
  PaperColor,
  PaperSpacing,
  SheetOrientation,
  SubjectRecord,
  UnitRecord,
} from '@/lib/types';
import {
  NOTEBOOK_COVER_COLORS,
  NOTEBOOK_STARTER_OPTIONS,
  PAPER_COLOR_OPTIONS,
  PAPER_SPACING_OPTIONS,
  getEnhancedPaperBackgroundStyle,
  type NotebookStarterTemplate,
} from '@/lib/notebookEngine';

export interface CreateNotebookPayload {
  title: string;
  scope: BookScope;
  subjectId: string;
  unitId?: string;
  lessonId?: string;
  template: NotebookStarterTemplate;
  notebookMeta: NotebookMeta;
  newSubjectTitle?: string;
}

interface NewNotebookModalProps {
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  defaultScope?: BookScope;
  defaultSubjectId?: string;
  defaultUnitId?: string;
  defaultLessonId?: string;
  onCreateSubject?: (title: string) => Promise<SubjectRecord | null>;
  onCreate: (payload: CreateNotebookPayload) => Promise<void>;
  onClose: () => void;
}

export function NewNotebookModal({
  subjects,
  units,
  lessons,
  defaultScope = 'subject',
  defaultSubjectId,
  defaultUnitId,
  defaultLessonId,
  onCreateSubject,
  onCreate,
  onClose,
}: NewNotebookModalProps) {
  const initialSubj = defaultSubjectId || subjects[0]?.id || '';
  const [title, setTitle] = useState('');
  const [starterId, setStarterId] = useState<NotebookStarterTemplate>('mixed');
  const [paperColor, setPaperColor] = useState<PaperColor>('cream');
  const [lineSpacing, setLineSpacing] = useState<PaperSpacing>('normal');
  const [orientation, setOrientation] = useState<SheetOrientation>('portrait');
  const [showMarginLine, setShowMarginLine] = useState(true);
  const [coverColor, setCoverColor] = useState<string>(NOTEBOOK_COVER_COLORS[0]);
  const [scope, setScope] = useState<BookScope>(defaultScope);
  const [subjectId, setSubjectId] = useState(initialSubj);
  const [unitId, setUnitId] = useState(defaultUnitId || '');
  const [lessonId, setLessonId] = useState(defaultLessonId || '');
  const [newSubjectTitle, setNewSubjectTitle] = useState('');
  const [creatingSubject, setCreatingSubject] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);
  const creatingSubjectRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const effectiveSubjectId = subjectId || subjects[0]?.id || '';
  const availableUnits = useMemo(
    () => units.filter((u) => u.subjectId === effectiveSubjectId),
    [units, effectiveSubjectId]
  );
  const effectiveUnitId =
    unitId && availableUnits.some((u) => u.id === unitId)
      ? unitId
      : availableUnits[0]?.id || '';
  const availableLessons = useMemo(
    () => lessons.filter((l) => l.unitId === effectiveUnitId),
    [lessons, effectiveUnitId]
  );
  const effectiveLessonId =
    lessonId && availableLessons.some((l) => l.id === lessonId)
      ? lessonId
      : availableLessons[0]?.id || '';

  const selectedStarter =
    NOTEBOOK_STARTER_OPTIONS.find((opt) => opt.id === starterId) ?? NOTEBOOK_STARTER_OPTIONS[0];
  const previewStyle = getEnhancedPaperBackgroundStyle({
    paperStyle: selectedStarter.defaultPaperStyle,
    paperColor,
    lineSpacing,
    showMarginLine,
    zoom: 0.45,
  });

  const handleQuickCreateSubject = async () => {
    if (creatingSubjectRef.current) return;
    const trimmed = newSubjectTitle.trim();
    if (!trimmed || !onCreateSubject) return;
    creatingSubjectRef.current = true;
    setCreatingSubject(true);
    setError('');
    try {
      const created = await onCreateSubject(trimmed);
      if (created) {
        setSubjectId(created.id);
        setUnitId('');
        setLessonId('');
        setNewSubjectTitle('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create subject.');
    } finally {
      creatingSubjectRef.current = false;
      setCreatingSubject(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    const safeTitle = title.trim();
    if (!safeTitle) {
      setError('Give your notebook a title.');
      return;
    }
    const inlineSubjectTitle = subjects.length === 0 ? newSubjectTitle.trim() : '';
    if (!effectiveSubjectId && !inlineSubjectTitle) {
      setError('Choose or create a subject first.');
      return;
    }
    if (subjects.length > 0 && scope === 'unit' && !effectiveUnitId) {
      setError('Add a unit to this subject, or switch placement to Subject.');
      return;
    }
    if (subjects.length > 0 && scope === 'lesson' && !effectiveLessonId) {
      setError('Add a lesson to this unit, or switch placement to Unit or Subject.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      await onCreate({
        title: safeTitle,
        scope: subjects.length === 0 ? 'subject' : scope,
        subjectId: effectiveSubjectId,
        unitId: subjects.length === 0 || scope === 'subject' ? undefined : effectiveUnitId,
        lessonId: subjects.length === 0 || scope !== 'lesson' ? undefined : effectiveLessonId,
        template: starterId,
        notebookMeta: {
          defaultPaperStyle: selectedStarter.defaultPaperStyle,
          defaultPaperColor: paperColor,
          defaultLineSpacing: lineSpacing,
          defaultOrientation: orientation,
          defaultShowMarginLine: showMarginLine,
          coverColor,
        },
        ...(inlineSubjectTitle ? { newSubjectTitle: inlineSubjectTitle } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create notebook.');
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1917]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-notebook-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submittingRef.current) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden border border-[#DFD8CB] bg-[#FAF8F4] shadow-2xl dark:border-[#2E2A24] dark:bg-[#191714]">
        <div className="flex shrink-0 items-start justify-between border-b border-[#E5DEC9] px-6 py-4 dark:border-[#2A2620]">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center text-[#FAF8F4]"
              style={{ backgroundColor: coverColor }}
            >
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="new-notebook-title"
                className="font-serif text-xl font-semibold tracking-tight text-[#1B1917] dark:text-[#F2EFE7]"
              >
                New Notebook
              </h2>
              <p className="text-xs text-[#6B645A] dark:text-[#A39B8F]">
                Mix Blank, Lined, Dots, and Graph sheets freely inside one notebook.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close new notebook dialog"
            className="p-1.5 text-[#6B645A] transition-colors hover:text-[#1B1917] disabled:opacity-50 dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <div>
            <label
              htmlFor="nb-title-input"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]"
            >
              Notebook Title
            </label>
            <input
              id="nb-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Linear Algebra Scratch Notes"
              autoFocus
              className="w-full border border-[#D8D0C2] bg-white px-3.5 py-2.5 text-sm text-[#1B1917] placeholder:text-[#A39A8E] focus:border-[#1B3A32] focus:outline-none dark:border-[#342F28] dark:bg-[#131210] dark:text-[#F2EFE7] dark:placeholder:text-[#7C756A] dark:focus:border-[#C9A96E]"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_180px]">
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
                  Starter Sheets
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {NOTEBOOK_STARTER_OPTIONS.map((opt) => {
                    const active = opt.id === starterId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStarterId(opt.id)}
                        className={`flex flex-col items-start border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#1B3A32] bg-[#F1F5F3] dark:border-[#C9A96E] dark:bg-[#C9A96E]/12'
                            : 'border-[#E2DACB] bg-white hover:border-[#C5BCAE] dark:border-[#2E2A24] dark:bg-[#131210] dark:hover:border-[#C9A96E]/60'
                        }`}
                      >
                        <span className="text-xs font-semibold text-[#1B1917] dark:text-[#F2EFE7]">{opt.label}</span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[#6B645A] dark:text-[#A39B8F]">
                          {opt.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
                    Paper Tint
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {PAPER_COLOR_OPTIONS.map((swatch) => {
                      const active = paperColor === swatch.id;
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          onClick={() => setPaperColor(swatch.id)}
                          aria-label={swatch.label}
                          title={swatch.label}
                          className={`flex h-7 w-7 items-center justify-center border transition-transform ${
                            active ? 'scale-105 ring-2 ring-[#1B3A32] ring-offset-1 dark:ring-[#C9A96E] dark:ring-offset-[#191714]' : ''
                          }`}
                          style={{
                            backgroundColor: swatch.bg,
                            borderColor: swatch.swatchBorder,
                          }}
                        >
                          {active && (
                            <Check
                              className="h-3.5 w-3.5"
                              style={{ color: swatch.isDark ? '#FAF8F4' : '#1B3A32' }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
                    Spine Color
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {NOTEBOOK_COVER_COLORS.map((hex) => {
                      const active = coverColor === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setCoverColor(hex)}
                          aria-label={`Spine color ${hex}`}
                          className={`flex h-7 w-7 items-center justify-center border border-black/15 ${
                            active ? 'ring-2 ring-[#1B1917] ring-offset-1 dark:ring-[#C9A96E] dark:ring-offset-[#191714]' : ''
                          }`}
                          style={{ backgroundColor: hex }}
                        >
                          {active && <Check className="h-3.5 w-3.5 text-[#FAF8F4]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 border-t border-[#EAE3D5] pt-3 dark:border-[#2A2620]">
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
                    Spacing
                  </p>
                  <div className="flex border border-[#D8D0C2] bg-white dark:border-[#342F28] dark:bg-[#131210]">
                    {PAPER_SPACING_OPTIONS.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setLineSpacing(sp.id)}
                        className={`px-2.5 py-1 text-xs transition-colors ${
                          lineSpacing === sp.id
                            ? 'bg-[#1B3A32] font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'text-[#554E45] hover:bg-[#F3EFE6] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]'
                        }`}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
                    Orientation
                  </p>
                  <div className="flex border border-[#D8D0C2] bg-white dark:border-[#342F28] dark:bg-[#131210]">
                    {(['portrait', 'landscape'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() => setOrientation(ori)}
                        className={`px-2.5 py-1 text-xs capitalize transition-colors ${
                          orientation === ori
                            ? 'bg-[#1B3A32] font-medium text-[#FAF8F4] dark:bg-[#C9A96E] dark:text-[#131210]'
                            : 'text-[#554E45] hover:bg-[#F3EFE6] dark:text-[#C4BCB0] dark:hover:bg-[#24211C]'
                        }`}
                      >
                        {ori}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-xs text-[#4A443C] dark:text-[#D4CCC0]">
                  <input
                    type="checkbox"
                    checked={showMarginLine}
                    onChange={(e) => setShowMarginLine(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1B3A32] dark:accent-[#C9A96E]"
                  />
                  Margin line on ruled
                </label>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center border border-[#E2DACB] bg-[#F2EDE3] p-4 dark:border-[#2E2A24] dark:bg-[#131210]">
              <div
                className="relative overflow-hidden border border-[#C9BFAF] shadow-md transition-all"
                style={{
                  ...previewStyle,
                  width: orientation === 'landscape' ? 148 : 112,
                  height: orientation === 'landscape' ? 98 : 148,
                }}
              >
                <div
                  className="absolute inset-y-0 left-0 w-2"
                  style={{ backgroundColor: coverColor }}
                />
              </div>
              <p className="mt-2.5 text-center text-[11px] font-medium text-[#554E45] dark:text-[#D4CCC0]">
                {selectedStarter.label}
              </p>
              <p className="text-[10px] capitalize text-[#8A8175] dark:text-[#9A9184]">
                {orientation} · {paperColor}
              </p>
            </div>
          </div>

          <div className="border-t border-[#E5DEC9] pt-4 dark:border-[#2A2620]">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B645A] dark:text-[#AEA69A]">
              File Under
            </p>
            {subjects.length === 0 ? (
              <div className="space-y-1.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={newSubjectTitle}
                    onChange={(e) => setNewSubjectTitle(e.target.value)}
                    placeholder="Create your first subject (e.g., Physics)"
                    className="flex-1 border border-[#D8D0C2] bg-white px-3 py-2 text-sm text-[#1B1917] placeholder:text-[#A39A8E] focus:border-[#1B3A32] focus:outline-none dark:border-[#342F28] dark:bg-[#131210] dark:text-[#F2EFE7] dark:placeholder:text-[#7C756A] dark:focus:border-[#C9A96E]"
                  />
                  {onCreateSubject && (
                    <button
                      type="button"
                      onClick={handleQuickCreateSubject}
                      disabled={creatingSubject || !newSubjectTitle.trim()}
                      className="inline-flex items-center justify-center gap-1.5 bg-[#1B3A32] px-4 py-2 text-xs font-semibold text-[#FAF8F4] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {creatingSubject ? 'Creating…' : 'Create Subject'}
                    </button>
                  )}
                </div>
                {!onCreateSubject && (
                  <p className="text-[11px] text-[#7A7267] dark:text-[#A39B8F]">
                    Will be created automatically with your notebook.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex border-b border-[#E5DEC9] dark:border-[#2A2620]">
                  {(['subject', 'unit', 'lesson'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setScope(s)}
                      className={`-mb-px border-b-2 px-4 py-1.5 text-xs font-medium capitalize transition-colors ${
                        scope === s
                          ? 'border-[#1B3A32] text-[#1B1917] dark:border-[#C9A96E] dark:text-[#F2EFE7]'
                          : 'border-transparent text-[#7A7267] hover:text-[#1B1917] dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="nb-subject-select"
                      className="mb-1 block text-[11px] text-[#6B645A] dark:text-[#A39B8F]"
                    >
                      Subject
                    </label>
                    <select
                      id="nb-subject-select"
                      value={effectiveSubjectId}
                      onChange={(e) => {
                        setSubjectId(e.target.value);
                        setUnitId('');
                        setLessonId('');
                      }}
                      className="w-full border border-[#D8D0C2] bg-white px-2.5 py-2 text-xs text-[#1B1917] focus:border-[#1B3A32] focus:outline-none dark:border-[#342F28] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
                    >
                      {subjects.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  {scope !== 'subject' && (
                    <div>
                      <label
                        htmlFor="nb-unit-select"
                        className="mb-1 block text-[11px] text-[#6B645A] dark:text-[#A39B8F]"
                      >
                        Unit
                      </label>
                      <select
                        id="nb-unit-select"
                        value={effectiveUnitId}
                        onChange={(e) => {
                          setUnitId(e.target.value);
                          setLessonId('');
                        }}
                        disabled={availableUnits.length === 0}
                        className="w-full border border-[#D8D0C2] bg-white px-2.5 py-2 text-xs text-[#1B1917] focus:border-[#1B3A32] focus:outline-none disabled:bg-[#F3EFE6] dark:border-[#342F28] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E] dark:disabled:bg-[#221F1B]"
                      >
                        {availableUnits.length === 0 ? (
                          <option value="">No units yet</option>
                        ) : (
                          availableUnits.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.title}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {scope === 'lesson' && (
                    <div>
                      <label
                        htmlFor="nb-lesson-select"
                        className="mb-1 block text-[11px] text-[#6B645A] dark:text-[#A39B8F]"
                      >
                        Lesson
                      </label>
                      <select
                        id="nb-lesson-select"
                        value={effectiveLessonId}
                        onChange={(e) => setLessonId(e.target.value)}
                        disabled={availableLessons.length === 0}
                        className="w-full border border-[#D8D0C2] bg-white px-2.5 py-2 text-xs text-[#1B1917] focus:border-[#1B3A32] focus:outline-none disabled:bg-[#F3EFE6] dark:border-[#342F28] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E] dark:disabled:bg-[#221F1B]"
                      >
                        {availableLessons.length === 0 ? (
                          <option value="">No lessons yet</option>
                        ) : (
                          availableLessons.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="border-l-2 border-[#6E2B2A] bg-[#FBF2F2] px-3 py-2 text-xs text-[#6E2B2A] dark:border-[#D98280] dark:bg-[#3A2020] dark:text-[#F3C5C4]"
            >
              {error}
            </p>
          )}

          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-[#E5DEC9] bg-[#FAF8F4] px-6 py-3.5 dark:border-[#2A2620] dark:bg-[#191714]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-[#6B645A] hover:text-[#1B1917] disabled:opacity-50 dark:text-[#A39B8F] dark:hover:text-[#F2EFE7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (subjects.length === 0 && !newSubjectTitle.trim())}
              className="inline-flex items-center gap-2 bg-[#1B3A32] px-5 py-2.5 text-xs font-semibold tracking-wide text-[#FAF8F4] transition-colors hover:bg-[#152E28] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D4B67D]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {submitting ? 'Creating…' : 'Create Notebook'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
