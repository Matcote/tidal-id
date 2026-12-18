/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { openExtensionSettings, toFriendlyError } from '../../src/shared/errors';

describe('toFriendlyError', () => {
  it('maps Not authenticated to an auth error with Settings CTA', () => {
    const err = toFriendlyError('Not authenticated');
    expect(err.kind).toBe('auth');
    expect(err.message).toContain('Settings');
    expect(err.canOpenSettings).toBe(true);
    expect(err.canRetry).toBe(false);
    expect(err.diagnostic).toBe('Not authenticated');
  });

  it('maps 401 and 403 status codes to auth errors', () => {
    const e401 = toFriendlyError('API error 401 at https://openapi.tidal.com/v2/searchResults');
    expect(e401.kind).toBe('auth');
    expect(e401.canOpenSettings).toBe(true);
    expect(e401.canRetry).toBe(false);
    expect(e401.diagnostic).toContain('401');

    const e403 = toFriendlyError('Forbidden', 403);
    expect(e403.kind).toBe('auth');
    expect(e403.canOpenSettings).toBe(true);
    expect(e403.canRetry).toBe(false);
  });

  it('maps 429 rate-limit errors with Retry CTA', () => {
    const err = toFriendlyError('API error 429', 429);
    expect(err.kind).toBe('rate_limit');
    expect(err.message).toMatch(/too many requests/i);
    expect(err.canOpenSettings).toBe(false);
    expect(err.canRetry).toBe(true);
  });

  it('maps 5xx server errors with Retry CTA', () => {
    const err = toFriendlyError('API error 503 cf-id=abc', 503);
    expect(err.kind).toBe('server');
    expect(err.canOpenSettings).toBe(false);
    expect(err.canRetry).toBe(true);
    expect(err.diagnostic).toContain('cf-id=abc');
  });

  it('maps Invalid query without Retry or Settings CTA', () => {
    const err = toFriendlyError('Invalid query');
    expect(err.kind).toBe('invalid_query');
    expect(err.message).toContain('2–256');
    expect(err.canOpenSettings).toBe(false);
    expect(err.canRetry).toBe(false);
  });

  it('maps network errors with Retry CTA', () => {
    const err = toFriendlyError(new TypeError('Failed to fetch'));
    expect(err.kind).toBe('network');
    expect(err.message).toMatch(/network/i);
    expect(err.canRetry).toBe(true);
  });

  it('falls back to generic friendly error for unknown errors', () => {
    const err = toFriendlyError('weird unexpected boom');
    expect(err.kind).toBe('generic');
    expect(err.message).toBe('Something went wrong. Please try again.');
    expect(err.diagnostic).toBe('weird unexpected boom');
    expect(err.canRetry).toBe(true);
  });
});

describe('openExtensionSettings', () => {
  it('sends OPEN_OPTIONS message', async () => {
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockResolvedValue({ ok: true });
    await openExtensionSettings();
    expect(sendMock).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS' });
  });
});
