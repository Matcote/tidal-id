# tIDl

A Chrome extension for identifying tracks from DJ sets. Highlight text on any webpage to instantly search Tidal and manage your music library — add favorites, manage playlists — without leaving the page.

## Demo

<img src="docs/demo.gif" alt="tIDl demo" width="520">

## Features

- Highlight any text → floating button appears → click to search Tidal inline
- Right-click selected text → "Search in Tidal" context menu
- Add tracks to favorites or any of your playlists
- See which playlists already contain a track
- OAuth 2.0 login via your Tidal account

## Setup (for contributors)

You need your own Tidal OAuth client ID to build from source. The extension uses TIDAL's Authorization Code + PKCE flow as a public browser client, so a client secret must not be bundled. Store builds use the publisher’s configured client ID, so end users do not need their own.

1. Register an OAuth app at [developer.tidal.com](https://developer.tidal.com)
   - Set the redirect URI to `https://<your-extension-id>.chromiumapp.org/`
2. Copy `.env.example` to `.env` and fill in your client ID:
   ```
   cp .env.example .env
   ```
3. Install dependencies:
   ```
   npm install
   ```
4. Build the extension:
   ```
   npm run build
   ```
5. Load in Chrome:
   - Go to `chrome://extensions`
   - Enable **Developer mode**
   - Click **Load unpacked** → select the `dist/` directory

For day-to-day work, use `npm run dev` instead (below).

## Development

```bash
npm run dev        # build, open Chrome with the extension loaded, reload on every change
npm run typecheck  # type-check only
npm test           # run tests
npm run package    # build, scan release artifacts, and create releases/tidl-<version>.zip
```

`npm run dev` uses its own Chrome profile in `.tidl-chrome-profile/`, so it starts
without your normal extensions or sign-ins. Anything you set up there persists.

```bash
npm run dev -- https://example.com/some-test-page
CHROME_PATH="/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary" npm run dev
```

To use your normal Chrome profile, run `npm run build`, click the reload button on the
extension card, and refresh the target tab.

### Tidal auth during development

Tidal OAuth redirects are tied to the extension ID, which Chrome derives from the path of
`dist/`. If login fails with `Authorization page could not be loaded`, open the options
page console, copy the logged Redirect URI, and add it to your Tidal developer app. It
looks like:

```text
https://<extension-id>.chromiumapp.org/
```

If Chrome's built-in auth window still fails, tIDl falls back to opening Tidal
login in a normal Chrome popup and captures the final chromiumapp redirect from
that popup. The `tabs` permission exists for this fallback.

## Releasing

Use **GitHub Actions → Release → Run workflow** on `main`. Choose a version bump;
the workflow tests, packages, tags, creates the GitHub release, and submits the
same ZIP to Chrome Web Store for automatic publication after review.

Run with **dry_run=true** first. Dry runs and CI work before Google setup is
complete; live publishing requires an existing store item and the one-time
publisher connection. See [release setup, validation, and recovery](docs/releases.md).

## Release security checks

Do not publish an old zip from `releases/`. Run `npm run package` from a clean tree and use the newly generated zip. Packaging fails if release artifacts contain source maps, source-map references, the client-secret env marker, or the configured `TIDAL_CLIENT_SECRET` value from your local environment.

If a client secret has ever been built into `dist/` or a release zip, rotate or recreate that TIDAL app credential before submitting a public release.

## Search API contract

Search uses `GET /searchResults?filter[query]=...` and follows the returned opaque
resource ID to `/searchResults/{id}/relationships/tracks` when track identifiers
are not already present. Query text must never be substituted for a resource ID:
TIDAL rejects that with `400 INVALID_RESOURCE_ID`. Queries are limited to 256
characters. Server errors can fall back to `/searchSuggestions?filter[query]=...`
and its returned ID's `directHits` relationship; authorization and validation
errors are returned immediately. Track metadata and artwork are hydrated through
`/tracks` and `/albums`.

The API SDK types and regression tests follow the
[current TIDAL API reference](https://tidal-music.github.io/tidal-api-reference/).

## License

MIT
