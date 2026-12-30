'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  clearDriveAccessToken,
  googleProvider,
  setDriveAccessToken,
} from '@/lib/firebase';
import { formatFirebaseAuthError } from '@/lib/authErrors';
import { clearDriveFolderCache, fetchDriveUserEmail } from '@/lib/googleDrive';
import { requestDriveAccessTokenPopup } from '@/lib/googleIdentity';
import { upsertUserProfile } from '@/lib/cloudSync';

interface DriveLinkMetadata {
  email: string | null;
  linkedAt: number;
}

const DRIVE_LINK_META_STORAGE_KEY = 'the_library_drive_link_v1';

function getDriveLinkScopeKey(uid: string | null | undefined): string {
  return uid && uid.trim() ? uid.trim() : 'local';
}

function readDriveLinkStore(): Record<string, DriveLinkMetadata> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DRIVE_LINK_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, DriveLinkMetadata>;
  } catch {
    return {};
  }
}

function loadDriveLinkMeta(uid: string | null | undefined): DriveLinkMetadata | null {
  const store = readDriveLinkStore();
  const entry = store[getDriveLinkScopeKey(uid)];
  if (!entry || typeof entry !== 'object') return null;
  const linkedAt = Number(entry.linkedAt);
  if (!Number.isFinite(linkedAt) || linkedAt <= 0) return null;
  const email = typeof entry.email === 'string' && entry.email.trim() ? entry.email.trim() : null;
  return { email, linkedAt };
}

function saveDriveLinkMeta(uid: string | null | undefined, meta: DriveLinkMetadata | null): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readDriveLinkStore();
    const key = getDriveLinkScopeKey(uid);
    if (meta) {
      store[key] = { email: meta.email, linkedAt: meta.linkedAt };
    } else {
      delete store[key];
    }
    window.localStorage.setItem(DRIVE_LINK_META_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  emailVerified: boolean;
  driveAccessToken: string | null;
  driveAccountEmail: string | null;
  driveLinkedEmail: string | null;
  drivePreviouslyLinked: boolean;
  driveConnected: boolean;
  signInWithGoogle: () => Promise<boolean>;
  connectGoogleDrive: () => Promise<string | null>;
  disconnectGoogleDrive: () => void;
  handleDriveUnauthorized: () => void;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (displayName: string, email: string, password: string) => Promise<boolean>;
  sendResetEmail: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshAuthUser: () => Promise<boolean>;
  logOut: () => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  user: null,
  authReady: false,
  authBusy: false,
  authError: null,
  emailVerified: false,
  driveAccessToken: null,
  driveAccountEmail: null,
  driveLinkedEmail: null,
  drivePreviouslyLinked: false,
  driveConnected: false,
  signInWithGoogle: async () => false,
  connectGoogleDrive: async () => null,
  disconnectGoogleDrive: () => undefined,
  handleDriveUnauthorized: () => undefined,
  signInWithEmail: async () => false,
  signUpWithEmail: async () => false,
  sendResetEmail: async () => false,
  resendVerificationEmail: async () => false,
  refreshAuthUser: async () => false,
  logOut: async () => undefined,
  clearAuthError: () => undefined,
});

function formatAuthError(
  error: unknown,
  fallback: string,
  provider: 'google' | 'email' = 'email'
): string {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : undefined;
  return formatFirebaseAuthError(error, { fallback, hostname, provider });
}

function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [driveAccessToken, setDriveTokenState] = useState<string | null>(null);
  const [driveAccountEmail, setDriveAccountEmail] = useState<string | null>(null);
  const [driveLinkedMeta, setDriveLinkedMeta] = useState<DriveLinkMetadata | null>(null);
  const activeUidRef = React.useRef<string | null>(null);
  const activeDriveTokenRef = React.useRef<string | null>(null);

  useEffect(() => {
    activeUidRef.current = user?.uid || null;
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady) return;
    const saved = loadDriveLinkMeta(user?.uid || null);
    queueMicrotask(() => {
      setDriveLinkedMeta(saved);
    });
  }, [authReady, user?.uid]);

  const applyDriveToken = useCallback((token: string | null) => {
    const clean = token && token.trim() ? token.trim() : null;
    activeDriveTokenRef.current = clean;
    if (clean) {
      setDriveAccessToken(clean);
      setDriveTokenState(clean);
      const linkedAt = Date.now();
      const targetUid = activeUidRef.current;
      const existingMeta = loadDriveLinkMeta(targetUid);
      const initialMeta: DriveLinkMetadata = {
        email: existingMeta?.email || null,
        linkedAt,
      };
      // Only persist non-secret display metadata (never the OAuth access token)
      saveDriveLinkMeta(targetUid, initialMeta);
      setDriveLinkedMeta(initialMeta);

      void fetchDriveUserEmail(clean).then((email) => {
        if (activeDriveTokenRef.current !== clean) return;
        setDriveAccountEmail(email);
        const resolvedMeta: DriveLinkMetadata = {
          email: email || existingMeta?.email || null,
          linkedAt,
        };
        saveDriveLinkMeta(targetUid, resolvedMeta);
        if (activeUidRef.current === targetUid) {
          setDriveLinkedMeta(resolvedMeta);
        }
      });
    } else {
      clearDriveAccessToken();
      clearDriveFolderCache();
      setDriveTokenState(null);
      setDriveAccountEmail(null);
    }
  }, []);

  const handleDriveUnauthorized = useCallback(() => {
    applyDriveToken(null);
  }, [applyDriveToken]);

  const disconnectGoogleDrive = useCallback(() => {
    applyDriveToken(null);
    saveDriveLinkMeta(activeUidRef.current, null);
    setDriveLinkedMeta(null);
  }, [applyDriveToken]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      activeUidRef.current = nextUser?.uid || null;
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser?.emailVerified));
      setAuthReady(true);
      if (nextUser?.emailVerified && (typeof navigator === 'undefined' || navigator.onLine)) {
        void upsertUserProfile(nextUser.uid, nextUser.displayName).catch(() => {
          // Profile sync failure is surfaced non-destructively when syncing workspace
        });
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    if (isOfflineNow()) {
      setAuthError('You are offline right now. Your library works locally — sign in when back online.');
      return false;
    }
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (error) {
      const msg = formatAuthError(error, 'Could not complete Google sign-in.', 'google');
      if (msg) setAuthError(msg);
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const connectGoogleDrive = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    if (isOfflineNow()) {
      setAuthError('You are offline right now. Connect to the internet to link Google Drive.');
      return null;
    }
    setAuthBusy(true);
    try {
      // Request Google Drive OAuth token independently via Google Identity Services
      // so the user's Firebase Auth session (Email 1) stays untouched while picking Email 2 for Drive.
      const token = await requestDriveAccessTokenPopup();
      if (token) {
        applyDriveToken(token);
      }
      return token;
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'Could not connect Google Drive right now.';
      setAuthError(msg);
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [applyDriveToken]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    if (isOfflineNow()) {
      setAuthError('You are offline right now. Your library works locally — sign in when back online.');
      return false;
    }
    setAuthBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setEmailVerified(Boolean(cred.user.emailVerified));
      return true;
    } catch (error) {
      const msg = formatAuthError(error, 'Could not sign in with that email and password.', 'email');
      if (msg) setAuthError(msg);
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      setAuthError(null);
      if (isOfflineNow()) {
        setAuthError('You are offline right now. Reconnect to create a cloud account.');
        return false;
      }
      setAuthBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const trimmedName = displayName.trim();
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName.slice(0, 80) }).catch(
            () => undefined
          );
        }
        await sendEmailVerification(cred.user).catch(() => undefined);
        setUser(auth.currentUser);
        setEmailVerified(Boolean(cred.user.emailVerified));
        return true;
      } catch (error) {
        const msg = formatAuthError(error, 'Could not create your account right now.', 'email');
        if (msg) setAuthError(msg);
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    []
  );

  const sendResetEmail = useCallback(async (email: string) => {
    setAuthError(null);
    if (isOfflineNow()) {
      setAuthError('You are offline right now. Reconnect to send a password reset email.');
      return false;
    }
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return true;
    } catch (error) {
      const msg = formatAuthError(error, 'Could not send a password reset email.', 'email');
      if (msg) setAuthError(msg);
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    if (isOfflineNow()) {
      setAuthError('You are offline right now. Reconnect to resend the verification email.');
      return false;
    }
    setAuthBusy(true);
    try {
      await sendEmailVerification(auth.currentUser);
      return true;
    } catch (error) {
      const msg = formatAuthError(error, 'Could not resend the verification email right now.', 'email');
      if (msg) setAuthError(msg);
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const refreshAuthUser = useCallback(async () => {
    if (!auth.currentUser) return false;
    setAuthBusy(true);
    try {
      await reload(auth.currentUser);
      // Refresh ID token so Firestore rules immediately see updated email_verified claim
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setEmailVerified(verified);
      setUser(auth.currentUser);
      if (verified) {
        void upsertUserProfile(auth.currentUser.uid, auth.currentUser.displayName).catch(
          () => undefined
        );
      }
      return verified;
    } catch {
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logOut = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signOut(auth);
      applyDriveToken(null);
      setEmailVerified(false);
    } catch {
      setAuthError('Could not sign out right now.');
    } finally {
      setAuthBusy(false);
    }
  }, [applyDriveToken]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        authBusy,
        authError,
        emailVerified,
        driveAccessToken,
        driveAccountEmail,
        driveLinkedEmail: driveLinkedMeta?.email || null,
        drivePreviouslyLinked: Boolean(driveLinkedMeta && !driveAccessToken),
        driveConnected: Boolean(driveAccessToken),
        signInWithGoogle,
        connectGoogleDrive,
        disconnectGoogleDrive,
        handleDriveUnauthorized,
        signInWithEmail,
        signUpWithEmail,
        sendResetEmail,
        resendVerificationEmail,
        refreshAuthUser,
        logOut,
        clearAuthError,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebaseAuth() {
  return useContext(FirebaseContext);
}
