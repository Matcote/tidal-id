// Every Tidal API call. Functions return plain objects and throw TidalError.

import { createAPIClient } from '@tidal-music/api';
import { credentialsProvider, initAuth } from '../shared/auth';
import { buildTracks } from './tracks';
import type { Resource, Track } from './tracks';

export interface Playlist { id: string; name: string }

export class TidalError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export const NOT_SIGNED_IN = 'Not authenticated';
const MAX_ATTEMPTS = 3;
const MAX_PAGES = 200;
const FAVORITES_CACHE_TTL = 5 * 60 * 1000;

const client = createAPIClient(credentialsProvider, undefined, { status: { maxRetries: 0 } });
client.use({
  onRequest({ request }) {
    request.headers.set('Accept', 'application/vnd.api+json');
    return request;
  },
});

// ─── Search ──────────────────────────────────────────────────────────────────

export async function search(text: string): Promise<Track[]> {
  const countryCode = await getCountryCode();
  try {
    return await loadTracks(await searchTrackIds(text, countryCode), countryCode);
  } catch (err) {
    // Only an outage is worth a second endpoint; it can't fix authorization or validation errors.
    if (!(err instanceof TidalError && err.status && err.status >= 500)) throw err;
    console.warn('[tidl] Search failed, trying search suggestions:', err);
    return loadTracks(await suggestedTrackIds(text, countryCode), countryCode);
  }
}

// Search text is a filter, not a resource ID: Tidal returns an opaque ID to follow.
async function searchTrackIds(text: string, countryCode: string): Promise<string[]> {
  const found = await call(() => client.GET('/searchResults', {
    params: { query: { countryCode, 'filter[query]': text } },
    // The SDK allows reserved characters by default; search text must be escaped.
    querySerializer: { allowReserved: false },
  }));
  const result = found?.data[0];
  if (!result) return [];
  const inline = result.relationships?.tracks?.data;
  if (inline) return trackIds(inline);
  const tracks = await call(() => client.GET('/searchResults/{id}/relationships/tracks', {
    params: { path: { id: result.id }, query: { countryCode } },
  }));
  return trackIds(tracks?.data);
}

async function suggestedTrackIds(text: string, countryCode: string): Promise<string[]> {
  const found = await call(() => client.GET('/searchSuggestions', {
    params: { query: { countryCode, 'filter[query]': text } },
    querySerializer: { allowReserved: false },
  }));
  const suggestion = found?.data[0];
  if (!suggestion) return [];
  const inline = suggestion.relationships?.directHits?.data;
  if (inline) return trackIds(inline);
  const hits = await call(() => client.GET('/searchSuggestions/{id}/relationships/directHits', {
    params: { path: { id: suggestion.id }, query: { countryCode } },
  }));
  return trackIds(hits?.data);
}

async function loadTracks(ids: string[], countryCode: string): Promise<Track[]> {
  if (!ids.length) return [];
  const tracks = await call(() => client.GET('/tracks', {
    params: { query: { countryCode, include: ['artists', 'albums'], 'filter[id]': ids } },
  }));
  const trackResources = asResources(tracks?.data);
  const albumIds = trackResources.flatMap((track) => track.relationships?.['albums']?.data ?? []).map(({ id }) => id);
  return buildTracks(ids, [
    ...trackResources,
    ...asResources(tracks?.included),
    ...(await loadAlbumArt([...new Set(albumIds)], countryCode)),
  ]);
}

// Tracks are still useful without artwork, so a failure here isn't one for the search.
async function loadAlbumArt(ids: string[], countryCode: string): Promise<Resource[]> {
  if (!ids.length) return [];
  try {
    const albums = await call(() => client.GET('/albums', {
      params: { query: { countryCode, include: ['coverArt'], 'filter[id]': ids } },
    }));
    return [...asResources(albums?.data), ...asResources(albums?.included)];
  } catch (err) {
    console.warn('[tidl] Album artwork failed to load:', err);
    return [];
  }
}

// The SDK types each resource separately; tracks only need what they have in common.
const asResources = (resources: unknown) => (resources ?? []) as Resource[];

function trackIds(items: { id: string; type: string }[] = []): string[] {
  return [...new Set(items.filter(({ type }) => type === 'tracks').map(({ id }) => id))];
}

// ─── Playlists ───────────────────────────────────────────────────────────────

export async function getPlaylists(): Promise<Playlist[]> {
  const countryCode = await getCountryCode();
  const playlists: Playlist[] = [];
  const pages = paginate(300, (cursor) => call(() => client.GET('/playlists', {
    params: { query: { countryCode, 'filter[owners.id]': ['me'], ...cursor } },
  })));
  for await (const { id, attributes } of pages) {
    playlists.push({ id, name: attributes?.name ?? 'Untitled Playlist' });
  }
  return playlists;
}

export async function addToPlaylist(trackId: string, playlistId: string): Promise<void> {
  await unless(409, call(() => client.POST('/playlists/{id}/relationships/items', {
    params: { path: { id: playlistId } },
    body: { data: [{ id: trackId, type: 'tracks' }] },
    keepalive: true, // Finishes even if the panel closes
  })));
}

// ─── Favorites ───────────────────────────────────────────────────────────────

/** Favorite track IDs, at most 5 minutes old. */
export async function getFavorites(): Promise<string[]> {
  const { favoritedTrackIds, favoritesLastFetched = 0 } = await chrome.storage.local.get([
    'favoritedTrackIds', 'favoritesLastFetched',
  ]) as { favoritedTrackIds?: string[]; favoritesLastFetched?: number };
  if (favoritedTrackIds && Date.now() - favoritesLastFetched < FAVORITES_CACHE_TTL) return favoritedTrackIds;

  const ids: string[] = [];
  for await (const id of fetchFavoriteIds()) ids.push(id);
  await cacheFavorites(ids);
  return ids;
}

export async function setFavorite(trackId: string, favorited: boolean): Promise<void> {
  const options = {
    params: { path: { id: 'me' } },
    body: { data: [{ id: trackId, type: 'tracks' as const }] },
    keepalive: true, // Finishes even if the panel closes
  };
  // Expire the cache first: if the panel closes, nothing is left to update it afterwards.
  await chrome.storage.local.remove('favoritesLastFetched');
  try {
    await (favorited
      ? unless(409, call(() => client.POST('/userCollectionTracks/{id}/relationships/items', options)))
      : unless(404, call(() => client.DELETE('/userCollectionTracks/{id}/relationships/items', options))));
  } catch (err) {
    // Tidal can report an error for a change it made, so believe the collection instead.
    if ((await isFavorite(trackId)) !== favorited) throw err;
  }

  const { favoritedTrackIds = [] } = await chrome.storage.local.get('favoritedTrackIds') as {
    favoritedTrackIds?: string[];
  };
  const others = favoritedTrackIds.filter((id) => id !== trackId);
  await cacheFavorites(favorited ? [...others, trackId] : others);
}

/** Whether Tidal has the track as a favorite, or null when that can't be determined. */
async function isFavorite(trackId: string): Promise<boolean | null> {
  try {
    for await (const id of fetchFavoriteIds()) if (id === trackId) return true;
    return false;
  } catch {
    return null;
  }
}

async function* fetchFavoriteIds(): AsyncGenerator<string> {
  const countryCode = await getCountryCode();
  const pages = paginate(500, (cursor) => call(() => client.GET('/userCollectionTracks/{id}/relationships/items', {
    params: { path: { id: 'me' }, query: { countryCode, ...cursor } },
  })));
  for await (const { id } of pages) yield id;
}

function cacheFavorites(ids: string[]): Promise<void> {
  return chrome.storage.local.set({ favoritedTrackIds: ids, favoritesLastFetched: Date.now() });
}

// ─── Requests ────────────────────────────────────────────────────────────────

/** Runs a request, waiting out rate limits, and throws TidalError unless it succeeds. */
async function call<T>(
  request: () => Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T | undefined> {
  if (!(await isSignedIn())) throw new TidalError(NOT_SIGNED_IN);

  for (let attempt = 1; ; attempt++) {
    const { data, error, response } = await request();
    if (response.ok) return data;
    if (response.status !== 429 || attempt === MAX_ATTEMPTS) {
      const body = (typeof error === 'string' ? error : JSON.stringify(error)) ?? '';
      throw new TidalError(`API error ${response.status} at ${response.url} ${body.slice(0, 500)}`, response.status);
    }
    const retryAfter = Number.parseInt(response.headers.get('Retry-After') ?? '', 10);
    await delay(retryAfter > 0 ? retryAfter * 1000 : attempt * 3000);
  }
}

/** Treats one error status as success, for changes that were already made. */
async function unless(status: number, request: Promise<unknown>): Promise<void> {
  try {
    await request;
  } catch (err) {
    if (!(err instanceof TidalError && err.status === status)) throw err;
  }
}

/** Yields items page by page, pausing between pages to stay under the rate limit. */
async function* paginate<T>(
  pauseMs: number,
  fetchPage: (cursor: { 'page[cursor]'?: string }) => Promise<{ data?: T[]; links?: { next?: string } } | undefined>,
): AsyncGenerator<T> {
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await fetchPage(cursor ? { 'page[cursor]': cursor } : {});
    yield* result?.data ?? [];
    const next = result?.links?.next;
    cursor = next ? new URL(next, 'https://openapi.tidal.com').searchParams.get('page[cursor]') : null;
    if (!cursor) return;
    await delay(pauseMs);
  }
}

async function isSignedIn(): Promise<boolean> {
  try {
    await initAuth();
    return Boolean((await credentialsProvider.getCredentials()).token);
  } catch {
    return false;
  }
}

async function getCountryCode(): Promise<string> {
  const { countryCode = 'CA' } = await chrome.storage.local.get('countryCode') as { countryCode?: string };
  return countryCode;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
