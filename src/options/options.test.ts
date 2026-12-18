/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

import { seedLocalStorage, getLocalStore } from '../../tests/setup/chrome-mocks';

const mockInitAuth = vi.fn().mockResolvedValue(undefined);
const mockGetCredentials = vi.fn().mockResolvedValue({ token: '' });
const mockLogoutAuth = vi.fn();

vi.mock('../shared/auth', () => ({
  initAuth: mockInitAuth,
  startLogin: vi.fn(),
  completeLogin: vi.fn(),
  logoutAuth: mockLogoutAuth,
  credentialsProvider: { getCredentials: mockGetCredentials },
}));

import type {
  decodeTidalJwtPayload as DecodeTidalJwtPayload,
  fetchUserProfile as FetchUserProfile,
} from './options';

const HTML = `
  <button id="connect-btn"></button>
  <button id="disconnect"></button>
  <div id="status-connected" class="hidden"></div>
  <div id="status-disconnected"></div>
  <strong id="username"></strong>
  <p id="message" class="hidden"></p>
  <input type="checkbox" id="selection-popup-toggle" checked />
`;

let fetchUserProfile: typeof FetchUserProfile;
let decodeTidalJwtPayload: typeof DecodeTidalJwtPayload;

beforeAll(async () => {
  document.body.innerHTML = HTML;
  const mod = await import('./options');
  fetchUserProfile = mod.fetchUserProfile;
  decodeTidalJwtPayload = mod.decodeTidalJwtPayload;
});

describe('fetchUserProfile', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns displayName from /me attributes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { attributes: { displayName: 'Matcote' } } }),
    }));
    expect(await fetchUserProfile('token123')).toBe('Matcote');
  });

  it('returns username from /me attributes when displayName is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { attributes: { username: 'matcote_user' } } }),
    }));
    expect(await fetchUserProfile('token123')).toBe('matcote_user');
  });

  it('falls back to artist name when /me has no displayName but has artistId', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            attributes: {},
            relationships: { artist: { data: { id: '999' } } },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { attributes: { name: 'Artist Mat' } } }),
      });
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchUserProfile('token123')).toBe('Artist Mat');
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://openapi.tidal.com/v2/users/me', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('https://openapi.tidal.com/v2/artists/999', expect.any(Object));
  });

  it('returns null when /me is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await fetchUserProfile('token123')).toBeNull();
  });

  it('returns null when fetch throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    expect(await fetchUserProfile('token123')).toBeNull();
  });

  it('returns null when displayName is empty string and no artistId', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { attributes: { displayName: '' } } }),
    }));
    expect(await fetchUserProfile('token123')).toBeNull();
  });
});

describe('decodeTidalJwtPayload', () => {
  it('decodes country code and user id from JWT payload', () => {
    const payload = btoa(JSON.stringify({ cc: 'CA', uid: 12345, username: 'matcote' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const token = `header.${payload}.signature`;

    expect(decodeTidalJwtPayload(token)).toMatchObject({
      cc: 'CA',
      uid: 12345,
      username: 'matcote',
    });
  });

  it('returns null for malformed tokens', () => {
    expect(decodeTidalJwtPayload('not-a-jwt')).toBeNull();
  });
});

describe('init and disconnect', () => {
  async function loadFreshOptions() {
    vi.resetModules();
    document.body.innerHTML = HTML;
    await import('./options');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  beforeEach(() => {
    mockInitAuth.mockReset().mockResolvedValue(undefined);
    mockGetCredentials.mockReset().mockResolvedValue({ token: '' });
    mockLogoutAuth.mockReset();
  });

  it('stays disconnected when tidalUsername exists but credentials have no token', async () => {
    seedLocalStorage({ tidalUsername: 'Stale User', selectionPopup: false });
    mockGetCredentials.mockResolvedValue({ token: '' });

    await loadFreshOptions();

    expect(mockInitAuth).toHaveBeenCalledTimes(1);
    expect(mockGetCredentials).toHaveBeenCalledTimes(1);
    expect(document.getElementById('status-connected')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('status-disconnected')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('connect-btn')?.classList.contains('hidden')).toBe(false);
    expect((document.getElementById('selection-popup-toggle') as HTMLInputElement).checked).toBe(false);
  });

  it('stays disconnected when initAuth or getCredentials throws', async () => {
    seedLocalStorage({ tidalUsername: 'Stale User' });
    mockInitAuth.mockRejectedValue(new Error('auth init error'));

    await loadFreshOptions();

    expect(document.getElementById('status-connected')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('status-disconnected')?.classList.contains('hidden')).toBe(false);
  });

  it('shows connected when tidalUsername exists and credentials return a valid token', async () => {
    seedLocalStorage({ tidalUsername: 'Matcote' });
    mockGetCredentials.mockResolvedValue({ token: 'valid-token' });

    await loadFreshOptions();

    expect(mockInitAuth).toHaveBeenCalledTimes(1);
    expect(mockGetCredentials).toHaveBeenCalledTimes(1);
    expect(document.getElementById('status-connected')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('status-disconnected')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('username')?.textContent).toBe('Matcote');
  });

  it('removes cached data and leftovers from older versions on disconnect', async () => {
    seedLocalStorage({
      tidalUsername: 'Matcote',
      accessToken: 'tok',
      refreshToken: 'ref',
      expiresAt: 123,
      countryCode: 'CA',
      userId: 'u1',
      favoritedTrackIds: ['t1'],
      favoritesLastFetched: 456,
      playlistsCache: [{ id: 'pl-1', type: 'playlists' }],
      playlistsLastFetched: 789,
    });
    mockGetCredentials.mockResolvedValue({ token: 'valid-token' });

    await loadFreshOptions();

    document.getElementById('disconnect')!.click();
    await Promise.resolve();
    await Promise.resolve();

    const store = getLocalStore();
    expect(mockLogoutAuth).toHaveBeenCalledTimes(1);
    expect(store['playlistsCache']).toBeUndefined();
    for (const legacyKey of ['accessToken', 'refreshToken', 'expiresAt', 'userId', 'playlistsLastFetched']) {
      expect(store[legacyKey], legacyKey).toBeUndefined();
    }
    expect(store['tidalUsername']).toBeUndefined();
    expect(store['favoritedTrackIds']).toBeUndefined();
    expect(store['favoritesLastFetched']).toBeUndefined();
    expect(document.getElementById('status-connected')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('status-disconnected')?.classList.contains('hidden')).toBe(false);
  });
});
