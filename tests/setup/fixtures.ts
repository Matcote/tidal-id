import type { SearchResponse } from '../../src/shared/types';

export function makeSearchResponse(trackId: string, title: string): SearchResponse {
  return {
    data: {
      id: `search-${trackId}`,
      type: 'searchResults',
      relationships: {
        tracks: { data: [{ id: trackId, type: 'tracks' }] },
      },
    },
    included: [
      {
        id: trackId,
        type: 'tracks',
        attributes: { title, duration: 'PT3M0S' },
        relationships: { artists: { data: [] }, albums: { data: [] } },
      },
    ],
  };
}

export async function flushPromises(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}
