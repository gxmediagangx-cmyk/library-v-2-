const SHELL_CACHE = 'the-library-shell-v7';
const ASSETS_CACHE = 'the-library-assets-v7';
const FONTS_CACHE = 'the-library-fonts-v7';
const KEEP_CACHES = new Set([SHELL_CACHE, ASSETS_CACHE, FONTS_CACHE]);

const CORE_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon.ico?v=2',
  '/icon.svg',
  '/icon.svg?v=2',
  '/pwa-192x192.png',
  '/pwa-192x192.png?v=2',
  '/pwa-512x512.png',
  '/pwa-512x512.png?v=2',
  '/pwa-maskable-512x512.png',
  '/pwa-maskable-512x512.png?v=2',
  '/apple-touch-icon.png',
  '/apple-touch-icon.png?v=2',
  '/pdf.worker.min.mjs',
  '/images/library_banner.jpg',
  '/images/linen_forest.jpg',
  '/images/linen_parchment.jpg',
];

const APP_ICON_PATHS = new Set([
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
]);

const NAV_TIMEOUT_MS = 900;
const DEV_CHUNK_TIMEOUT_MS = 1500;
const MAX_FONT_ENTRIES = 48;

function isGoogleFontOrigin(origin) {
  return origin === 'https://fonts.googleapis.com' || origin === 'https://fonts.gstatic.com';
}

function isBypassedPath(pathname) {
  return pathname.startsWith('/api/') || pathname.startsWith('/_next/webpack-hmr');
}

function isStaticMediaAsset(pathname) {
  return (
    pathname === '/pdf.worker.min.mjs' ||
    pathname === '/manifest.webmanifest' ||
    /\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|otf|mjs)$/i.test(pathname)
  );
}

function isHashedNextAsset(pathname) {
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

function isOfflineHint() {
  return typeof self.navigator !== 'undefined' && self.navigator.onLine === false;
}

function fetchWithTimeout(request, timeoutMs) {
  if (typeof AbortController === 'undefined') return fetch(request);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function putIfOk(cacheName, request, response) {
  if (!response) return;
  const isOkBasic = response.status === 200 && (response.type === 'basic' || response.type === 'cors');
  const isOpaqueFont = response.type === 'opaque' && cacheName === FONTS_CACHE;
  if (!isOkBasic && !isOpaqueFont) return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  } catch {
    // Ignore quota errors
  }
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((req) => cache.delete(req)));
  } catch {
    // Ignore cleanup errors
  }
}

async function matchAnyCache(request) {
  const fromAssets = await caches.open(ASSETS_CACHE).then((c) => c.match(request));
  if (fromAssets) return fromAssets;
  const fromShell = await caches.open(SHELL_CACHE).then((c) => c.match(request));
  if (fromShell) return fromShell;
  const fromFonts = await caches.open(FONTS_CACHE).then((c) => c.match(request));
  if (fromFonts) return fromFonts;
  return undefined;
}

async function buildOfflineStatus() {
  try {
    const [shellCache, assetsCache, fontsCache] = await Promise.all([
      caches.open(SHELL_CACHE),
      caches.open(ASSETS_CACHE),
      caches.open(FONTS_CACHE),
    ]);
    const [shellKeys, assetKeys, fontKeys, rootHit, workerHit] = await Promise.all([
      shellCache.keys(),
      assetsCache.keys(),
      fontsCache.keys(),
      shellCache.match('/'),
      shellCache.match('/pdf.worker.min.mjs'),
    ]);
    const shellReady = Boolean(rootHit);
    const workerReady = Boolean(workerHit);
    return {
      type: 'OFFLINE_STATUS',
      supported: true,
      ready: shellReady && workerReady,
      shellReady,
      workerReady,
      cachedCount: shellKeys.length + assetKeys.length + fontKeys.length,
      updatedAt: Date.now(),
    };
  } catch {
    return {
      type: 'OFFLINE_STATUS',
      supported: true,
      ready: false,
      shellReady: false,
      workerReady: false,
      cachedCount: 0,
      updatedAt: Date.now(),
    };
  }
}

async function warmUrls(urls) {
  if (!Array.isArray(urls) || urls.length === 0) return buildOfflineStatus();
  const seen = new Set();
  const uniqueUrls = [];
  for (const raw of urls) {
    if (typeof raw !== 'string' || !raw || seen.has(raw)) continue;
    seen.add(raw);
    uniqueUrls.push(raw);
  }
  await Promise.allSettled(
    uniqueUrls.map(async (rawUrl) => {
      try {
        const url = new URL(rawUrl, self.location.origin);
        const isFont = isGoogleFontOrigin(url.origin);
        const isSameOrigin = url.origin === self.location.origin;
        if (!isFont && !isSameOrigin) return;
        if (isSameOrigin && isBypassedPath(url.pathname)) return;
        const targetCache = isFont
          ? FONTS_CACHE
          : url.pathname === '/' || CORE_ASSETS.includes(url.pathname)
          ? SHELL_CACHE
          : ASSETS_CACHE;
        const cache = await caches.open(targetCache);
        if (await cache.match(url.href)) return;
        const req = isFont
          ? new Request(url.href, { mode: 'cors', credentials: 'omit' })
          : new Request(url.href, { credentials: 'same-origin' });
        const resp = await fetch(req);
        if ((resp && resp.status === 200) || (isFont && resp && resp.type === 'opaque')) {
          await cache.put(req, resp.clone());
        }
      } catch {
        // Ignore individual asset failure
      }
    })
  );
  await trimCache(FONTS_CACHE, MAX_FONT_ENTRIES);
  return buildOfflineStatus();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        CORE_ASSETS.map(async (path) => {
          try {
            const resp = await fetch(path, { cache: 'reload', credentials: 'same-origin' });
            if (resp && resp.status === 200) await cache.put(path, resp.clone());
          } catch {
            // Skip unavailable file during install
          }
        })
      );
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !KEEP_CACHES.has(key)).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  const replyPort = event.ports && event.ports[0];
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'GET_OFFLINE_STATUS') {
    event.waitUntil(
      buildOfflineStatus().then((status) => replyPort && replyPort.postMessage(status))
    );
    return;
  }
  if (data.type === 'WARM_CACHE') {
    event.waitUntil(
      warmUrls(data.urls).then((status) => replyPort && replyPort.postMessage(status))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (isGoogleFontOrigin(url.origin)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONTS_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        if (isOfflineHint()) return new Response('', { status: 504, statusText: 'Offline' });
        try {
          const resp = await fetchWithTimeout(request, 2500);
          await putIfOk(FONTS_CACHE, request, resp);
          void trimCache(FONTS_CACHE, MAX_FONT_ENTRIES);
          return resp;
        } catch {
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  if (url.origin !== self.location.origin || isBypassedPath(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        const cachedNav = (await shellCache.match(request)) || (await shellCache.match('/'));
        if (isOfflineHint() && cachedNav) return cachedNav;
        try {
          const response = await fetchWithTimeout(request, cachedNav ? NAV_TIMEOUT_MS : 8000);
          if (response && response.status === 200) {
            await putIfOk(SHELL_CACHE, request, response);
            if (url.pathname === '/') await putIfOk(SHELL_CACHE, '/', response);
          }
          return response;
        } catch {
          if (cachedNav) return cachedNav;
          return new Response('Offline — open The Library online once to cache the app shell.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  if (APP_ICON_PATHS.has(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await matchAnyCache(request);
        if (isOfflineHint() && cached) return cached;
        try {
          const resp = await fetchWithTimeout(request, 2500);
          if (resp && resp.status === 200) {
            await putIfOk(SHELL_CACHE, request, resp);
          }
          return resp;
        } catch {
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  if (isStaticMediaAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await matchAnyCache(request);
        if (cached) return cached;
        if (isOfflineHint()) return new Response('', { status: 504, statusText: 'Offline' });
        try {
          const resp = await fetch(request);
          await putIfOk(CORE_ASSETS.includes(url.pathname) ? SHELL_CACHE : ASSETS_CACHE, request, resp);
          return resp;
        } catch {
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  if (isHashedNextAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await matchAnyCache(request);
        if (cached) return cached;
        if (isOfflineHint()) return new Response('', { status: 504, statusText: 'Offline' });
        try {
          const resp = await fetchWithTimeout(request, 8000);
          await putIfOk(ASSETS_CACHE, request, resp);
          return resp;
        } catch {
          const fallback = await matchAnyCache(request);
          if (fallback) return fallback;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  if (url.pathname.startsWith('/_next/static/') || /\.(js|css)$/i.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await matchAnyCache(request);
        if (isOfflineHint() && cached) return cached;
        try {
          const resp = await fetchWithTimeout(request, cached ? DEV_CHUNK_TIMEOUT_MS : 8000);
          await putIfOk(ASSETS_CACHE, request, resp);
          return resp;
        } catch {
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
  }
});
