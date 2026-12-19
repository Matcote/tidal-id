import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../setup/msw-server';
import { getLocalStore, seedLocalStorage } from '../setup/chrome-mocks';
import { TIDAL_API_BASE as API } from '../setup/handlers';

const getCredentials = vi.fn();
vi.mock('../../src/shared/auth', () => ({
  initAuth: () => Promise.resolve(),
  credentialsProvider: { bus: () => {}, getCredentials: () => getCredentials() },
}));

const tidal = await import('../../src/search/tidal');

const FAVORITES = `${API}/userCollectionTracks/:id/relationships/items`;
const PLAYLIST_ITEMS = `${API}/playlists/:id/relationships/items`;
const status = (code: number, headers?: Record<string, string>) =>
  new HttpResponse(null, { status: code, ...(headers ? { headers } : {}) });
const track = (id: string) => ({ id, type: 'tracks' });

/** Makes /tracks return a track for every requested ID, so searches show which IDs they found. */
function echoTracks(): void {
  server.use(http.get(`${API}/tracks`, ({ request }) => HttpResponse.json({
    data: new URL(request.url).searchParams.getAll('filter[id]').flatMap((ids) => ids.split(',')).map(track),
  })));
}
const searchIds = async (text: string) => (await tidal.search(text)).map(({ id }) => id);

beforeEach(() => {
  getCredentials.mockResolvedValue({ token: 'test-token' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('search', () => {
  it.each(['silicon', 'Björk / AC/DC & 100% + 🎵?'])('filters by %s and follows the ID Tidal returns', async (text) => {
    const opaqueId = 'opaque:result/+==';
    echoTracks();
    server.use(
      http.get(`${API}/searchResults`, ({ request }) => {
        const { searchParams } = new URL(request.url);
        expect(searchParams.get('filter[query]')).toBe(text);
        expect(searchParams.get('countryCode')).toBe('CA');
        return HttpResponse.json({ data: [{ id: opaqueId, type: 'searchResults' }] });
      }),
      http.get(`${API}/searchResults/:id/relationships/tracks`, ({ params, request }) => {
        expect(request.url).not.toContain('include=');
        // Like the real API, which rejects search text used as an ID
        return params['id'] === opaqueId ? HttpResponse.json({ data: [track('t1')] }) : status(400);
      }),
    );
    expect(await searchIds(text)).toEqual(['t1']);
  });

  it('uses track IDs that come with the lookup', async () => {
    echoTracks();
    server.use(
      http.get(`${API}/searchResults`, () => HttpResponse.json({
        data: [{ id: 'r1', type: 'searchResults', relationships: { tracks: { data: [track('t1')] } } }],
      })),
      http.get(`${API}/searchResults/:id/relationships/tracks`, () => status(400)),
    );
    expect(await searchIds('silicon')).toEqual(['t1']);
  });

  it('returns nothing when Tidal finds nothing', async () => {
    server.use(http.get(`${API}/searchResults`, () => HttpResponse.json({ data: [] })));
    expect(await tidal.search('zzzz')).toEqual([]);
  });

  it('loads artists and 160px artwork in the user\'s country', async () => {
    seedLocalStorage({ countryCode: 'US' });
    const urls: string[] = [];
    server.use(
      http.get(`${API}/searchResults/:id/relationships/tracks`, () => HttpResponse.json({ data: [track('t1')] })),
      http.get(`${API}/tracks`, ({ request }) => {
        urls.push(decodeURIComponent(request.url));
        return HttpResponse.json({
          data: [{
            ...track('t1'),
            attributes: { title: 'Windowlicker', duration: 'PT6M7S' },
            relationships: {
              artists: { data: [{ id: 'ar1', type: 'artists' }] },
              albums: { data: [{ id: 'al1', type: 'albums' }] },
            },
          }],
          included: [
            { id: 'ar1', type: 'artists', attributes: { name: 'Aphex Twin' } },
            { id: 'al1', type: 'albums' }, // Without its artwork; the one from /albums must win
          ],
        });
      }),
      http.get(`${API}/albums`, ({ request }) => {
        urls.push(decodeURIComponent(request.url));
        return HttpResponse.json({
          data: [{ id: 'al1', type: 'albums', relationships: { coverArt: { data: [{ id: 'aw1', type: 'artworks' }] } } }],
          included: [{ id: 'aw1', type: 'artworks', attributes: { files: [{ href: 'https://img/160.jpg', meta: { width: 160 } }] } }],
        });
      }),
    );
    expect(await tidal.search('windowlicker')).toEqual([{
      id: 't1', title: 'Windowlicker', artists: [{ id: 'ar1', name: 'Aphex Twin' }], duration: '6:07', artUrl: 'https://img/160.jpg',
    }]);
    for (const part of ['countryCode=US', 'include=artists', 'include=albums', 'filter[id]=t1']) expect(urls[0]).toContain(part);
    for (const part of ['countryCode=US', 'include=coverArt', 'filter[id]=al1']) expect(urls[1]).toContain(part);
  });

  it('still shows tracks when artwork fails', async () => {
    server.use(
      http.get(`${API}/searchResults/:id/relationships/tracks`, () => HttpResponse.json({ data: [track('t1')] })),
      http.get(`${API}/tracks`, () => HttpResponse.json({
        data: [{ ...track('t1'), relationships: { albums: { data: [{ id: 'al1', type: 'albums' }] } } }],
      })),
      http.get(`${API}/albums`, () => status(500)),
    );
    expect(await searchIds('silicon')).toEqual(['t1']);
  });

  it.each([400, 401, 403])('reports a %s without trying suggestions', async (code) => {
    const suggestions = vi.fn(() => HttpResponse.json({ data: [] }));
    server.use(http.get(`${API}/searchResults`, () => status(code)), http.get(`${API}/searchSuggestions`, suggestions));
    await expect(tidal.search('silicon')).rejects.toMatchObject({ status: code });
    expect(suggestions).not.toHaveBeenCalled();
  });

  it.each([
    ['the lookup', `${API}/searchResults`],
    ['its tracks', `${API}/searchResults/:id/relationships/tracks`],
  ])('falls back to the tracks among search suggestions when %s is down', async (_name, url) => {
    echoTracks();
    server.use(
      http.get(url, () => status(503)),
      http.get(`${API}/searchSuggestions/:id/relationships/directHits`, ({ params }) => {
        expect(params['id']).toBe('opaque-suggestion-id');
        return HttpResponse.json({ data: [{ id: 'ar1', type: 'artists' }, track('t2')] });
      }),
    );
    expect(await searchIds('silicon')).toEqual(['t2']);
  });

  it('uses suggestions that come with their lookup', async () => {
    echoTracks();
    server.use(
      http.get(`${API}/searchResults`, () => status(503)),
      http.get(`${API}/searchSuggestions`, () => HttpResponse.json({
        data: [{ id: 's1', type: 'searchSuggestions', relationships: { directHits: { data: [track('t2')] } } }],
      })),
    );
    expect(await searchIds('silicon')).toEqual(['t2']);
  });
});

describe('playlists', () => {
  it('lists the user\'s own playlists across pages', async () => {
    vi.useFakeTimers();
    server.use(http.get(`${API}/playlists`, ({ request }) => {
      const { searchParams } = new URL(request.url);
      expect(searchParams.get('filter[owners.id]')).toBe('me');
      return HttpResponse.json(searchParams.get('page[cursor]') === 'next'
        ? { data: [{ id: 'p2', type: 'playlists' }], links: {} }
        : { data: [{ id: 'p1', type: 'playlists', attributes: { name: 'Mix' } }], links: { next: '/playlists?page[cursor]=next' } });
    }));
    const playlists = tidal.getPlaylists();
    await vi.advanceTimersByTimeAsync(300);
    expect(await playlists).toEqual([{ id: 'p1', name: 'Mix' }, { id: 'p2', name: 'Untitled Playlist' }]);
  });

  it('adds a track, and accepts one that is already there', async () => {
    const bodies: unknown[] = [];
    server.use(http.post(PLAYLIST_ITEMS, async ({ request, params }) => {
      expect(params['id']).toBe('p1');
      bodies.push(await request.json());
      return status(bodies.length === 1 ? 204 : 409);
    }));
    await tidal.addToPlaylist('t1', 'p1');
    await tidal.addToPlaylist('t1', 'p1');
    expect(bodies[0]).toEqual({ data: [track('t1')] });
  });

  it('reports a failed add', async () => {
    server.use(http.post(PLAYLIST_ITEMS, () => status(403)));
    await expect(tidal.addToPlaylist('t1', 'p1')).rejects.toMatchObject({ status: 403 });
  });
});

describe('favorites', () => {
  const twoPages = (second: () => Response) => http.get(FAVORITES, ({ request, params }) => {
    expect(params['id']).toBe('me');
    return new URL(request.url).searchParams.has('page[cursor]')
      ? second() as HttpResponse<null>
      : HttpResponse.json({ data: [track('a')], links: { next: '/items?page[cursor]=next' } });
  });

  it('loads every page and caches the result', async () => {
    vi.useFakeTimers();
    server.use(twoPages(() => HttpResponse.json({ data: [track('b')], links: {} })));
    const favorites = tidal.getFavorites();
    await vi.advanceTimersByTimeAsync(500);
    expect(await favorites).toEqual(['a', 'b']);
    expect(getLocalStore()['favoritedTrackIds']).toEqual(['a', 'b']);
  });

  it('keeps the old cache when a page fails', async () => {
    vi.useFakeTimers();
    seedLocalStorage({ favoritedTrackIds: ['a', 'b'], favoritesLastFetched: 1 });
    server.use(twoPages(() => status(500)));
    const failed = expect(tidal.getFavorites()).rejects.toMatchObject({ status: 500 });
    await vi.advanceTimersByTimeAsync(500);
    await failed;
    expect(getLocalStore()).toMatchObject({ favoritedTrackIds: ['a', 'b'], favoritesLastFetched: 1 });
  });

  it('uses a fresh cache, including changes made here, without a request', async () => {
    seedLocalStorage({ favoritedTrackIds: ['a', 'b'], favoritesLastFetched: 1 });
    await tidal.setFavorite('c', true);
    await tidal.setFavorite('a', false);
    server.use(http.get(FAVORITES, () => status(500)));
    expect(await tidal.getFavorites()).toEqual(['b', 'c']);
  });

  it.each([
    ['POST', true, http.post],
    ['DELETE', false, http.delete],
  ] as const)('sends a %s to the collection', async (_method, favorited, on) => {
    let body: unknown;
    server.use(on(FAVORITES, async ({ request, params }) => {
      expect(params['id']).toBe('me');
      body = await request.json();
      return status(204);
    }));
    await tidal.setFavorite('t1', favorited);
    expect(body).toEqual({ data: [track('t1')] });
  });

  it('survives the panel closing: the request outlives the page, and the next panel reloads favorites', async () => {
    seedLocalStorage({ favoritedTrackIds: ['a'], favoritesLastFetched: Date.now() });
    const keepalive = vi.fn();
    server.use(http.post(FAVORITES, ({ request }) => {
      keepalive(request.keepalive);
      expect(getLocalStore()).not.toHaveProperty('favoritesLastFetched');
      return status(204);
    }));
    await tidal.setFavorite('t1', true);
    expect(keepalive).toHaveBeenCalledWith(true);
  });

  it('accepts adding a favorite twice and removing a missing one', async () => {
    server.use(http.post(FAVORITES, () => status(409)), http.delete(FAVORITES, () => status(404)));
    await tidal.setFavorite('t1', true);
    expect(getLocalStore()['favoritedTrackIds']).toEqual(['t1']);
    await tidal.setFavorite('t1', false);
    expect(getLocalStore()['favoritedTrackIds']).toEqual([]);
  });

  it('believes the collection when Tidal reports an error for a change it made', async () => {
    vi.useFakeTimers();
    // The track is on the first page, so the broken second one doesn't matter
    server.use(http.post(FAVORITES, () => status(500)), twoPages(() => status(500)));
    await tidal.setFavorite('a', true);
    expect(getLocalStore()['favoritedTrackIds']).toEqual(['a']);
  });

  it.each([
    ['the collection disagrees', () => HttpResponse.json({ data: [track('t1')] })],
    ['the collection can\'t be loaded', () => status(500)],
  ])('reports a failed removal when %s', async (_name, respond) => {
    seedLocalStorage({ favoritedTrackIds: ['t1'] });
    server.use(http.delete(FAVORITES, () => status(502)), http.get(FAVORITES, respond));
    await expect(tidal.setFavorite('t1', false)).rejects.toMatchObject({ status: 502 });
    expect(getLocalStore()['favoritedTrackIds']).toEqual(['t1']);
  });
});

describe('requests', () => {
  it('sends the token and the JSON:API accept header', async () => {
    let headers!: Headers;
    server.use(http.get(`${API}/playlists`, ({ request }) => {
      headers = request.headers;
      return HttpResponse.json({ data: [] });
    }));
    await tidal.getPlaylists();
    expect(headers.get('Authorization')).toBe('Bearer test-token');
    expect(headers.get('Accept')).toBe('application/vnd.api+json');
  });

  it.each([
    ['has no token', () => getCredentials.mockResolvedValue({ token: '' })],
    ['fails', () => getCredentials.mockRejectedValue(new Error('storage error'))],
  ])('reports being signed out when the auth SDK %s', async (_name, arrange) => {
    arrange();
    await expect(tidal.getPlaylists()).rejects.toThrow(tidal.NOT_SIGNED_IN);
  });

  it('describes failures with their status and body', async () => {
    server.use(http.get(`${API}/playlists`, () =>
      HttpResponse.json({ errors: [{ detail: 'Search exploded' }] }, { status: 500 })));
    await expect(tidal.getPlaylists()).rejects.toMatchObject({
      status: 500,
      message: expect.stringMatching(/API error 500 at .*Search exploded/) as string,
    });
  });

  it.each([
    ['Retry-After', { 'Retry-After': '5' }, 5000],
    ['3 seconds without one', undefined, 3000],
  ])('waits out a rate limit for %s', async (_name, headers, wait) => {
    vi.useFakeTimers();
    let calls = 0;
    server.use(http.get(`${API}/playlists`, () => (calls++ ? HttpResponse.json({ data: [] }) : status(429, headers))));
    const playlists = tidal.getPlaylists();
    await vi.advanceTimersByTimeAsync(wait - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await playlists).toEqual([]);
    expect(calls).toBe(2);
  });

  it('gives up on a rate limit after 3 attempts, and on other errors at once', async () => {
    vi.useFakeTimers();
    const respond = vi.fn(() => status(429));
    server.use(http.get(`${API}/playlists`, respond));
    const limited = expect(tidal.getPlaylists()).rejects.toMatchObject({ status: 429 });
    await vi.runAllTimersAsync();
    await limited;
    expect(respond).toHaveBeenCalledTimes(3);

    respond.mockClear().mockImplementation(() => status(401));
    await expect(tidal.getPlaylists()).rejects.toMatchObject({ status: 401 });
    expect(respond).toHaveBeenCalledTimes(1);
  });
});
