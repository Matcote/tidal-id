// Discriminated union for chrome.runtime.sendMessage
export type ExtensionMessage =
  | { type: 'SEARCH'; query: string }
  | { type: 'GET_PLAYLISTS' }
  | { type: 'ADD_FAVORITE'; trackId: string }
  | { type: 'REMOVE_FAVORITE'; trackId: string }
  | { type: 'ADD_TO_PLAYLIST'; trackId: string; playlistId: string }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'GET_FAVORITES'; forceRefresh?: boolean }
  | { type: 'DEV_RELOAD_EXTENSION' };

// Normalized domain objects
export interface Track {
  id: string;
  title: string;
  artists: Artist[];
  duration: string; // pre-formatted "3:45"
  artUrl: string | null;
}
export interface Artist { id: string; name: string }
export interface Playlist { id: string; name: string }

// Tidal JSON:API
export interface TidalJsonApiResource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: Array<{ id: string; type: string }>; links?: unknown } | undefined>;
}
export interface SearchResponse { error?: string; status?: number; data?: TidalJsonApiResource | TidalJsonApiResource[]; included?: TidalJsonApiResource[] }
export interface PlaylistsResponse extends Omit<MutationResponse, 'ok'> { data?: TidalJsonApiResource[] }
export interface MutationResponse {
  ok?: true;
  error?: string;
  status?: number;
  url?: string;
  details?: Record<string, unknown>;
}
export interface FavoritesResponse { error?: string; status?: number; trackIds?: string[] }
