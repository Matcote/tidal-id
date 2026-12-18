// tIDl — Results Page

import { MAX_QUERY_LENGTH } from '../shared/constants';
import { openExtensionSettings, toFriendlyError } from '../shared/errors';
import { extractTracks } from '../shared/tracks';
import {
  bindTidalLinkDelegation,
  createPlaylistPicker,
  createToastController,
  markFavoritedButtons,
  positionFloatingPicker,
  renderTrackList,
  RESULTS_TRACK_LIST_CLASSES,
  syncPlaybackIcons,
  toggleFavoriteTrack,
} from '../shared/track-list';
import { createPlayer } from '../shared/player';
import type { Player } from '../shared/player';
import type { Track, SearchResponse, FavoritesResponse } from '../shared/types';

const stateLoading = document.getElementById('state-loading') as HTMLElement;
const stateEmpty = document.getElementById('state-empty') as HTMLElement;
const emptyMessage = document.getElementById('empty-message') as HTMLElement | null;
const stateError = document.getElementById('state-error') as HTMLElement;
const errorMessage = document.getElementById('error-message') as HTMLElement;
const settingsBtn = document.getElementById('settings-btn') as HTMLButtonElement | null;
const retryBtn = document.getElementById('retry-btn') as HTMLButtonElement | null;
const resultsList = document.getElementById('results-list') as HTMLUListElement;
const queryInput = document.getElementById('query-input') as HTMLInputElement | null;
const playlistPicker = document.getElementById('playlist-picker') as HTMLElement;
const playlistList = document.getElementById('playlist-list') as HTMLElement;
const toastEl = document.getElementById('action-toast') as HTMLElement | null;

const player: Player = createPlayer('rp');
const toast = toastEl
  ? createToastController(toastEl, { hidden: 'hidden', error: 'toast-error', info: 'toast-info' })
  : null;

let searchSeq = 0;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastQuery = '';

const resultsPlaylistPicker = createPlaylistPicker({
  pickerEl: playlistPicker,
  listEl: playlistList,
  classes: RESULTS_TRACK_LIST_CLASSES,
  positionPicker: (btn, pickerEl) => {
    positionFloatingPicker(btn, pickerEl);
  },
  onFeedback: (message, kind) => {
    toast?.show(message, kind);
  },
});

bindTidalLinkDelegation(resultsList, RESULTS_TRACK_LIST_CLASSES.link);

document.addEventListener('tidl-playback-state', ((e: CustomEvent<{ trackId: string | null; state: string }>) => {
  syncPlaybackIcons(resultsList, RESULTS_TRACK_LIST_CLASSES.artOverlay, e.detail.trackId, e.detail.state);
}) as EventListener);

// ─── Search Controls ──────────────────────────────────────────────────────────

function clearSearchDebounce(): void {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
}

function showClearedState(): void {
  searchSeq++;
  lastQuery = '';
  resultsPlaylistPicker.close();
  resultsList.innerHTML = '';
  if (emptyMessage) emptyMessage.textContent = 'Type at least 2 characters to search.';
  showState(stateEmpty);
}

settingsBtn?.addEventListener('click', () => {
  void openExtensionSettings();
});

retryBtn?.addEventListener('click', () => {
  const targetQuery = queryInput?.value.trim() || lastQuery;
  if (targetQuery.length >= 2 && targetQuery.length <= MAX_QUERY_LENGTH) {
    void runSearch(targetQuery, { persist: true });
  }
});

if (queryInput) {
  queryInput.maxLength = MAX_QUERY_LENGTH;
  queryInput.addEventListener('input', () => {
    clearSearchDebounce();
    const newQuery = queryInput.value.trim();
    if (newQuery.length < 2) {
      showClearedState();
      return;
    }
    if (newQuery.length > MAX_QUERY_LENGTH) return;
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      void runSearch(newQuery, { persist: true });
    }, 500);
  });

  queryInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearSearchDebounce();
    const newQuery = queryInput.value.trim();
    if (newQuery.length < 2) {
      showClearedState();
      return;
    }
    if (newQuery.length > MAX_QUERY_LENGTH) return;
    void runSearch(newQuery, { persist: true });
  });
}

// ─── Init & Search ────────────────────────────────────────────────────────────

export async function runSearch(query: string, options: { persist?: boolean } = {}): Promise<void> {
  const trimmed = query.trim();
  if (trimmed.length < 2 || trimmed.length > MAX_QUERY_LENGTH) {
    showError('Invalid query');
    return;
  }

  const seq = ++searchSeq;
  lastQuery = trimmed;
  resultsPlaylistPicker.close();
  showState(stateLoading);

  if (options.persist) {
    void chrome.storage.session.set({ tidlQuery: trimmed }).catch(() => {});
  }

  let searchResult: SearchResponse;
  try {
    searchResult = await chrome.runtime.sendMessage({ type: 'SEARCH', query: trimmed }) as SearchResponse;
  } catch (err) {
    if (seq !== searchSeq) return;
    showError(err);
    return;
  }

  if (seq !== searchSeq) return;

  if (searchResult?.error) {
    showError(searchResult.error, searchResult.status);
    return;
  }

  const tracks = extractTracks(searchResult);
  if (!tracks.length) {
    if (emptyMessage) emptyMessage.textContent = 'No tracks found.';
    showState(stateEmpty);
    return;
  }

  renderTracks(tracks);

  // Fetch favorites in background and update hearts when ready
  (chrome.runtime.sendMessage({ type: 'GET_FAVORITES' }) as Promise<FavoritesResponse>)
    .then(favResult => {
      if (seq !== searchSeq) return;
      const favIds = new Set(favResult.trackIds ?? []);
      markFavoritedButtons(resultsList, RESULTS_TRACK_LIST_CLASSES, favIds);
    })
    .catch(() => {}); // silently ignore — buttons stay as ♡ Fav
}

async function init(): Promise<void> {
  const stored = await chrome.storage.session.get('tidlQuery') as { tidlQuery?: string };
  const { tidlQuery } = stored;
  if (!tidlQuery) {
    showError('Invalid query', undefined, { allowRetry: false });
    return;
  }

  if (queryInput) queryInput.value = tidlQuery;
  await runSearch(tidlQuery);
}

// ─── Render ───────────────────────────────────────────────────────────────────

export function renderTracks(tracks: Track[]): void {
  renderTrackList(tracks, resultsList, {
    classes: RESULTS_TRACK_LIST_CLASSES,
    onPlay: (trackId, li) => {
      player.play(trackId, li);
    },
    onToggleFavorite: toggleFavorite,
    onTogglePlaylist: togglePlaylistPicker,
  });

  showState(resultsList);
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export function toggleFavorite(trackId: string, btn: HTMLButtonElement): Promise<void> {
  return toggleFavoriteTrack(trackId, btn, RESULTS_TRACK_LIST_CLASSES.favNoAnim, {
    errorClass: RESULTS_TRACK_LIST_CLASSES.favError,
    onFeedback: (message, kind) => {
      toast?.show(message, kind);
    },
  });
}

export function togglePlaylistPicker(e: MouseEvent, trackId: string, btn: HTMLButtonElement): void {
  e.stopPropagation();
  void resultsPlaylistPicker.open(trackId, btn);
}

// Close picker when clicking outside
document.addEventListener('click', () => {
  resultsPlaylistPicker.close();
});

// Close picker first, or close popup window on Escape
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (resultsPlaylistPicker.isOpen()) {
    resultsPlaylistPicker.close();
    return;
  }
  window.close();
});

// ─── State Helpers ────────────────────────────────────────────────────────────

function showState(el: HTMLElement): void {
  for (const s of [stateLoading, stateEmpty, stateError, resultsList]) {
    s.classList.add('hidden');
  }
  el.classList.remove('hidden');
}

function showError(rawError: unknown, status?: number, opts: { allowRetry?: boolean } = {}): void {
  const friendly = toFriendlyError(rawError, status);
  console.warn('[tidl] Search error:', friendly.diagnostic ?? rawError);
  errorMessage.textContent = friendly.message;
  errorMessage.title = friendly.diagnostic ?? '';
  settingsBtn?.classList.toggle('hidden', !friendly.canOpenSettings);
  retryBtn?.classList.toggle('hidden', opts.allowRetry === false ? true : !friendly.canRetry);
  showState(stateError);
}

void init();
