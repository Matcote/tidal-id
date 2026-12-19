export const SCOPES = 'collection.read collection.write playlists.read playlists.write user.read search.read playback';
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 256;

// Sent by the search page to the content script that framed it.
export const CLOSE_PANEL_MESSAGE = 'tidl-close-panel';

// Browser extensions are public clients. Never bundle a TIDAL client secret.
export const CLIENT_ID = process.env.TIDAL_CLIENT_ID || '';
