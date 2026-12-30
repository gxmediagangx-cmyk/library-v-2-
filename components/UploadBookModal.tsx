'use client';

import React, { useMemo, useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import type { BookMetaRecord, BookScope, LessonRecord, SubjectRecord, UnitRecord } from '@/lib/types';
import { formatBytes, generateId } from '@/lib/format';
import { putLocalPdfBlob } from '@/lib/localDb';
import { computePdfFingerprint } from '@/lib/fingerprint';

interface UploadBookModalProps {
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  defaultScope: BookScope;
  defaultSubjectId?: string;
  defaultUnitId?: string;
  defaultLessonId?: string;
  onClose: () => void;
  onUploaded: (book: BookMetaRecord, file: File) => Promise<void>;
  onQuickCreateSubject?: (title: string) => Promise<string>;
}

export function UploadBookModal({
  subjects,
  units,
  lessons,
  defaultScope,
  defaultSubjectId,
  defaultUnitId,
  defaultLessonId,
  onClose,
  onUploaded,
  onQuickCreateSubject,
}: UploadBookModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [newSubjectName, setNewSubjectName] = useState('');
  const [detectedPages, setDetectedPages] = useState<number>(0);
  const [scope, setScope] = useState<BookScope>(defaultScope);
  const [subjectId, setSubjectId] = useState(defaultSubjectId || subjects[0]?.id || '');
  const [unitId, setUnitId] = useState(defaultUnitId || '');
  const [lessonId, setLessonId] = useState(defaultLessonId || '');
  const [readingFile, setReadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const subjectUnits = useMemo(
    () => units.filter((u) => u.subjectId === subjectId),
    [units, subjectId]
  );

  const unitLessons = useMemo(
    () => lessons.filter((l) => l.unitId === unitId),
    [lessons, unitId]
  );

  const handleFilePick = async (picked: File) => {
    setError(null);
    if (picked.type !== 'application/pdf' && !picked.name.toLowerCase().endsWith('.pdf')) {
      setError('Please select a PDF volume (.pdf).');
      return;
    }
    setFile(picked);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
    }
    setReadingFile(true);
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const buf = await picked.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buf),
        disableAutoFetch: true,
      });
      const doc = await loadingTask.promise;
      setDetectedPages(doc.numPages);
      await loadingTask.destroy();
    } catch {
      setDetectedPages(0);
      setError('Could not inspect page count automatically. You can still add and open this volume.');
    } finally {
      setReadingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!file) {
      setError('Please select a PDF file to add.');
      return;
    }

    let resolvedSubjectId = subjectId;
    if (!resolvedSubjectId && subjects.length === 0) {
      if (!newSubjectName.trim()) {
        setError('Enter a name for your first subject.');
        return;
      }
      if (!onQuickCreateSubject) {
        setError('Create or select a subject first.');
        return;
      }
    } else if (!resolvedSubjectId) {
      setError('Create or select a subject first.');
      return;
    }

    if (subjects.length > 0 && scope === 'unit' && !unitId) {
      setError('Select a unit, or attach this volume to the Whole Subject.');
      return;
    }
    if (subjects.length > 0 && scope === 'lesson' && (!unitId || !lessonId)) {
      setError('Select both a unit and a lesson, or attach to Unit / Whole Subject.');
      return;
    }

    setSaving(true);
    try {
      const effectiveScope: BookScope = subjects.length === 0 ? 'subject' : scope;
      if (!resolvedSubjectId && onQuickCreateSubject) {
        resolvedSubjectId = await onQuickCreateSubject(newSubjectName.trim());
      }
      const bookId = generateId('book');
      const [, pdfFingerprint] = await Promise.all([
        putLocalPdfBlob(bookId, file),
        computePdfFingerprint(file).catch(() => ''),
      ]);
      const book: BookMetaRecord = {
        id: bookId,
        title: title.trim() || file.name.replace(/\.pdf$/i, ''),
        fileName: file.name,
        fileSize: file.size,
        pageCount: detectedPages || 1,
        scope: effectiveScope,
        subjectId: resolvedSubjectId,
        unitId: effectiveScope === 'unit' || effectiveScope === 'lesson' ? unitId : undefined,
        lessonId: effectiveScope === 'lesson' ? lessonId : undefined,
        lastPage: 1,
        bookmarks: [],
        pdfFingerprint: pdfFingerprint || undefined,
        updatedAt: Date.now(),
      };
      await onUploaded(book, file);
      onClose();
    } catch {
      setError('Could not save this PDF locally. Check available browser storage.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131210]/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Upload PDF book"
        className="w-full max-w-lg rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-[0_24px_64px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4 dark:border-[#28241F]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Acquire Volume
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              Add a book to The Library
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close upload dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* File Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handleFilePick(dropped);
            }}
            className="rounded-2xl border border-dashed border-[#D3CBBB] bg-[#F5F2EB] p-5 text-center transition-colors hover:border-[#1F3F36] dark:border-[#3A342C] dark:bg-[#131210] dark:hover:border-[#C9A96E]"
          >
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) void handleFilePick(picked);
              }}
            />
            {file ? (
              <div className="flex items-center justify-between gap-3 text-left">
                <div className="flex min-w-0 items-center gap-3">
                  <FileText className="h-5 w-5 shrink-0 text-[#1F3F36] dark:text-[#C9A96E]" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#262320] dark:text-[#F2EFE7]">
                      {file.name}
                    </p>
                    <p className="font-mono text-xs text-[#736C62] tabular-nums dark:text-[#A39B8F]">
                      {formatBytes(file.size)}
                      {readingFile
                        ? ' · Inspecting pages...'
                        : detectedPages > 0
                        ? ` · ${detectedPages.toLocaleString('en-US')} pages`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-[#1F3F36] transition-colors hover:bg-[#ECE7DD] whitespace-nowrap shrink-0 dark:text-[#C9A96E] dark:hover:bg-[#24211C]"
                >
                  Change
                </button>
              </div>
            ) : (
              <div>
                <Upload className="mx-auto h-5 w-5 text-[#8E7043] dark:text-[#C9A96E]" />
                <p className="mt-2.5 text-sm text-[#433E38] dark:text-[#DED8CC]">
                  Drop a PDF volume here, or{' '}
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="font-medium text-[#1F3F36] underline decoration-[#B4955F] underline-offset-4 dark:text-[#C9A96E]"
                  >
                    browse your device
                  </button>
                </p>
                <p className="mt-1 text-xs text-[#736C62] dark:text-[#A39B8F]">
                  Kept locally in your browser · Opens 2,000+ page volumes instantly for free
                </p>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="book-title-input"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Title
            </label>
            <input
              id="book-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Organic Chemistry Complete Edition"
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
            />
          </div>

          {subjects.length === 0 ? (
            <div>
              <label
                htmlFor="book-new-subject-input"
                className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
              >
                First subject name
              </label>
              <input
                id="book-new-subject-input"
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="e.g. Anatomy, Calculus, World History..."
                className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
              />
              <p className="mt-1.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                We&apos;ll create this subject and attach this volume to the whole subject.
              </p>
            </div>
          ) : (
            <>
              {/* Scope selector: Whole Subject vs Unit vs Lesson */}
              <div>
                <span className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]">
                  Shelf placement
                </span>
                <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl border border-[#E2DCD0] bg-[#F5F2EB] p-1 dark:border-[#2E2A24] dark:bg-[#131210]">
                  {(
                    [
                      { id: 'subject', label: 'Whole subject' },
                      { id: 'unit', label: 'Specific unit' },
                      { id: 'lesson', label: 'Specific lesson' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScope(opt.id)}
                      className={`rounded-lg px-2 py-2 text-xs font-medium transition-all whitespace-nowrap ${
                        scope === opt.id
                          ? 'bg-[#1F3F36] text-[#FAF8F4] shadow-xs dark:bg-[#C9A96E] dark:text-[#131210]'
                          : 'text-[#615A52] hover:text-[#262320] dark:text-[#AEA69A] dark:hover:text-[#F2EFE7]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="book-subject-select"
                    className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                  >
                    Subject
                  </label>
                  <select
                    id="book-subject-select"
                    value={subjectId}
                    onChange={(e) => {
                      const nextSubj = e.target.value;
                      setSubjectId(nextSubj);
                      const firstUnit = units.find((u) => u.subjectId === nextSubj);
                      setUnitId(firstUnit?.id || '');
                      const firstLesson = firstUnit
                        ? lessons.find((l) => l.unitId === firstUnit.id)
                        : undefined;
                      setLessonId(firstLesson?.id || '');
                    }}
                    className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>

                {(scope === 'unit' || scope === 'lesson') && (
                  <div>
                    <label
                      htmlFor="book-unit-select"
                      className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                    >
                      Unit
                    </label>
                    <select
                      id="book-unit-select"
                      value={unitId}
                      onChange={(e) => {
                        const nextUnit = e.target.value;
                        setUnitId(nextUnit);
                        const firstLesson = lessons.find((l) => l.unitId === nextUnit);
                        setLessonId(firstLesson?.id || '');
                      }}
                      className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
                    >
                      <option value="">Select a unit</option>
                      {subjectUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {scope === 'lesson' && (
                <div>
                  <label
                    htmlFor="book-lesson-select"
                    className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                  >
                    Lesson
                  </label>
                  <select
                    id="book-lesson-select"
                    value={lessonId}
                    onChange={(e) => setLessonId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
                  >
                    <option value="">Select a lesson</option>
                    {unitLessons.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {error && (
            <p className="rounded-xl border border-[#6E2B2A]/35 bg-[#6E2B2A]/5 px-3.5 py-2.5 text-xs text-[#6E2B2A] dark:border-[#E5A3A1]/30 dark:bg-[#6E2B2A]/20 dark:text-[#F0C2C1]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#ECE7DD] pt-4 dark:border-[#28241F]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#DDD6C9] px-4 py-2 text-xs font-medium text-[#615A52] transition-colors hover:border-[#262320] hover:bg-[#F5F2EB] dark:border-[#2E2A24] dark:text-[#AEA69A] dark:hover:bg-[#24211C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || readingFile}
              className="rounded-xl bg-[#1F3F36] px-5 py-2 text-xs font-medium tracking-wide text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D7BA83]"
            >
              {saving ? 'Shelving volume...' : 'Add volume'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
