import { http, HttpResponse } from 'msw';

export const TIDAL_API_BASE = 'https://openapi.tidal.com/v2';
const TIDAL_TOKEN_URL = 'https://auth.tidal.com/v1/oauth2/token';

export const handlers = [
  http.post(TIDAL_TOKEN_URL, () =>
    HttpResponse.json({
      access_token: 'refreshed-token',
      expires_in: 3600,
      token_type: 'Bearer',
    }),
  ),
  http.get(`${TIDAL_API_BASE}/searchResults`, () =>
    HttpResponse.json({ data: [{ id: 'opaque-search-id', type: 'searchResults' }] }),
  ),
  http.get(`${TIDAL_API_BASE}/searchResults/:query/relationships/tracks`, () =>
    HttpResponse.json({ data: [], included: [] }),
  ),
  http.get(`${TIDAL_API_BASE}/searchSuggestions`, () =>
    HttpResponse.json({ data: [{ id: 'opaque-suggestion-id', type: 'searchSuggestions' }] }),
  ),
  http.get(`${TIDAL_API_BASE}/searchSuggestions/:query/relationships/directHits`, () =>
    HttpResponse.json({ data: [], included: [] }),
  ),
  http.get(`${TIDAL_API_BASE}/tracks`, () =>
    HttpResponse.json({ data: [], included: [] }),
  ),
  http.get(`${TIDAL_API_BASE}/albums`, () =>
    HttpResponse.json({ data: [], included: [] }),
  ),
  http.get(`${TIDAL_API_BASE}/playlists`, () =>
    HttpResponse.json({ data: [] }),
  ),
  http.post(`${TIDAL_API_BASE}/userCollectionTracks/:collectionId/relationships/items`, () =>
    new HttpResponse(null, { status: 204 }),
  ),
  http.delete(`${TIDAL_API_BASE}/userCollectionTracks/:collectionId/relationships/items`, () =>
    new HttpResponse(null, { status: 204 }),
  ),
  http.get(`${TIDAL_API_BASE}/userCollectionTracks/:collectionId/relationships/items`, () =>
    HttpResponse.json({ data: [], links: {} }),
  ),
  http.post(`${TIDAL_API_BASE}/playlists/:playlistId/relationships/items`, () =>
    new HttpResponse(null, { status: 204 }),
  ),
  http.get(`${TIDAL_API_BASE}/playlists/:playlistId/relationships/items`, () =>
    HttpResponse.json({ data: [] }),
  ),
];
