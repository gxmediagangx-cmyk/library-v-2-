import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfiguredOAuthClientId, mapGisErrorToMessage } from './googleIdentity';

test('getConfiguredOAuthClientId returns non-empty client id from config', () => {
  const clientId = getConfiguredOAuthClientId();
  assert.equal(typeof clientId, 'string');
  assert.ok(clientId.endsWith('.apps.googleusercontent.com'));
});

test('mapGisErrorToMessage treats popup cancellation silently and explains blocked popups', () => {
  assert.equal(mapGisErrorToMessage('popup_closed'), '');
  assert.equal(mapGisErrorToMessage('access_denied'), '');
  assert.match(mapGisErrorToMessage('popup_failed_to_open'), /Popup was blocked/i);
  assert.equal(mapGisErrorToMessage('server_error', 'Temporary issue'), 'Temporary issue');
});
