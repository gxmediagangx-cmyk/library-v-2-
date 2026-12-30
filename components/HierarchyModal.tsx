'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { SUBJECT_COLORS } from '@/lib/types';

interface HierarchyModalProps {
  kind: 'subject' | 'unit' | 'lesson';
  parentLabel?: string;
  initialTitle?: string;
  initialColor?: string;
  initialDescription?: string;
  onClose: () => void;
  onSave: (data: { title: string; color: string; description: string }) => Promise<void>;
}

export function HierarchyModal({
  kind,
  parentLabel,
  initialTitle = '',
  initialColor = SUBJECT_COLORS[0],
  initialDescription = '',
  onClose,
  onSave,
}: HierarchyModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [color, setColor] = useState(initialColor);
  const [description, setDescription] = useState(initialDescription);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const label = kind === 'subject' ? 'subject' : kind === 'unit' ? 'unit' : 'lesson';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(`Please enter a ${label} name.`);
      return;
    }
    setSaving(true);
    try {
      await onSave({ title: title.trim(), color, description: description.trim() });
      onClose();
    } catch {
      setError(`Could not save this ${label}.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131210]/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initialTitle ? `Edit ${label}` : `New ${label}`}
        className="w-full max-w-md rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-[0_24px_64px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4 dark:border-[#28241F]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Catalog Structure
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium capitalize text-[#262320] dark:text-[#F2EFE7]">
              {initialTitle ? `Edit ${label}` : `New ${label}`}
            </h2>
            {parentLabel && (
              <p className="mt-0.5 text-xs text-[#736C62] dark:text-[#A39B8F]">
                Inside {parentLabel}
              </p>
            )}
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
              htmlFor="hierarchy-title-input"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Name
            </label>
            <input
              id="hierarchy-title-input"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === 'subject'
                  ? 'e.g. Organic Chemistry'
                  : kind === 'unit'
                  ? 'e.g. Unit 3: Reaction Mechanisms'
                  : 'e.g. Lesson 1: Nucleophilic Substitution'
              }
              className="mt-1.5 w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
            />
          </div>

          {kind === 'subject' && (
            <div>
              <span className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]">
                Bookcloth color
              </span>
              <div className="mt-2.5 flex items-center gap-2.5">
                {SUBJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Choose color ${c}`}
                    onClick={() => setColor(c)}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      color === c
                        ? 'scale-110 ring-2 ring-[#262320] ring-offset-2 ring-offset-[#FCFBF8] dark:ring-[#C9A96E] dark:ring-offset-[#1B1916]'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="hierarchy-desc-input"
              className="block text-[11px] font-medium tracking-[0.1em] uppercase text-[#736C62] dark:text-[#A39B8F]"
            >
              Notes (optional)
            </label>
            <textarea
              id="hierarchy-desc-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description or study focus..."
              className="mt-1.5 w-full resize-none rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] transition-all focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
            />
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
              className="rounded-xl bg-[#1F3F36] px-5 py-2 text-xs font-medium tracking-wide text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
            >
              {saving ? 'Saving...' : initialTitle ? 'Save changes' : `Create ${label}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
