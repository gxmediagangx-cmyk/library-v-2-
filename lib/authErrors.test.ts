import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFirebaseAuthError } from './authErrors.ts';

test('formatFirebaseAuthError keeps intentional popup cancellations silent', () => {
  assert.equal(
    formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' }, { fallback: 'Failed.' }),
    ''
  );
  assert.equal(
    formatFirebaseAuthError({ code: 'auth/cancelled-popup-request' }, { fallback: 'Failed.' }),
    ''
  );
});

test('formatFirebaseAuthError exposes unauthorized domain hostname and code', () => {
  const msg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain' },
    { fallback: 'Failed.', hostname: 'example.run.app', provider: 'google' }
  );
  assert.match(msg, /example\.run\.app/);
  assert.match(msg, /Authorized domains/i);
  assert.match(msg, /auth\/unauthorized-domain/);
});

test('formatFirebaseAuthError distinguishes google vs email operation-not-allowed', () => {
  const googleMsg = formatFirebaseAuthError(
    { code: 'auth/operation-not-allowed' },
    { fallback: 'Failed.', provider: 'google' }
  );
  assert.match(googleMsg, /Google Sign-In is not enabled/i);

  const emailMsg = formatFirebaseAuthError(
    { code: 'auth/operation-not-allowed' },
    { fallback: 'Failed.', provider: 'email' }
  );
  assert.match(emailMsg, /Email & password sign-in is not enabled/i);
});

test('formatFirebaseAuthError never swallows unmapped Firebase error codes', () => {
  const msg = formatFirebaseAuthError(
    { code: 'auth/some-future-code' },
    { fallback: 'Could not complete Google sign-in.' }
  );
  assert.equal(msg, 'Could not complete Google sign-in. (auth/some-future-code)');
});

test('formatFirebaseAuthError surfaces raw Error message when code is absent', () => {
  const msg = formatFirebaseAuthError(new Error('Iframe blocked'), {
    fallback: 'Could not sign in.',
  });
  assert.equal(msg, 'Could not sign in. (Iframe blocked)');
});
