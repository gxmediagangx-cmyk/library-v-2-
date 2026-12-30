'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const configWithDb = firebaseConfig as typeof firebaseConfig & {
  firestoreDatabaseId?: string;
};

// Always pass the explicit firestoreDatabaseId when configured rather than assuming '(default)'
export const db = configWithDb.firestoreDatabaseId
  ? getFirestore(app, configWithDb.firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
// Keep Firebase sign-in (Email 1) strictly on basic identity scopes.
// Google Drive access (Email 2) is requested separately via lib/googleIdentity.ts.
googleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory only: never persist Google OAuth access tokens to localStorage or sessionStorage.
let cachedDriveAccessToken: string | null = null;

export function setDriveAccessToken(token: string | null): void {
  cachedDriveAccessToken = token && token.trim() ? token.trim() : null;
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

let connectionChecked = false;

export async function testConnection(): Promise<void> {
  if (connectionChecked) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      typeof navigator !== 'undefined' &&
      navigator.onLine &&
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      // Transient connectivity hiccup — retry next time user reconnects
      connectionChecked = false;
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
  window.addEventListener('online', () => {
    void testConnection();
  });
}
