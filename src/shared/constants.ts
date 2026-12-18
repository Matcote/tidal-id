export const TIDAL_API_BASE = 'https://openapi.tidal.com/v2';
export const SCOPES = 'collection.read collection.write playlists.read playlists.write user.read search.read playback';
export const MAX_QUERY_LENGTH = 256;

// Browser extensions are public clients. Never bundle a TIDAL client secret.
export const CLIENT_ID = process.env.TIDAL_CLIENT_ID || '';
