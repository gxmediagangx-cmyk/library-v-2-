'use client';

import { useEffect } from 'react';
import { GOOGLE_FONTS_URL } from '@/lib/offlineCache';

const FONT_LINK_ID = 'the-library-google-fonts';

export function FontLoader() {
  useEffect(() => {
    if (typeof window === 'undefined' || document.getElementById(FONT_LINK_ID)) return;

    const injectLink = () => {
      if (document.getElementById(FONT_LINK_ID)) return;
      const link = document.createElement('link');
      link.id = FONT_LINK_ID;
      link.rel = 'stylesheet';
      link.href = GOOGLE_FONTS_URL;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    };

    const loadIfAvailable = async () => {
      if (navigator.onLine) {
        injectLink();
        return;
      }
      if ('caches' in window) {
        try {
          const hit = await window.caches.match(GOOGLE_FONTS_URL);
          if (hit) injectLink();
        } catch {
          // Keep instant local fallback fonts offline
        }
      }
    };

    void loadIfAvailable();
    const onOnline = () => injectLink();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  return null;
}
