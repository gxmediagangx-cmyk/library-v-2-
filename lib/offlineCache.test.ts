import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORE_OFFLINE_ASSETS,
  isBypassedPath,
  isCacheableAppUrl,
  isGoogleFontOrigin,
  isHashedNextAsset,
  isStaticMediaAsset,
} from './offlineCache';

test('CORE_OFFLINE_ASSETS includes app shell, manifest, icons, images, and PDF.js worker', () => {
  assert.ok(CORE_OFFLINE_ASSETS.includes('/'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/manifest.webmanifest'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/pwa-192x192.png'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/pwa-512x512.png'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/pwa-maskable-512x512.png'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/apple-touch-icon.png'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/pdf.worker.min.mjs'));
  assert.ok(CORE_OFFLINE_ASSETS.includes('/images/library_banner.jpg'));
});

test('isHashedNextAsset separates immutable production bundles from dev chunks', () => {
  assert.equal(isHashedNextAsset('/_next/static/chunks/main-app-1a2b3c4d5e6f.js'), true);
  assert.equal(isHashedNextAsset('/_next/static/css/9f8e7d6c5b4a.css'), true);
  assert.equal(isHashedNextAsset('/_next/static/media/font.woff2'), true);
  assert.equal(isHashedNextAsset('/_next/static/chunks/app/page.js'), false);
  assert.equal(isHashedNextAsset('/_next/static/chunks/webpack.js'), false);
});

test('isStaticMediaAsset and isGoogleFontOrigin classify offline assets cleanly', () => {
  assert.equal(isStaticMediaAsset('/pdf.worker.min.mjs'), true);
  assert.equal(isStaticMediaAsset('/manifest.webmanifest'), true);
  assert.equal(isStaticMediaAsset('/images/library_banner.jpg'), true);
  assert.equal(isStaticMediaAsset('/api/health'), false);

  assert.equal(isGoogleFontOrigin('https://fonts.googleapis.com'), true);
  assert.equal(isGoogleFontOrigin('https://fonts.gstatic.com'), true);
  assert.equal(isGoogleFontOrigin('https://firestore.googleapis.com'), false);
});

test('isCacheableAppUrl caches app assets and Google Fonts while bypassing Firebase and APIs', () => {
  const origin = 'https://thelibrary.example';
  assert.equal(isCacheableAppUrl('/', origin), true);
  assert.equal(isCacheableAppUrl('/_next/static/chunks/abc-12345678.js', origin), true);
  assert.equal(isCacheableAppUrl('/pdf.worker.min.mjs', origin), true);
  assert.equal(isCacheableAppUrl('https://fonts.googleapis.com/css2?family=Fraunces', origin), true);
  assert.equal(isCacheableAppUrl('https://fonts.gstatic.com/s/fraunces/v1/x.woff2', origin), true);

  assert.equal(isCacheableAppUrl('/api/gemini', origin), false);
  assert.equal(isBypassedPath('/_next/webpack-hmr'), true);
  assert.equal(isCacheableAppUrl('https://firestore.googleapis.com/v1/projects/x', origin), false);
  assert.equal(isCacheableAppUrl('https://identitytoolkit.googleapis.com/v1/accounts', origin), false);
});
