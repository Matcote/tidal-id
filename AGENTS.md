# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**tIDl** is a Chrome browser extension (Manifest V3) that lets users highlight text on any webpage to search Tidal and manage their music library (favorites, playlists) inline.

## Development

TypeScript sources live in `src/`. Build to `dist/` before loading in Chrome:

```
npm run dev        # watch, launch Chrome with dist/, hot-swap CSS, auto-reload JS changes
npm run dev:chrome # same dev loop using the normal Chrome profile/extensions
npm run build      # compile once for production/load-unpacked
npm run typecheck  # type-check sources and tests (no output)
```

Load the extension from `dist/` (not the project root):

1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked" → select the `dist/` directory

For daily development, prefer `npm run dev`; it reloads the extension and target pages automatically. For a manual production-style check, run `npm run build` then click the reload button on the extension card in `chrome://extensions`. Content script changes also require refreshing the target tab in that manual flow.

## Architecture

The extension has three main execution contexts that communicate via Chrome runtime messages, plus a search UI shared by two of them:

### 1. Content Script (`src/content.ts` → `dist/content.js` + `content.css`)
Injected into every webpage. Responsibilities:
- Detects intentional text selections (distinguishes drag/double-click/triple-click from accidental stale selections)
- Shows a floating popup button near selected text
- Morphs the popup into a 400×337px inline search panel via CSS animation
- Fills the panel with the shared search view and owns its placement and dismissal

### 2. Background Service Worker (`src/background.ts` → `dist/background.js`)
Handles all privileged operations:
- **OAuth 2.0 + PKCE**: Full authentication flow using `chrome.identity`
- **Token lifecycle**: `@tidal-music/auth` stores and refreshes tokens; `getValidToken()` is a thin wrapper around it
- **Tidal API**: All calls go through the typed `@tidal-music/api` client wrapper, which injects the Bearer token
- **Context menu**: Creates "Search in Tidal" right-click menu for selected text
- **Message routing**: Listens for messages from content script and results popup, dispatches to handler functions

### 3. Options Page + Results Popup (`src/options/options.ts`, `src/results/results.ts`)
- `options/`: OAuth login UI, username display, toggle for selection popup behavior — stores settings in `chrome.storage.local`
- `results/`: Standalone 500×620px search window launched by context menu (vs. the inline panel launched by text selection). A thin host for the shared search view

### 4. Shared Search View (`src/shared/search-view.ts`)
The whole search UI, used by both the inline panel and the results window. Change search behavior or markup here, once:
- `search-view.ts`: markup, states (loading/results/empty/error), debounce, stale-response checks, favorites loading
- `track-list.ts`: track rows, favorite toggle, playlist picker, toast; `player.ts`: preview playback and scrub bar
- Styles live in `content.css` under `tidp-` class names. `results/results.css` loads after it and only holds full-window layout overrides
- Other utilities in `src/shared/`: `types.ts` (interfaces), `constants.ts` (API URLs and public client ID), `tracks.ts` (extractTracks, formatDuration), `errors.ts` (friendly error messages), `utils.ts` (openTidalLink)

### Message Protocol
Content script → background: `{ type: "SEARCH" | "GET_PLAYLISTS" | "ADD_FAVORITE" | "REMOVE_FAVORITE" | "ADD_TO_PLAYLIST" | "GET_FAVORITES" | "OPEN_OPTIONS", ... }` (typed as `ExtensionMessage` discriminated union in `src/shared/types.ts`)
Background stores transient search queries in `chrome.storage.session` key `tidlQuery` for the results popup to pick up.

### Chrome Storage Keys
| Key | Purpose |
|-----|---------|
| `tidl-auth`, `clientUniqueKey` | OAuth credentials (managed by `@tidal-music/auth`) and per-install device key |
| `tidalUsername`, `countryCode` | User identity |
| `favoritedTrackIds`, `favoritesLastFetched` | Favorites cache (5 minutes) |
| `playlistsCache` | Last good playlists, used only when a refresh fails |
| `selectionPopup` | Whether popup appears on text selection |

### Tidal API
Uses `https://openapi.tidal.com/v2/` (JSON:API format). Full reference: https://tidal-music.github.io/tidal-api-reference/

- `searchResults?filter[query]=...` — initial search lookup. The returned resource ID is opaque; never use the query text as an ID. Queries must be 1–256 characters.
- `searchResults/{id}/relationships/tracks` — fetch tracks using the returned search resource ID when the lookup has no inline track identifiers. Do not use `include` here; hydrate via `/tracks` and `/albums`.
- `searchSuggestions?filter[query]=...` — fallback for search server errors; use its returned resource ID with `searchSuggestions/{id}/relationships/directHits`, retaining only track identifiers.
- `tracks?filter[id]=...&include=artists,albums` — search result track metadata hydration
- `albums?filter[id]=...&include=coverArt` — album artwork hydration for hydrated search tracks
- `playlists?filter[owners.id]=me` — list playlists owned by the authenticated user (returns full resources with `attributes.name`)
- `userCollectionTracks/me/relationships/items` — list, add and remove favorites. Adds can return an error even when the track was saved, so the UI re-reads favorites before reporting a failure
- `playlists/{playlistId}/relationships/items` — add to playlist

OAuth tokens come from `https://auth.tidal.com/v1/oauth2/token`.

## Releases

See `docs/releases.md` for the one-button GitHub Actions workflow, Google account
setup, dry runs, and recovery. `npm run release -- prepare --dry-run` validates
without publishing. Live operations require a main-branch manual workflow run.
Never rebuild a tagged release during recovery: resume using its original ZIP,
checksum, and tag-bound metadata.
