'use client';

import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type {
  BookMetaRecord,
  BookScope,
  LessonRecord,
  SubjectRecord,
  UnitRecord,
} from '@/lib/types';

interface BookEditModalProps {
  book: BookMetaRecord;
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  onClose: () => void;
  onSave: (patch: {
    title: string;
    scope: BookScope;
    subjectId: string;
    unitId?: string;
    lessonId?: string;
  }) => Promise<void> | void;
}

export function BookEditModal({
  book,
  subjects,
  units,
  lessons,
  onClose,
  onSave,
}: BookEditModalProps) {
  const [title, setTitle] = useState(book.title);
  const [subjectId, setSubjectId] = useState(book.subjectId || subjects[0]?.id || '');
  const [unitId, setUnitId] = useState(book.unitId || '');
  const [lessonId, setLessonId] = useState(book.lessonId || '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const availableUnits = useMemo(
    () => units.filter((u) => u.subjectId === subjectId),
    [subjectId, units]
  );

  const availableLessons = useMemo(
    () => lessons.filter((l) => l.unitId === unitId),
    [lessons, unitId]
  );

  const handleSubjectChange = (nextSubjectId: string) => {
    setSubjectId(nextSubjectId);
    setUnitId('');
    setLessonId('');
  };

  const handleUnitChange = (nextUnitId: string) => {
    setUnitId(nextUnitId);
    setLessonId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Please enter a book title.');
      return;
    }
    if (!subjectId) {
      setError('Please choose a subject.');
      return;
    }
    const scope: BookScope = lessonId ? 'lesson' : unitId ? 'unit' : 'subject';
    setSaving(true);
    try {
      await onSave({
        title: cleanTitle,
        scope,
        subjectId,
        unitId: unitId || undefined,
        lessonId: lessonId || undefined,
      });
      onClose();
    } catch {
      setError('Could not save book changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131210]/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit book"
        data-testid="edit-book-modal"
        className="w-full max-w-md rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-[0_24px_64px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4 dark:border-[#28241F]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Volume Details
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              Rename or move book
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="edit-book-title-input"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Title
            </label>
            <input
              id="edit-book-title-input"
              data-testid="edit-book-title-input"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Book title"
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
            />
          </div>

          <div>
            <label
              htmlFor="edit-book-subject-select"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Subject
            </label>
            <select
              id="edit-book-subject-select"
              data-testid="edit-book-subject-select"
              value={subjectId}
              onChange={(e) => handleSubjectChange(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="edit-book-unit-select"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Unit (optional)
            </label>
            <select
              id="edit-book-unit-select"
              value={unitId}
              onChange={(e) => handleUnitChange(e.target.value)}
              disabled={availableUnits.length === 0}
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
            >
              <option value="">Whole subject</option>
              {availableUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="edit-book-lesson-select"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Lesson (optional)
            </label>
            <select
              id="edit-book-lesson-select"
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
              disabled={!unitId || availableLessons.length === 0}
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
            >
              <option value="">Whole unit</option>
              {availableLessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </div>

          {error && <p className="text-xs text-[#6E2B2A] dark:text-[#F0C2C1]">{error}</p>}

          <div className="flex justify-end gap-2 border-t border-[#ECE7DD] pt-4 dark:border-[#28241F]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#DDD6C9] px-4 py-2 text-xs font-medium text-[#615A52] transition-colors hover:border-[#262320] hover:bg-[#F5F2EB] dark:border-[#2E2A24] dark:text-[#AEA69A] dark:hover:bg-[#24211C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="edit-book-save-btn"
              className="rounded-xl bg-[#1F3F36] px-5 py-2 text-xs font-medium tracking-wide text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
