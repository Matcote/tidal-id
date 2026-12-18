// tIDl — Results Page

import { extractTracks } from '../shared/tracks';
import {
  bindTidalLinkDelegation,
  createPlaylistPicker,
  markFavoritedButtons,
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
const stateError = document.getElementById('state-error') as HTMLElement;
const errorMessage = document.getElementById('error-message') as HTMLElement;
const resultsList = document.getElementById('results-list') as HTMLUListElement;
const queryLabel = document.getElementById('query-label') as HTMLElement;
const playlistPicker = document.getElementById('playlist-picker') as HTMLElement;
const playlistList = document.getElementById('playlist-list') as HTMLElement;

const player: Player = createPlayer('rp');

const resultsPlaylistPicker = createPlaylistPicker({
  pickerEl: playlistPicker,
  listEl: playlistList,
  classes: RESULTS_TRACK_LIST_CLASSES,
  positionPicker: (btn, pickerEl) => {
    const rect = btn.getBoundingClientRect();
    pickerEl.style.top = `${rect.bottom + 4}px`;
    pickerEl.style.right = `${document.body.clientWidth - rect.right}px`;
  },
});

bindTidalLinkDelegation(resultsList, RESULTS_TRACK_LIST_CLASSES.link);

document.addEventListener('tidl-playback-state', ((e: CustomEvent<{ trackId: string | null; state: string }>) => {
  syncPlaybackIcons(resultsList, RESULTS_TRACK_LIST_CLASSES.artOverlay, e.detail.trackId, e.detail.state);
}) as EventListener);

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init(): Promise<void> {
  const stored = await chrome.storage.session.get('tidlQuery') as { tidlQuery?: string };
  const { tidlQuery } = stored;
  if (!tidlQuery) {
    showError('No search query found.');
    return;
  }

  queryLabel.textContent = tidlQuery;

  const searchResult = await chrome.runtime.sendMessage({ type: 'SEARCH', query: tidlQuery }) as SearchResponse;

  if (searchResult.error) {
    showError(searchResult.error);
    return;
  }

  const tracks = extractTracks(searchResult);
  if (!tracks.length) {
    showState(stateEmpty);
    return;
  }

  renderTracks(tracks);

  // Fetch favorites in background and update hearts when ready
  (chrome.runtime.sendMessage({ type: 'GET_FAVORITES' }) as Promise<FavoritesResponse>)
    .then(favResult => {
      const favIds = new Set(favResult.trackIds ?? []);
      markFavoritedButtons(resultsList, RESULTS_TRACK_LIST_CLASSES, favIds);
    })
    .catch(() => {}); // silently ignore — buttons stay as ♡ Fav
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
  return toggleFavoriteTrack(trackId, btn, RESULTS_TRACK_LIST_CLASSES.favNoAnim);
}

export function togglePlaylistPicker(e: MouseEvent, trackId: string, btn: HTMLButtonElement): void {
  e.stopPropagation();
  void resultsPlaylistPicker.open(trackId, btn);
}

// Close picker when clicking outside
document.addEventListener('click', () => {
  resultsPlaylistPicker.close();
});

// ─── State Helpers ────────────────────────────────────────────────────────────

function showState(el: HTMLElement): void {
  for (const s of [stateLoading, stateEmpty, stateError, resultsList]) {
    s.classList.add('hidden');
  }
  el.classList.remove('hidden');
}

function showError(msg: string): void {
  errorMessage.textContent = msg;
  showState(stateError);
}

init();
