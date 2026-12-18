// tIDl — Shared Search View
// The search UI used by both the inline panel (content.ts) and the results window (results.ts).

import { MAX_QUERY_LENGTH } from './constants';
import { openExtensionSettings, toFriendlyError } from './errors';
import { createPlayer } from './player';
import {
  bindTidalLinkDelegation,
  createPlaylistPicker,
  createToastController,
  markFavoritedButtons,
  renderTrackList,
  syncPlaybackIcons,
  toCssImageUrl,
  toggleFavoriteTrack,
} from './track-list';
import { extractTracks } from './tracks';
import type { FavoritesResponse, SearchResponse } from './types';

const MIN_QUERY_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 500;
const HIDDEN = 'tidp-hidden';
const WAVEFORM = '<div class="tidp-waveform"><span></span><span></span><span></span><span></span><span></span></div>';

export interface SearchViewOptions {
  /** Emptied and filled with the view's markup. */
  root: HTMLElement;
  /** Trusted static markup shown at the start of the header. */
  logoHtml: string;
  /** Called with every query that is actually searched. */
  onSearch?: (query: string) => void;
}

export interface SearchView {
  /** Puts the query in the search box and searches for it. */
  open(query: string): Promise<void>;
  /** Whether a node belongs to the view, including its playlist picker, which lives outside the root. */
  contains(node: Node): boolean;
  isPickerOpen(): boolean;
  closePicker(): void;
  destroy(): void;
}

export function createSearchView({ root, logoHtml, onSearch }: SearchViewOptions): SearchView {
  root.innerHTML = `
    <div class="tidp-inner">
      <div class="tidp-header">
        ${logoHtml}
        <span class="tidp-query-arrow" aria-hidden="true">→</span>
        <input type="text" class="tidp-query" placeholder="Search Tidal tracks…" aria-label="Search Tidal tracks" spellcheck="false" autocomplete="off" />
      </div>
      <div class="tidp-body">
        <div class="tidp-loading">${WAVEFORM}</div>
        <ul class="tidp-results tidp-hidden"></ul>
        <div class="tidp-empty tidp-hidden"></div>
        <div class="tidp-error tidp-hidden">
          <p class="tidp-error-message"></p>
          <div class="tidp-error-actions">
            <button type="button" class="tidp-btn-settings tidp-hidden">Open Settings</button>
            <button type="button" class="tidp-btn-retry tidp-hidden">Retry</button>
          </div>
        </div>
      </div>
      <div class="tidp-body-overlay tidp-hidden">${WAVEFORM}</div>
      <div class="tidp-toast tidp-hidden" role="status" aria-live="polite"></div>
    </div>
  `;

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const queryInput = find<HTMLInputElement>('.tidp-query');
  const loadingEl = find('.tidp-loading');
  const resultsEl = find<HTMLUListElement>('.tidp-results');
  const emptyEl = find('.tidp-empty');
  const errorEl = find('.tidp-error');
  const errorMessageEl = find('.tidp-error-message');
  const settingsBtn = find<HTMLButtonElement>('.tidp-btn-settings');
  const retryBtn = find<HTMLButtonElement>('.tidp-btn-retry');
  const overlayEl = find('.tidp-body-overlay');

  const player = createPlayer();
  const toast = createToastController(find('.tidp-toast'));
  const picker = createPlaylistPicker(toast.show);

  // Bumped by every search, clear and destroy, so late responses can tell they are stale.
  let searchSeq = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  // ─── States ─────────────────────────────────────────────────────────────────

  function showState(active: HTMLElement): void {
    for (const el of [loadingEl, resultsEl, emptyEl, errorEl]) {
      el.classList.toggle(HIDDEN, el !== active);
    }
    overlayEl.classList.add(HIDDEN);
  }

  function setAura(artUrl: string | null): void {
    const cssUrl = toCssImageUrl(artUrl);
    root.classList.toggle('tidp-has-aura', cssUrl !== null);
    if (cssUrl) root.style.setProperty('--tidp-panel-art-bg', cssUrl);
    else root.style.removeProperty('--tidp-panel-art-bg');
  }

  function showEmpty(message: string): void {
    setAura(null);
    emptyEl.textContent = message;
    showState(emptyEl);
  }

  function showError(rawError: unknown, status?: number): void {
    const friendly = toFriendlyError(rawError, status);
    console.warn('[tidl] Search error:', friendly.diagnostic ?? rawError);
    setAura(null);
    errorMessageEl.textContent = friendly.message;
    errorMessageEl.title = friendly.diagnostic ?? '';
    settingsBtn.classList.toggle(HIDDEN, !friendly.canOpenSettings);
    retryBtn.classList.toggle(HIDDEN, !friendly.canRetry);
    showState(errorEl);
  }

  // ─── Search ─────────────────────────────────────────────────────────────────

  function clearDebounce(): void {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  function clearResults(): void {
    searchSeq++;
    picker.close();
    resultsEl.innerHTML = '';
    showEmpty('Type at least 2 characters to search.');
  }

  function submit(): void {
    clearDebounce();
    const query = queryInput.value.trim();
    if (query.length < MIN_QUERY_LENGTH) clearResults();
    else void search(query);
  }

  async function search(query: string): Promise<void> {
    const seq = ++searchSeq;
    picker.close();
    if (query.length < MIN_QUERY_LENGTH || query.length > MAX_QUERY_LENGTH) {
      showError('Invalid query');
      return;
    }

    // The first search shows the loading state; later ones cover whatever is on screen.
    overlayEl.classList.toggle(HIDDEN, !loadingEl.classList.contains(HIDDEN));
    onSearch?.(query);

    let response: SearchResponse;
    try {
      response = await chrome.runtime.sendMessage({ type: 'SEARCH', query }) as SearchResponse;
    } catch (err) {
      if (seq === searchSeq) showError(err);
      return;
    }
    if (seq !== searchSeq) return;

    if (response?.error) {
      showError(response.error, response.status);
      return;
    }

    const tracks = extractTracks(response);
    if (!tracks.length) {
      showEmpty('No tracks found.');
      return;
    }

    setAura(tracks[0]?.artUrl ?? null);
    renderTrackList(tracks, resultsEl, {
      onPlay: (trackId, li) => void player.play(trackId, li),
      onToggleFavorite: (trackId, btn) => void toggleFavoriteTrack(trackId, btn, toast.show),
      onTogglePlaylist: (trackId, btn) => void picker.open(trackId, btn),
    });
    showState(resultsEl);

    // Fetch favorites in background and update hearts when ready
    (chrome.runtime.sendMessage({ type: 'GET_FAVORITES' }) as Promise<FavoritesResponse>)
      .then((favorites) => {
        if (seq === searchSeq) markFavoritedButtons(resultsEl, new Set(favorites.trackIds ?? []));
      })
      .catch(() => {}); // silently ignore — hearts stay empty
  }

  // ─── Events ─────────────────────────────────────────────────────────────────

  queryInput.maxLength = MAX_QUERY_LENGTH;
  queryInput.addEventListener('input', () => {
    clearDebounce();
    if (queryInput.value.trim().length < MIN_QUERY_LENGTH) clearResults();
    else debounceTimer = setTimeout(submit, SEARCH_DEBOUNCE_MS);
  });
  queryInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    submit();
  });

  settingsBtn.addEventListener('click', () => void openExtensionSettings());
  retryBtn.addEventListener('click', submit);
  bindTidalLinkDelegation(resultsEl);

  // Track buttons stop propagation, so any click that gets here is outside the picker's button.
  root.addEventListener('click', picker.close);

  const onPlaybackState = ((e: CustomEvent<{ trackId: string | null; state: string }>) => {
    syncPlaybackIcons(resultsEl, e.detail.trackId, e.detail.state);
  }) as EventListener;
  document.addEventListener('tidl-playback-state', onPlaybackState);

  return {
    open(query) {
      queryInput.value = query;
      return search(query.trim());
    },
    contains: (node) => root.contains(node) || picker.element.contains(node),
    isPickerOpen: picker.isOpen,
    closePicker: picker.close,
    destroy() {
      searchSeq++;
      clearDebounce();
      document.removeEventListener('tidl-playback-state', onPlaybackState);
      root.removeEventListener('click', picker.close);
      player.destroy();
      toast.hide();
      picker.destroy();
    },
  };
}
