export interface FormatAuthErrorOptions {
  fallback: string;
  hostname?: string;
  provider?: 'google' | 'email';
}

function extractAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const raw = (error as { code?: unknown }).code;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
}

function extractAuthErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.trim();
  if (error && typeof error === 'object' && 'message' in error) {
    const raw = (error as { message?: unknown }).message;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
}

export function formatFirebaseAuthError(
  error: unknown,
  options: FormatAuthErrorOptions
): string {
  const { fallback, hostname, provider = 'email' } = options;
  const code = extractAuthErrorCode(error);
  const rawMessage = extractAuthErrorMessage(error);
  const hostLabel = hostname && hostname.trim() ? hostname.trim() : 'this domain';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/popup-blocked':
      return `Sign-in popup was blocked by your browser. Allow popups for ${hostLabel} (or open The Library in its own browser tab) and try again. (${code})`;
    case 'auth/unauthorized-domain':
      return `This domain (${hostLabel}) is not authorized for sign-in yet. Add "${hostLabel}" in Firebase Console → Authentication → Settings → Authorized domains. (${code})`;
    case 'auth/operation-not-allowed':
      return provider === 'google'
        ? `Google Sign-In is not enabled in the Firebase Console yet. Enable Google under Authentication → Sign-in method. (${code})`
        : `Email & password sign-in is not enabled in the Firebase Console yet. Use Google Sign-In, or enable Email/Password under Authentication → Sign-in method. (${code})`;
    case 'auth/admin-restricted-operation':
      return `Sign-in or new sign-ups are currently restricted in Firebase Authentication settings. (${code})`;
    case 'auth/configuration-not-found':
      return `Firebase Authentication is not configured for this project yet. Check Authentication setup in the Firebase Console. (${code})`;
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return `This browser or embedded view blocked sign-in storage/popups. Open The Library in a standard browser tab (with cookies enabled) and try again. (${code})`;
    case 'auth/internal-error':
      return `Google/Firebase returned an internal sign-in error on ${hostLabel}. Check that "${hostLabel}" is in Authorized domains and third-party cookies/popups are allowed. (${code})`;
    case 'auth/account-exists-with-different-credential':
      return `An account with this email already exists using a different sign-in method. Sign in with the original method first. (${code})`;
    case 'auth/user-disabled':
      return `This account has been disabled in Firebase Authentication. (${code})`;
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/weak-password':
      return 'Choose a password with at least 6 characters.';
    case 'auth/email-already-in-use':
      return 'An account with that email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Double-check your details or reset your password.';
    case 'auth/too-many-requests':
      return `Too many attempts right now. Wait a minute and try again. (${code})`;
    case 'auth/network-request-failed':
      return 'Network error — check your internet connection and try again.';
    case 'auth/timeout':
      return `Sign-in timed out. Check your connection and try again. (${code})`;
    default: {
      if (code) return `${fallback} (${code})`;
      if (rawMessage) return `${fallback} (${rawMessage})`;
      return fallback;
    }
  }
}
