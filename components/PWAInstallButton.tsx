'use client';

import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install The Library"
        className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] font-medium text-[#262320] transition-colors hover:border-[#1F3F36] hover:bg-[#1F3F36] hover:text-[#FAF8F4] dark:border-[#2C2822] dark:bg-[#1B1916] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E] dark:hover:bg-[#1F3F36] whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs' : 'px-4 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        <span>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          aria-label="Install The Library on iOS"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E2DCD0] bg-[#FCFBF8] px-3 py-2 text-xs font-medium text-[#262320] transition-colors hover:border-[#1F3F36] dark:border-[#2C2822] dark:bg-[#1B1916] dark:text-[#F2EFE7] whitespace-nowrap shrink-0"
        >
          <Share className="h-3.5 w-3.5" />
          <span>Add to home screen</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-2xl dark:border-[#2C2822] dark:bg-[#1B1916]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-serif text-xl font-medium text-[#262320] dark:text-[#F2EFE7]">
                  Install The Library
                </h2>
                <button
                  type="button"
                  aria-label="Close install guide"
                  onClick={() => setShowGuide(false)}
                  className="rounded-lg p-1.5 text-[#736C62] hover:bg-[#F2EFE8] hover:text-[#262320] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#615A52] dark:text-[#AEA69A]">
                <li>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
                <li>2. Select <strong>Add to Home Screen</strong>.</li>
                <li>3. Open The Library directly like a native reading app.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#1F3F36] px-4 py-2.5 text-xs font-medium tracking-wide text-[#FAF8F4] hover:bg-[#17312A]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
