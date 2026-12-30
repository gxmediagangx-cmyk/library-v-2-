'use client';

import firebaseConfig from '../firebase-applet-config.json';
import { GOOGLE_DRIVE_SCOPE } from './firebase';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisErrorCallbackPayload {
  type?: 'popup_closed' | 'popup_failed_to_open' | 'unknown' | string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityApi {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (error: GisErrorCallbackPayload) => void;
      }) => GisTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityApi;
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let gisLoadPromise: Promise<void> | null = null;

export function getConfiguredOAuthClientId(): string {
  const cfg = firebaseConfig as typeof firebaseConfig & { oAuthClientId?: string };
  return typeof cfg.oAuthClientId === 'string' ? cfg.oAuthClientId.trim() : '';
}

export function mapGisErrorToMessage(
  codeOrType: string | undefined,
  description?: string
): string {
  switch (codeOrType) {
    case 'popup_closed':
    case 'access_denied':
      return '';
    case 'popup_failed_to_open':
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    default:
      return description || 'Could not complete Google Drive authorization.';
  }
}

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Drive sign-in is only available in the browser.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );
    if (existing) {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Could not load Google sign-in script. Check your internet connection.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google sign-in script. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Requests a Google Drive OAuth access token directly via Google Identity Services,
 * completely independent of Firebase Auth so users can keep Email 1 signed into Firebase
 * while picking Email 2 for Google Drive PDF backup.
 */
export async function requestDriveAccessTokenPopup(): Promise<string | null> {
  const clientId = getConfiguredOAuthClientId();
  if (!clientId) {
    throw new Error('Google OAuth Client ID is not configured in firebase-applet-config.json.');
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google sign-in client failed to initialize.');
  }

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_SCOPE,
      prompt: 'select_account',
      callback: (resp) => {
        if (settled) return;
        settled = true;
        if (resp.error) {
          const msg = mapGisErrorToMessage(resp.error, resp.error_description);
          if (!msg) {
            resolve(null);
            return;
          }
          reject(new Error(msg));
          return;
        }
        resolve(resp.access_token || null);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        const msg = mapGisErrorToMessage(err?.type);
        if (!msg) {
          resolve(null);
          return;
        }
        reject(new Error(msg));
      },
    });

    client.requestAccessToken({ prompt: 'select_account' });
  });
}
