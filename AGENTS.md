# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**tIDl** is a Chrome browser extension (Manifest V3) that lets users highlight text on any webpage to search Tidal and manage their music library (favorites, playlists) inline.

## Development

TypeScript sources live in `src/`. Build to `dist/` before loading in Chrome:

```
npm run dev        # build, open Chrome with the extension loaded, reload on every change
npm run build      # compile once for production/load-unpacked
npm run typecheck  # type-check sources and tests (no output)
npm test           # run tests
```

Load the extension from `dist/` (not the project root):

1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked" → select the `dist/` directory

For daily development, prefer `npm run dev`: it loads `dist/` into a dedicated Chrome profile (`.tidl-chrome-profile/`) and reloads the extension and open pages by itself. To use your normal profile, run `npm run build`, click the reload button on the extension card, and refresh the target tab.

## Architecture

There is one search page. The content script shows it in an iframe next to the selection, and the context menu opens it in its own window. Change search behavior, markup or styles there, once.

### Search Page (`search/` + `src/search/`)
An extension page that calls Tidal directly, so there is no message protocol. The query arrives as `?q=`.
- `search.ts`: states (loading/results/message), debounce, stale-response checks, toast, closing
- `track-list.ts`: track rows and favorites; `playlist-picker.ts`: the "Add to playlist" popover, placed by CSS anchor positioning
- `player.ts`: preview playback and scrub bar. Imported on first play, because the SDK is over 1 MB
- `tidal.ts`: every Tidal API call. Returns plain objects and throws `TidalError`; `errors.ts` turns any error into a message and an action
- `tracks.ts`: JSON:API resources → `Track`; `links.ts`: links that open the Tidal app, or tidal.com

### Content Script (`src/content.ts` + `content.css`)
Injected into every webpage, so keep it tiny: no SDKs and no search code.
- Shows a button next to intentional selections (drag or multi-click), then replaces it with a panel holding the iframe
- The frame loads through `use_dynamic_url` inside a closed shadow root, so sites can't embed the search page and trick users into clicking it. Keep both
- `credentialless` lets the frame load on cross-origin isolated sites. Sandboxed pages can't run it, so no button is offered there
- The frame asks to be closed with `postMessage(CLOSE_PANEL_MESSAGE)`, accepted only from that frame

### Background (`src/background.ts`)
Opens the search window from the context menu, and Settings from the toolbar icon.

### Options Page (`src/options/options.ts`)
OAuth 2.0 + PKCE login through `chrome.identity`, with a popup window fallback, and the selection button setting. `src/shared/auth.ts` wraps `@tidal-music/auth`, which stores and refreshes tokens for this page and the search page.

### Chrome Storage Keys
| Key | Purpose |
|-----|---------|
| `tidl-auth`, `clientUniqueKey` | OAuth credentials (managed by `@tidal-music/auth`) and per-install device key |
| `tidalUsername`, `countryCode` | User identity |
| `favoritedTrackIds`, `favoritesLastFetched` | Favorites cache (5 minutes) |
| `selectionPopup` | Whether the button appears on text selection |

### Tidal API
Uses `https://openapi.tidal.com/v2/` (JSON:API format). Full reference: https://tidal-music.github.io/tidal-api-reference/

- `searchResults?filter[query]=...` — initial search lookup. The returned resource ID is opaque; never use the query text as an ID. Queries must be 1–256 characters.
- `searchResults/{id}/relationships/tracks` — fetch tracks using the returned search resource ID when the lookup has no inline track identifiers. Do not use `include` here; hydrate via `/tracks` and `/albums`.
- `searchSuggestions?filter[query]=...` — fallback for search server errors; use its returned resource ID with `searchSuggestions/{id}/relationships/directHits`, retaining only track identifiers.
- `tracks?filter[id]=...&include=artists,albums` — search result track metadata hydration
- `albums?filter[id]=...&include=coverArt` — album artwork hydration for hydrated search tracks
- `playlists?filter[owners.id]=me` — list playlists owned by the authenticated user (returns full resources with `attributes.name`)
- `userCollectionTracks/me/relationships/items` — list, add and remove favorites. Adds can return an error even when the track was saved, so `setFavorite` re-reads favorites before reporting a failure
- `playlists/{playlistId}/relationships/items` — add to playlist

OAuth tokens come from `https://auth.tidal.com/v1/oauth2/token`.

## Releases

See `docs/releases.md` for the one-button GitHub Actions workflow, Google account
setup, dry runs, and recovery. `npm run release -- prepare --dry-run` validates
without publishing. Live operations require a main-branch manual workflow run.
Never rebuild a tagged release during recovery: resume using its original ZIP,
checksum, and tag-bound metadata.
