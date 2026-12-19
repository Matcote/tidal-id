import { expect, it, vi } from 'vitest';

vi.mock('../../src/shared/auth', () => ({ initAuth: vi.fn(), credentialsProvider: {} }));

const { toFriendlyError } = await import('../../src/search/errors');
const { NOT_SIGNED_IN, TidalError } = await import('../../src/search/tidal');

it.each([
  ['being signed out', new TidalError(NOT_SIGNED_IN), /sign in/i, 'settings'],
  ['an expired session', new TidalError('API error', 401), /expired/, 'settings'],
  ['denied access', new TidalError('API error', 403), /denied/, 'settings'],
  ['a rate limit', new TidalError('API error', 429), /too many requests/i, 'retry'],
  ['a server error', new TidalError('API error', 503), /having trouble/, 'retry'],
  ['a network failure', new TypeError('Failed to fetch'), /network/i, 'retry'],
  ['anything else', new Error('boom'), /something went wrong/i, 'retry'],
])('explains %s and what to do about it', (_name, error, message, action) => {
  const friendly = toFriendlyError(error);
  expect(friendly.message).toMatch(message);
  expect(friendly.action).toBe(action);
});
