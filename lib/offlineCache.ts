export const CORE_OFFLINE_ASSETS: readonly string[] = [
  '/',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/pdf.worker.min.mjs',
  '/images/library_banner.jpg',
  '/images/linen_forest.jpg',
  '/images/linen_parchment.jpg',
];

export const GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=IBM+Plex+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';

export function isGoogleFontOrigin(origin: string): boolean {
  return origin === 'https://fonts.googleapis.com' || origin === 'https://fonts.gstatic.com';
}

export function isBypassedPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || pathname.startsWith('/_next/webpack-hmr');
}

export function isStaticMediaAsset(pathname: string): boolean {
  return (
    pathname === '/pdf.worker.min.mjs' ||
    pathname === '/manifest.webmanifest' ||
    /\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|otf|mjs)$/i.test(pathname)
  );
}

export function isHashedNextAsset(pathname: string): boolean {
  if (!pathname.startsWith('/_next/static/')) return false;
  if (pathname.startsWith('/_next/static/media/')) return true;
  if (pathname.startsWith('/_next/static/css/') && /[a-f0-9]{8,}\.css$/i.test(pathname)) {
    return true;
  }
  if (pathname.startsWith('/_next/static/chunks/') && /-[a-f0-9]{8,}\.js$/i.test(pathname)) {
    return true;
  }
  return false;
}

export function isNextScriptOrStyle(pathname: string): boolean {
  return pathname.startsWith('/_next/static/') || /\.(js|css)$/i.test(pathname);
}

export function isCacheableAppUrl(rawUrl: string, currentOrigin: string): boolean {
  try {
    const url = new URL(rawUrl, currentOrigin);
    if (isGoogleFontOrigin(url.origin)) return true;
    if (url.origin !== currentOrigin) return false;
    if (isBypassedPath(url.pathname)) return false;
    if (url.pathname.startsWith('/_next/static/')) return true;
    if (isStaticMediaAsset(url.pathname)) return true;
    if (url.pathname === '/') return true;
    return false;
  } catch {
    return false;
  }
}

export interface OfflineStatusSnapshot {
  supported: boolean;
  ready: boolean;
  shellReady: boolean;
  workerReady: boolean;
  cachedCount: number;
  updatedAt: number;
}

export function collectAppAssetUrls(): string[] {
  if (typeof window === 'undefined') return [...CORE_OFFLINE_ASSETS];
  const origin = window.location.origin;
  const seen = new Set<string>();

  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    if (!isCacheableAppUrl(raw, origin)) return;
    try {
      seen.add(new URL(raw, origin).href);
    } catch {
      // Ignore malformed URLs
    }
  };

  for (const path of CORE_OFFLINE_ASSETS) add(path);
  add(GOOGLE_FONTS_URL);

  if (typeof document !== 'undefined') {
    document.querySelectorAll('script[src]').forEach((el) => add(el.getAttribute('src')));
    document
      .querySelectorAll('link[rel="stylesheet"][href], link[rel="preload"][href]')
      .forEach((el) => add(el.getAttribute('href')));
    document.querySelectorAll('img[src]').forEach((el) => add(el.getAttribute('src')));
  }

  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    performance.getEntriesByType('resource').forEach((entry) => add(entry.name));
  }

  return Array.from(seen);
}

export async function sendServiceWorkerMessage<T>(
  message: Record<string, unknown>,
  timeoutMs = 8000
): Promise<T | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const worker = navigator.serviceWorker.controller || reg.active;
    if (!worker) return null;

    return await new Promise<T | null>((resolve) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.onmessage = null;
        resolve(null);
      }, timeoutMs);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        resolve((event.data as T) ?? null);
      };
      worker.postMessage(message, [channel.port2]);
    });
  } catch {
    return null;
  }
}

export async function warmOfflineCache(): Promise<OfflineStatusSnapshot | null> {
  return sendServiceWorkerMessage<OfflineStatusSnapshot>(
    { type: 'WARM_CACHE', urls: collectAppAssetUrls() },
    20000
  );
}

export async function fetchOfflineCacheStatus(): Promise<OfflineStatusSnapshot | null> {
  return sendServiceWorkerMessage<OfflineStatusSnapshot>(
    { type: 'GET_OFFLINE_STATUS' },
    4000
  );
}
