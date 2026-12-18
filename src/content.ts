// tIDl — Content Script
// Shows a floating "Search Tidal" button when text is selected,
// then morphs it into an inline search panel.

import { MAX_QUERY_LENGTH } from './shared/constants';
import { openExtensionSettings, toFriendlyError } from './shared/errors';
import { extractTracks } from './shared/tracks';
import {
  bindTidalLinkDelegation,
  createPlaylistPicker,
  createToastController,
  INLINE_TRACK_LIST_CLASSES,
  markFavoritedButtons,
  positionFloatingPicker,
  renderTrackList,
  syncPlaybackIcons,
  toCssImageUrl,
  toggleFavoriteTrack,
} from './shared/track-list';
import type { ToastController } from './shared/track-list';
import { createPlayer } from './shared/player';
import type { Player } from './shared/player';
import type { Track, SearchResponse, FavoritesResponse } from './shared/types';

let tidalPopupBtn: HTMLButtonElement | null = null;
let tidalPanel: HTMLDivElement | null = null;
let player: Player | null = null;
let toast: ToastController | null = null;
let playbackStateListener: EventListener | null = null;
let popupTimer: ReturnType<typeof setTimeout> | null = null;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let searchSeq = 0;
let lastQuery = '';

// Playlist picker lives on document.documentElement so position:fixed isn't clipped by
// the panel's CSS transform. It is lazily mounted on first open.
const plPicker = document.createElement('div');
plPicker.className = 'tidp-pl-picker tidp-hidden';
plPicker.innerHTML = '<div class="tidp-pl-header">Add to playlist</div><ul class="tidp-pl-list"></ul>';
const plPickerList = plPicker.querySelector('.tidp-pl-list') as HTMLElement;

const inlinePlaylistPicker = createPlaylistPicker({
  pickerEl: plPicker,
  listEl: plPickerList,
  classes: INLINE_TRACK_LIST_CLASSES,
  isActive: () => tidalPanel !== null,
  positionPicker: (btn, pickerEl) => {
    document.documentElement.appendChild(pickerEl); // ensure it's last in DOM so it stacks above the panel
    positionFloatingPicker(btn, pickerEl);
  },
  onFeedback: (message, kind) => {
    toast?.show(message, kind);
  },
});

const PANEL_WIDTH = 400;
const PANEL_HEIGHT = 337;

const DEV_SERVER_URL = process.env.TIDL_DEV_SERVER_URL;

type DevServerEvent = {
  type?: 'content-css' | 'extension-reload';
  version?: number;
  paths?: string[];
  useContentFallback?: boolean;
};

if (DEV_SERVER_URL) {
  installDevReload(DEV_SERVER_URL);
}

function installDevReload(serverUrl: string): void {
  void reloadDevContentCss(Date.now());

  if (typeof EventSource === 'undefined') {
    return;
  }

  let retryTimer: number | undefined;

  const connect = () => {
    const events = new EventSource(`${serverUrl}/events`);

    events.onmessage = (event) => {
      let msg: DevServerEvent;
      try {
        msg = JSON.parse(event.data) as DevServerEvent;
      } catch {
        return;
      }

      if (msg.type === 'content-css') {
        void reloadDevContentCss(msg.version ?? Date.now());
        return;
      }

      if (msg.type === 'extension-reload') {
        reloadPageForDevBuild(Boolean(msg.useContentFallback));
      }
    };

    events.onerror = () => {
      events.close();
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(connect, 1000);
    };
  };

  connect();
}

async function reloadDevContentCss(version: number): Promise<void> {
  try {
    const response = await fetch(chrome.runtime.getURL(`content.css?tidl-dev=${version}`), { cache: 'no-store' });
    if (!response.ok) return;

    const style = getOrCreateDevStyle();
    style.textContent = rewriteDevCssUrls(await response.text());
  } catch {
    // The dev server and extension can briefly disagree during reloads.
  }
}

function getOrCreateDevStyle(): HTMLStyleElement {
  const existing = document.getElementById('tidl-dev-content-css');
  if (existing instanceof HTMLStyleElement) return existing;

  const style = document.createElement('style');
  style.id = 'tidl-dev-content-css';
  (document.head ?? document.documentElement).appendChild(style);
  return style;
}

export function rewriteDevCssUrls(css: string): string {
  // Chrome only expands this placeholder in manifest-injected CSS, not in our dev <style>.
  return css.replaceAll('__MSG_@@extension_id__', chrome.runtime.id).replace(
    /url\((['"]?)(?!data:|https?:|chrome-extension:|\/|#)([^'")]+)\1\)/g,
    (_match, _quote: string, url: string) => `url("${chrome.runtime.getURL(url)}")`,
  );
}

function reloadPageForDevBuild(useContentFallback: boolean): void {
  if (useContentFallback) {
    window.setTimeout(() => window.location.reload(), 700);
    void chrome.runtime.sendMessage({ type: 'DEV_RELOAD_EXTENSION' }).catch(() => {
      window.location.reload();
    });
    return;
  }

  window.setTimeout(() => window.location.reload(), 700);
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

function clearPopupTimer(): void {
  if (popupTimer !== null) {
    clearTimeout(popupTimer);
    popupTimer = null;
  }
}

function removePopup(): void {
  clearPopupTimer();
  if (tidalPopupBtn) {
    tidalPopupBtn.remove();
    tidalPopupBtn = null;
  }
}

function clearSearchDebounce(): void {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
}

function removePanel(): void {
  searchSeq++;
  clearSearchDebounce();
  if (playbackStateListener) {
    document.removeEventListener('tidl-playback-state', playbackStateListener);
    playbackStateListener = null;
  }
  if (player) {
    player.destroy();
    player = null;
  }
  if (toast) {
    toast.hide();
    toast = null;
  }
  if (tidalPanel) {
    tidalPanel.remove();
    tidalPanel = null;
  }
  lastQuery = '';
  inlinePlaylistPicker.reset();
}

// ─── Text Selection Popup ─────────────────────────────────────────────────────

export function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    return true;
  }
  if (!(el instanceof HTMLElement)) return false;
  if (typeof el.isContentEditable === 'boolean') return el.isContentEditable;
  return el.contentEditable === 'true';
}

// Track whether the user is intentionally selecting text (drag, double-click,
// or triple-click) vs. a plain single click that might leave a stale selection.
let selectionIntent = false;
let mousedownPos: { x: number; y: number } | null = null;

document.addEventListener('mousedown', (e) => {
  clearPopupTimer();
  selectionIntent = false;
  mousedownPos = { x: e.clientX, y: e.clientY };

  // double-click / triple-click → intentional selection
  if (e.detail >= 2) selectionIntent = true;

  // Dismiss popup/panel when clicking outside them
  if (tidalPopupBtn && e.target instanceof Node && !tidalPopupBtn.contains(e.target)) removePopup();
  if (tidalPanel && e.target instanceof Node && !tidalPanel.contains(e.target) && !plPicker.contains(e.target)) removePanel();
});

document.addEventListener('mouseup', (e) => {
  if (tidalPopupBtn && e.target instanceof Node && tidalPopupBtn.contains(e.target)) return;
  if (tidalPanel && e.target instanceof Node && tidalPanel.contains(e.target)) return;

  // Detect click-and-drag (moved more than 5 px)
  if (mousedownPos) {
    const dx = e.clientX - mousedownPos.x;
    const dy = e.clientY - mousedownPos.y;
    if (dx * dx + dy * dy > 25) selectionIntent = true;
  }

  if (!selectionIntent) return;
  if (isEditableTarget(document.activeElement)) return;

  // If this is a double-click, delay slightly so a triple-click can complete
  // first — otherwise the popup flickers on before being replaced by the
  // triple-click's full-line selection.
  const delay = e.detail === 2 ? 200 : 0;

  clearPopupTimer();
  popupTimer = setTimeout(async () => {
    popupTimer = null;

    let selectionPopup = true;
    try {
      ({ selectionPopup = true } = await chrome.storage.local.get('selectionPopup') as { selectionPopup?: boolean });
    } catch { return; } // extension context invalidated
    if (!selectionPopup) return;

    const sel = window.getSelection();
    const text = sel?.toString().trim();
    if (!sel || !text || text.length < 2 || text.length > MAX_QUERY_LENGTH) {
      removePopup();
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    removePopup();

    tidalPopupBtn = document.createElement('button');
    tidalPopupBtn.id = 'tidl-popup';
    tidalPopupBtn.title = 'Search Tidal';
    tidalPopupBtn.innerHTML = `
      <svg width="20" height="13" viewBox="0 0 512 341.337" fill="white" xmlns="http://www.w3.org/2000/svg" shape-rendering="geometricPrecision" fill-rule="evenodd" clip-rule="evenodd"><path fill-rule="nonzero" d="M341.331 85.325l-85.308 85.332 85.32 85.337-85.325 85.343-85.349-85.343 85.343-85.337-85.343-85.343L256.018.006l85.319 85.308L426.675 0 512 85.325l-85.325 85.344-85.344-85.344zm-170.656 0l-85.343 85.344L0 85.325 85.332 0l85.343 85.325z"/></svg>
      Search Tidal
    `;

    const btnEstimatedWidth = 140;
    const btnEstimatedHeight = 34;
    const vw = document.documentElement.clientWidth;
    const x = Math.max(
      window.scrollX + 8,
      Math.min(
        rect.left + window.scrollX + rect.width / 2 - btnEstimatedWidth / 2,
        window.scrollX + vw - btnEstimatedWidth - 8,
      ),
    );

    // Prefer below; go above only if more space exists there
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placement = spaceBelow >= PANEL_HEIGHT ? 'below' : spaceAbove > spaceBelow ? 'above' : 'below';
    const yRaw =
      placement === 'above'
        ? rect.top + window.scrollY - btnEstimatedHeight - 8
        : rect.bottom + window.scrollY + 8;
    const y = Math.max(
      window.scrollY + 8,
      Math.min(yRaw, window.scrollY + window.innerHeight - btnEstimatedHeight - 8),
    );

    tidalPopupBtn.style.left = `${x}px`;
    tidalPopupBtn.style.top = `${y}px`;

    const capturedText = text;
    tidalPopupBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();

      // Capture button geometry before removal
      const btnRect = tidalPopupBtn!.getBoundingClientRect();
      const btnAbsLeft = window.scrollX + btnRect.left;
      const btnAbsTop = window.scrollY + btnRect.top;
      const btnW = btnRect.width;
      const btnH = btnRect.height;

      removePopup();
      openSearchPanel(capturedText, btnAbsLeft, btnAbsTop, btnW, btnH, placement);
    });

    document.body.appendChild(tidalPopupBtn);
  }, delay);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { removePopup(); removePanel(); }
});

// ─── Inline Search Panel ──────────────────────────────────────────────────────

function openSearchPanel(
  query: string,
  btnLeft: number,
  btnTop: number,
  btnW: number,
  btnH: number,
  placement: 'above' | 'below' = 'below',
): void {
  removePanel();

  const vw = document.documentElement.clientWidth;
  // Clamp so panel fits on screen, expanding rightward from button position
  const panelLeft = Math.max(
    window.scrollX + 8,
    Math.min(btnLeft, window.scrollX + vw - PANEL_WIDTH - 8),
  );

  tidalPanel = document.createElement('div');
  tidalPanel.id = 'tidl-panel';

  // Start at exact button position/size for seamless morph
  tidalPanel.style.left = `${panelLeft}px`;
  tidalPanel.style.setProperty('--btn-w', `${Math.round(btnW)}px`);
  tidalPanel.style.setProperty('--btn-h', `${Math.round(btnH)}px`);

  if (placement === 'above') {
    // Anchor so the panel's bottom edge stays at the button's bottom edge.
    // translateY(-100%) shifts the panel up by its own rendered height, so as
    // max-height grows the panel expands upward — no dependency on scrollHeight
    // or the containing block's dimensions.
    // Clamp the anchor so the panel's top edge never goes above the viewport.
    const desiredAnchor = btnTop + btnH;
    const minAnchor = window.scrollY + 8 + PANEL_HEIGHT;
    tidalPanel.style.top = `${Math.max(desiredAnchor, minAnchor)}px`;
    tidalPanel.classList.add('tidp-above');
  } else {
    const maxTop = window.scrollY + window.innerHeight - PANEL_HEIGHT - 8;
    tidalPanel.style.top = `${Math.min(btnTop, maxTop)}px`;
  }

  tidalPanel.innerHTML = `
    <div class="tidp-inner">
      <div class="tidp-header">
        <span class="tidp-logo"><svg xmlns="http://www.w3.org/2000/svg" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" image-rendering="optimizeQuality" fill-rule="evenodd" clip-rule="evenodd" viewBox="0 0 512 341.337"><path fill="#fff" fill-rule="nonzero" d="M341.331 85.325l-85.308 85.332 85.32 85.337-85.325 85.343-85.349-85.343 85.343-85.337-85.343-85.343L256.018.006l85.319 85.308L426.675 0 512 85.325l-85.325 85.344-85.344-85.344zm-170.656 0l-85.343 85.344L0 85.325 85.332 0l85.343 85.325z"/></svg></span>
        <span class="tidp-query-arrow">→</span>
        <input type="text" class="tidp-query" placeholder="Search Tidal tracks…" aria-label="Search Tidal tracks" spellcheck="false" autocomplete="off" />
        <button class="tidp-close" aria-label="Close" title="Close">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="tidp-body">
        <div class="tidp-loading">
          <div class="tidp-waveform"><span></span><span></span><span></span><span></span><span></span></div>
        </div>
        <ul class="tidp-results tidp-hidden"></ul>
        <div class="tidp-empty tidp-hidden">No tracks found.</div>
        <div class="tidp-error tidp-hidden">
          <p class="tidp-error-message"></p>
          <div class="tidp-error-actions">
            <button type="button" class="tidp-btn-settings tidp-hidden">Open Settings</button>
            <button type="button" class="tidp-btn-retry tidp-hidden">Retry</button>
          </div>
        </div>
      </div>
      <div class="tidp-body-overlay tidp-hidden">
        <div class="tidp-waveform"><span></span><span></span><span></span><span></span><span></span></div>
      </div>
      <div class="tidp-toast tidp-hidden" role="status" aria-live="polite"></div>
    </div>
  `;

  document.body.appendChild(tidalPanel);

  player = createPlayer('tidp');
  toast = createToastController(
    tidalPanel.querySelector<HTMLElement>('.tidp-toast')!,
    { hidden: 'tidp-hidden', error: 'tidp-toast-error', info: 'tidp-toast-info' },
  );

  playbackStateListener = ((e: CustomEvent<{ trackId: string | null; state: string }>) => {
    if (!tidalPanel) return;
    syncPlaybackIcons(tidalPanel, INLINE_TRACK_LIST_CLASSES.artOverlay, e.detail.trackId, e.detail.state);
  }) as EventListener;
  document.addEventListener('tidl-playback-state', playbackStateListener);

  tidalPanel.querySelector('.tidp-close')!.addEventListener('click', (e) => {
    e.stopPropagation();
    removePanel();
  });

  const bodyEl = tidalPanel.querySelector<HTMLElement>('.tidp-body')!;
  const overlay = tidalPanel.querySelector<HTMLElement>('.tidp-body-overlay')!;
  const resultsEl = tidalPanel.querySelector<HTMLUListElement>('.tidp-results')!;
  const queryInput = tidalPanel.querySelector<HTMLInputElement>('.tidp-query')!;
  const settingsBtn = tidalPanel.querySelector<HTMLButtonElement>('.tidp-btn-settings')!;
  const retryBtn = tidalPanel.querySelector<HTMLButtonElement>('.tidp-btn-retry')!;

  const runPanelSearch = (nextQuery: string) => {
    if (!tidalPanel) return;
    // Lock current height so panel doesn't shrink while searching
    bodyEl.style.height = `${bodyEl.clientHeight}px`;
    overlay.classList.remove('tidp-hidden');
    void doSearch(nextQuery, bodyEl, overlay);
  };

  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void openExtensionSettings();
  });

  retryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const targetQuery = queryInput.value.trim() || lastQuery;
    if (targetQuery.length >= 2 && targetQuery.length <= MAX_QUERY_LENGTH) {
      runPanelSearch(targetQuery);
    }
  });

  // Debounced re-search when the user edits the query, immediate on Enter
  queryInput.maxLength = MAX_QUERY_LENGTH;
  queryInput.value = query;
  queryInput.addEventListener('input', () => {
    clearSearchDebounce();
    const newQuery = queryInput.value.trim();
    if (!tidalPanel) return;
    if (newQuery.length < 2) {
      showClearedQueryState(bodyEl, overlay);
      return;
    }
    if (newQuery.length > MAX_QUERY_LENGTH) return;
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      runPanelSearch(newQuery);
    }, 500);
  });

  queryInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearSearchDebounce();
    const newQuery = queryInput.value.trim();
    if (!tidalPanel) return;
    if (newQuery.length < 2) {
      showClearedQueryState(bodyEl, overlay);
      return;
    }
    if (newQuery.length > MAX_QUERY_LENGTH) return;
    runPanelSearch(newQuery);
  });

  // Close playlist picker when clicking elsewhere inside panel
  tidalPanel.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (
      inlinePlaylistPicker.isOpen() &&
      !target.closest('.tidp-pl-picker') &&
      !target.closest('.tidp-btn-pl')
    ) {
      inlinePlaylistPicker.close();
    }
  });

  bindTidalLinkDelegation(resultsEl, INLINE_TRACK_LIST_CLASSES.link);

  // Trigger expansion on next two frames (ensures initial styles are painted first)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      tidalPanel?.classList.add('tidp-open');
    });
  });

  doSearch(query, bodyEl, overlay);
}

// ─── Search & Data ────────────────────────────────────────────────────────────

function revealBody(bodyEl?: HTMLElement, overlay?: HTMLElement): void {
  if (!bodyEl || !overlay) return;
  overlay.classList.add('tidp-hidden');
}

function setPanelAura(artUrl: string | null): void {
  if (!tidalPanel) return;
  const cssUrl = toCssImageUrl(artUrl);
  if (!cssUrl) {
    tidalPanel.classList.remove('tidp-has-aura');
    tidalPanel.style.removeProperty('--tidp-panel-art-bg');
    return;
  }

  tidalPanel.style.setProperty('--tidp-panel-art-bg', cssUrl);
  tidalPanel.classList.add('tidp-has-aura');
}

function showClearedQueryState(bodyEl?: HTMLElement, overlay?: HTMLElement): void {
  searchSeq++;
  lastQuery = '';
  inlinePlaylistPicker.close();
  if (!tidalPanel) return;
  const loading = tidalPanel.querySelector('.tidp-loading')!;
  const results = tidalPanel.querySelector<HTMLUListElement>('.tidp-results')!;
  const empty = tidalPanel.querySelector<HTMLElement>('.tidp-empty')!;
  const errorEl = tidalPanel.querySelector('.tidp-error')!;

  setPanelAura(null);
  results.innerHTML = '';
  loading.classList.add('tidp-hidden');
  results.classList.add('tidp-hidden');
  errorEl.classList.add('tidp-hidden');
  empty.textContent = 'Type at least 2 characters to search.';
  empty.classList.remove('tidp-hidden');
  if (bodyEl) bodyEl.style.height = '';
  revealBody(bodyEl, overlay);
}

function showPanelError(rawError: unknown, status?: number, bodyEl?: HTMLElement, overlay?: HTMLElement): void {
  if (!tidalPanel) return;
  const friendly = toFriendlyError(rawError, status);
  console.warn('[tidl] Search error:', friendly.diagnostic ?? rawError);

  const errorEl = tidalPanel.querySelector<HTMLElement>('.tidp-error')!;
  const messageEl = tidalPanel.querySelector<HTMLElement>('.tidp-error-message')!;
  const settingsBtn = tidalPanel.querySelector<HTMLButtonElement>('.tidp-btn-settings')!;
  const retryBtn = tidalPanel.querySelector<HTMLButtonElement>('.tidp-btn-retry')!;

  setPanelAura(null);
  messageEl.textContent = friendly.message;
  messageEl.title = friendly.diagnostic ?? '';
  settingsBtn.classList.toggle('tidp-hidden', !friendly.canOpenSettings);
  retryBtn.classList.toggle('tidp-hidden', !friendly.canRetry);
  errorEl.classList.remove('tidp-hidden');
  revealBody(bodyEl, overlay);
}

async function doSearch(query: string, bodyEl?: HTMLElement, overlay?: HTMLElement): Promise<void> {
  const seq = ++searchSeq;
  lastQuery = query;
  let searchResult: SearchResponse;
  try {
    searchResult = await chrome.runtime.sendMessage({ type: 'SEARCH', query }) as SearchResponse;
  } catch (err) {
    if (!tidalPanel || seq !== searchSeq) return;
    const loading = tidalPanel.querySelector('.tidp-loading')!;
    const results = tidalPanel.querySelector<HTMLUListElement>('.tidp-results')!;
    const empty = tidalPanel.querySelector('.tidp-empty')!;
    loading.classList.add('tidp-hidden');
    results.classList.add('tidp-hidden');
    empty.classList.add('tidp-hidden');
    showPanelError(err, undefined, bodyEl, overlay);
    return;
  }

  if (!tidalPanel || seq !== searchSeq) return; // closed or superseded while searching

  const loading = tidalPanel.querySelector('.tidp-loading')!;
  const results = tidalPanel.querySelector<HTMLUListElement>('.tidp-results')!;
  const empty = tidalPanel.querySelector<HTMLElement>('.tidp-empty')!;
  const errorEl = tidalPanel.querySelector('.tidp-error')!;

  // Reset all states before revealing new content
  loading.classList.add('tidp-hidden');
  results.classList.add('tidp-hidden');
  empty.classList.add('tidp-hidden');
  errorEl.classList.add('tidp-hidden');

  if (searchResult?.error) {
    showPanelError(searchResult.error, searchResult.status, bodyEl, overlay);
    return;
  }

  const tracks = extractTracks(searchResult);

  if (!tracks.length) {
    setPanelAura(null);
    empty.textContent = 'No tracks found.';
    empty.classList.remove('tidp-hidden');
    revealBody(bodyEl, overlay);
    return;
  }

  setPanelAura(tracks[0]?.artUrl ?? null);
  renderTracks(tracks, results);
  results.classList.remove('tidp-hidden');
  revealBody(bodyEl, overlay);

  // Fetch favorites in background and update hearts when ready
  (chrome.runtime.sendMessage({ type: 'GET_FAVORITES' }) as Promise<FavoritesResponse>)
    .then(favResult => {
      if (!tidalPanel || seq !== searchSeq) return;
      const favIds = new Set(favResult.trackIds ?? []);
      markFavoritedButtons(results, INLINE_TRACK_LIST_CLASSES, favIds);
    })
    .catch(() => {}); // silently ignore — buttons stay as ♡ Fav
}

// ─── Render ───────────────────────────────────────────────────────────────────

export function renderTracks(tracks: Track[], listEl: HTMLUListElement): void {
  renderTrackList(tracks, listEl, {
    classes: INLINE_TRACK_LIST_CLASSES,
    onPlay: (trackId, li) => {
      player?.play(trackId, li);
    },
    onToggleFavorite: toggleFavoriteInline,
    onTogglePlaylist: togglePlaylistPickerInline,
  });
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export function toggleFavoriteInline(trackId: string, btn: HTMLButtonElement): Promise<void> {
  return toggleFavoriteTrack(trackId, btn, INLINE_TRACK_LIST_CLASSES.favNoAnim, {
    errorClass: INLINE_TRACK_LIST_CLASSES.favError,
    onFeedback: (message, kind) => {
      toast?.show(message, kind);
    },
  });
}

export function togglePlaylistPickerInline(
  _e: MouseEvent,
  trackId: string,
  btn: HTMLButtonElement,
): void {
  void inlinePlaylistPicker.open(trackId, btn);
}
