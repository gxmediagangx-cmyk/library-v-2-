'use client';

import { useEffect } from 'react';
import { warmOfflineCache } from '@/lib/offlineCache';
import { requestPersistentStorage } from '@/lib/localDb';

export function PWARegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let active = true;
    let warmTimer: number | null = null;

    const scheduleWarm = (delayMs: number) => {
      if (warmTimer) window.clearTimeout(warmTimer);
      warmTimer = window.setTimeout(() => {
        if (!active || !navigator.onLine) return;
        if (process.env.NODE_ENV === 'production') {
          // Pre-load dynamic PDF reader/export chunks while online so resource timing
          // captures their hashed URLs and warmOfflineCache() stores them for cold offline use.
          Promise.allSettled([
            import('pdfjs-dist'),
            import('./BookReader'),
            import('./ExportPdfModal'),
            import('./SavedExportsModal'),
          ]).finally(() => {
            if (!active || !navigator.onLine) return;
            void warmOfflineCache();
          });
        } else {
          void warmOfflineCache();
        }
      }, delayMs);
    };

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (navigator.onLine) reg.update().catch(() => undefined);
        scheduleWarm(800);
      })
      .catch(() => undefined);

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      void requestPersistentStorage();
    }

    const onOnline = () => {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update().catch(() => undefined))
        .catch(() => undefined);
      scheduleWarm(400);
    };
    window.addEventListener('online', onOnline);

    return () => {
      active = false;
      if (warmTimer) window.clearTimeout(warmTimer);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return null;
}
