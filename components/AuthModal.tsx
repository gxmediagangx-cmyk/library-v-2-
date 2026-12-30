'use client';

import React, { useState } from 'react';
import { CheckCircle2, Mail, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useFirebaseAuth } from './FirebaseProvider';

interface AuthModalProps {
  onClose: () => void;
}

type AuthTab = 'signin' | 'signup' | 'reset';

export function AuthModal({ onClose }: AuthModalProps) {
  const {
    user,
    authBusy,
    authError,
    emailVerified,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendResetEmail,
    resendVerificationEmail,
    refreshAuthUser,
    clearAuthError,
  } = useFirebaseAuth();

  const [tab, setTab] = useState<AuthTab>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setInfoMessage(null);
    clearAuthError();
  };

  const handleGoogle = async () => {
    setInfoMessage(null);
    const ok = await signInWithGoogle();
    if (ok) onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInfoMessage(null);
    clearAuthError();

    if (tab === 'signin') {
      const ok = await signInWithEmail(email, password);
      if (ok) onClose();
      return;
    }

    if (tab === 'signup') {
      const ok = await signUpWithEmail(displayName, email, password);
      if (ok) {
        setInfoMessage(
          'Account created! We sent a verification link to your email so cloud backup can turn on right after you confirm it.'
        );
      }
      return;
    }

    if (tab === 'reset') {
      const ok = await sendResetEmail(email);
      if (ok) {
        setInfoMessage(
          'If an account exists for that email, a password reset link is on its way.'
        );
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131210]/55 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to The Library"
        className="w-full max-w-md rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-7 shadow-[0_24px_64px_rgba(38,35,32,0.18)] dark:border-[#2C2822] dark:bg-[#1B1916]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4 dark:border-[#28241F]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#8E7043] dark:text-[#C9A96E]">
              Personal Account
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#262320] dark:text-[#F2EFE7]">
              {user && !emailVerified
                ? 'Verify your email'
                : tab === 'signup'
                ? 'Create your library'
                : tab === 'reset'
                ? 'Reset password'
                : 'Sign in'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close sign-in dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#736C62] transition-colors hover:bg-[#F2EFE8] hover:text-[#262320] dark:text-[#A39B8F] dark:hover:bg-[#24211C] dark:hover:text-[#F2EFE7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user && !emailVerified ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] p-4 dark:border-[#2C2822] dark:bg-[#131210]">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#8E7043] dark:text-[#C9A96E]" />
              <div className="space-y-1 text-xs leading-relaxed text-[#433E38] dark:text-[#DED8CC]">
                <p>
                  We sent a confirmation link to{' '}
                  <span className="font-medium text-[#262320] dark:text-[#F2EFE7]">
                    {user.email}
                  </span>
                  .
                </p>
                <p>
                  Your books and notes are already saved locally on this device. Once verified,
                  private cloud backup turns on automatically.
                </p>
              </div>
            </div>

            {infoMessage && (
              <p className="rounded-xl border border-[#CFE0D8] bg-[#EFF6F2] px-3.5 py-2.5 text-xs text-[#1F3F36] dark:border-[#294037] dark:bg-[#16211D] dark:text-[#B8DEC2]">
                {infoMessage}
              </p>
            )}
            {authError && (
              <p className="rounded-xl border border-[#E5C6C5] bg-[#FAF1F1] px-3.5 py-2.5 text-xs text-[#6E2B2A] dark:border-[#4A2524] dark:bg-[#221514] dark:text-[#F0B8B8]">
                {authError}
              </p>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  const verified = await refreshAuthUser();
                  if (verified) {
                    onClose();
                  } else {
                    setInfoMessage(
                      'Not verified yet — click the link in your email inbox (check spam too), then try again.'
                    );
                  }
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F3F36] px-4 py-2.5 text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                I&apos;ve verified — continue
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  const ok = await resendVerificationEmail();
                  if (ok) setInfoMessage('Verification email sent again.');
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#262320] transition-colors hover:bg-[#F5F2EB] disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Resend verification email
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="space-y-2">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogle()}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#262320] shadow-[0_2px_8px_rgba(38,35,32,0.04)] transition-colors hover:border-[#1F3F36] hover:bg-[#F5F2EB] disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:hover:border-[#C9A96E]"
              >
                <ShieldCheck className="h-4 w-4 text-[#1F3F36] dark:text-[#C9A96E]" />
                {authBusy ? 'Connecting...' : 'Continue with Google'}
              </button>
              <p className="text-center text-[11px] leading-snug text-[#8E867B]">
                Google Drive PDF backup is connected separately in Storage &amp; backup, so you can
                pick a different Google account if you prefer.
              </p>
            </div>

            {authError && (
              <p
                role="alert"
                className="select-text rounded-xl border border-[#E5C6C5] bg-[#FAF1F1] px-3.5 py-2.5 text-xs leading-relaxed text-[#6E2B2A] dark:border-[#4A2524] dark:bg-[#221514] dark:text-[#F0B8B8]"
              >
                {authError}
              </p>
            )}

            <div className="flex items-center gap-3 text-[11px] text-[#8E867B]">
              <div className="h-px flex-1 bg-[#ECE7DD] dark:bg-[#28241F]" />
              <span>or use email</span>
              <div className="h-px flex-1 bg-[#ECE7DD] dark:bg-[#28241F]" />
            </div>

            {tab !== 'reset' && (
              <div className="grid grid-cols-2 rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] p-1 dark:border-[#28241F] dark:bg-[#131210]">
                <button
                  type="button"
                  onClick={() => switchTab('signin')}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-all ${
                    tab === 'signin'
                      ? 'bg-[#FFFFFF] text-[#262320] shadow-xs dark:bg-[#23201B] dark:text-[#F2EFE7]'
                      : 'text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F]'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('signup')}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-all ${
                    tab === 'signup'
                      ? 'bg-[#FFFFFF] text-[#262320] shadow-xs dark:bg-[#23201B] dark:text-[#F2EFE7]'
                      : 'text-[#736C62] hover:text-[#262320] dark:text-[#A39B8F]'
                  }`}
                >
                  Create account
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              {tab === 'signup' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1 block text-[11px] font-medium tracking-[0.06em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                  >
                    Name (optional)
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                    className="w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1 block text-[11px] font-medium tracking-[0.06em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
                />
              </div>

              {tab !== 'reset' && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="mb-1 block text-[11px] font-medium tracking-[0.06em] uppercase text-[#736C62] dark:text-[#A39B8F]"
                  >
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={tab === 'signup' ? 'At least 6 characters' : 'Your password'}
                    autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                    className="w-full rounded-xl border border-[#DDD6C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#262320] focus:border-[#1F3F36] focus:outline-none focus:ring-2 focus:ring-[#1F3F36]/12 dark:border-[#2E2A24] dark:bg-[#131210] dark:text-[#F2EFE7] dark:focus:border-[#C9A96E]"
                  />
                </div>
              )}

              {infoMessage && (
                <p className="rounded-xl border border-[#CFE0D8] bg-[#EFF6F2] px-3.5 py-2.5 text-xs leading-relaxed text-[#1F3F36] dark:border-[#294037] dark:bg-[#16211D] dark:text-[#B8DEC2]">
                  {infoMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[#1F3F36] px-4 py-2.5 text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#17312A] disabled:opacity-50 dark:bg-[#C9A96E] dark:text-[#131210] dark:hover:bg-[#D4B67F]"
              >
                {authBusy
                  ? 'Please wait...'
                  : tab === 'signup'
                  ? 'Create account'
                  : tab === 'reset'
                  ? 'Send reset link'
                  : 'Sign in with email'}
              </button>
            </form>

            <div className="flex items-center justify-between pt-1 text-xs text-[#736C62] dark:text-[#A39B8F]">
              {tab === 'signin' ? (
                <button
                  type="button"
                  onClick={() => switchTab('reset')}
                  className="underline-offset-4 hover:text-[#262320] hover:underline dark:hover:text-[#F2EFE7]"
                >
                  Forgot password?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => switchTab('signin')}
                  className="underline-offset-4 hover:text-[#262320] hover:underline dark:hover:text-[#F2EFE7]"
                >
                  Back to sign in
                </button>
              )}
              <span className="text-[11px] text-[#8E867B]">Private per-account sync</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
