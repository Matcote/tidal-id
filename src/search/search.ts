// tIDl — Search Page
// Framed by the content script as an inline panel, or opened in a window by the context menu.

import { CLOSE_PANEL_MESSAGE, MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from '../shared/constants';
import { toFriendlyError } from './errors';
import type { Player } from './player';
import { createPlaylistPicker } from './playlist-picker';
import { getFavorites, search } from './tidal';
import { createTrackRow, cssUrl, showFavorites, showPlaying, toggleFavorite } from './track-list';
import type { Track } from './tracks';

const DEBOUNCE_MS = 500;
const TOAST_MS = 3000;

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const queryInput = find<HTMLInputElement>('query');
const loadingEl = find('loading');
const resultsEl = find<HTMLUListElement>('results');
const messageEl = find('message');
const settingsBtn = find<HTMLButtonElement>('settings');
const retryBtn = find<HTMLButtonElement>('retry');
const overlayEl = find('overlay');
const toastEl = find('toast');

const picker = createPlaylistPicker(find('picker'), {
  onEmpty: () => showToast('No playlists found yet.'),
  onError: showActionError,
});

// Loaded on first use: the SDK is large, and can't run at all on some sandboxed sites.
let player: Promise<Player> | undefined;
async function play(trackId: string, row: HTMLLIElement): Promise<void> {
  player ??= import('./player').then(({ createPlayer }) => createPlayer((id) => showPlaying(resultsEl, id)));
  try {
    await (await player).play(trackId, row);
  } catch (err) {
    player = undefined;
    showActionError(err);
  }
}

// ─── States ──────────────────────────────────────────────────────────────────

function show(active: HTMLElement): void {
  for (const el of [loadingEl, resultsEl, messageEl]) el.hidden = el !== active;
  overlayEl.hidden = true;
}

function showMessage(text: string, action?: 'settings' | 'retry'): void {
  find('message-text').textContent = text;
  settingsBtn.hidden = action !== 'settings';
  retryBtn.hidden = action !== 'retry';
  document.body.style.setProperty('--art', 'none');
  show(messageEl);
}

function showTracks(tracks: Track[]): void {
  document.body.style.setProperty('--art', cssUrl(tracks[0]!.artUrl));
  resultsEl.replaceChildren(...tracks.map((track, i) => createTrackRow(track, i, {
    onPlay: (id, row) => void play(id, row),
    onFavorite: (id, btn) => void toggleFavorite(id, btn, showActionError),
    onPlaylist: (id, btn) => void picker.toggle(id, btn),
  })));
  show(resultsEl);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string, isError = false): void {
  clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastEl.classList.toggle('toast-error', isError);
  toastEl.hidden = false;
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, TOAST_MS);
}

function showActionError(err: unknown): void {
  console.warn('[tidl]', err);
  showToast(toFriendlyError(err).message, true);
}

// ─── Search ──────────────────────────────────────────────────────────────────

let searches = 0; // Bumped by every search, so late responses can tell they are stale
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

async function submit(): Promise<void> {
  clearTimeout(debounceTimer);
  picker.close();
  const current = ++searches;
  const isStale = () => current !== searches;

  const query = queryInput.value.trim();
  if (query.length < MIN_QUERY_LENGTH || query.length > MAX_QUERY_LENGTH) {
    showMessage(`Enter ${MIN_QUERY_LENGTH}–${MAX_QUERY_LENGTH} characters to search.`);
    return;
  }

  // The first search shows the loading state; later ones cover whatever is on screen.
  overlayEl.hidden = !loadingEl.hidden;
  try {
    const tracks = await search(query);
    if (isStale()) return;
    if (!tracks.length) {
      showMessage('No tracks found.');
      return;
    }
    showTracks(tracks);
  } catch (err) {
    if (isStale()) return;
    console.warn('[tidl] Search failed:', err);
    const { message, action } = toFriendlyError(err);
    showMessage(message, action);
    return;
  }

  // Hearts fill in when favorites arrive, and stay empty if they don't.
  const favorites = await getFavorites().catch(() => []);
  if (!isStale()) showFavorites(resultsEl, favorites);
}

// ─── Events ──────────────────────────────────────────────────────────────────

function close(): void {
  if (window.parent === window) window.close();
  else window.parent.postMessage(CLOSE_PANEL_MESSAGE, '*');
}

queryInput.maxLength = MAX_QUERY_LENGTH;
queryInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  if (queryInput.value.trim().length < MIN_QUERY_LENGTH) void submit();
  else debounceTimer = setTimeout(submit, DEBOUNCE_MS);
});
queryInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void submit();
});
retryBtn.addEventListener('click', () => void submit());
settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
find('close').addEventListener('click', close);
find('body').addEventListener('scroll', picker.close);
document.addEventListener('keydown', (e) => {
  // The browser closes an open picker on Escape by itself.
  if (e.key === 'Escape' && !picker.isOpen()) close();
});

queryInput.value = new URLSearchParams(location.search).get('q') ?? '';
void submit();
