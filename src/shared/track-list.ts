import { CHECK_SVG, HEART_SVG, PAUSE_ICON, PLAY_ICON, PLUS_SVG } from './icons';
import { toFriendlyError } from './errors';
import { openTidalLink } from './utils';
import type {
  FavoritesResponse,
  MutationResponse,
  Playlist,
  PlaylistsResponse,
  Track,
} from './types';

export const PLAYLIST_FILTER_THRESHOLD = 8;
const ACTION_FEEDBACK_MS = 2500;
const EMPTY_PLAYLIST_FLASH_MS = 2000;
const buttonFeedbackTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();

export type ActionFeedbackKind = 'error' | 'info';
export type ActionFeedbackHandler = (message: string, kind: ActionFeedbackKind) => void;

export interface ToastController {
  show(message: string, kind: ActionFeedbackKind): void;
  hide(): void;
}

export function createToastController(
  el: HTMLElement,
  durationMs = 3000,
): ToastController {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function hide(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    el.classList.add('tidp-hidden');
    el.classList.remove('tidp-toast-error', 'tidp-toast-info');
  }

  function show(message: string, kind: ActionFeedbackKind): void {
    if (timer !== null) clearTimeout(timer);
    el.textContent = message;
    el.classList.remove('tidp-hidden', 'tidp-toast-error', 'tidp-toast-info');
    el.classList.add(`tidp-toast-${kind}`);
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    timer = setTimeout(hide, durationMs);
  }

  return { show, hide };
}

export interface RenderTrackListOptions {
  onPlay: (trackId: string, li: HTMLLIElement) => void;
  onToggleFavorite: (trackId: string, btn: HTMLButtonElement) => void;
  onTogglePlaylist: (trackId: string, btn: HTMLButtonElement) => void;
}

export function renderTrackList(
  tracks: Track[],
  listEl: HTMLUListElement,
  options: RenderTrackListOptions,
): void {
  listEl.innerHTML = '';

  const fallbackArt =
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' +
    '<rect width="1" height="1" fill="%231a1a1a"/></svg>';

  for (const [i, track] of tracks.entries()) {
    const li = document.createElement('li');
    li.className = 'tidp-track';
    li.style.setProperty('--i', String(i));
    const auraBg = toCssImageUrl(track.artUrl);
    if (auraBg) li.style.setProperty('--tidp-row-art-bg', auraBg);

    const artWrap = document.createElement('div');
    artWrap.className = 'tidp-art-wrap';
    artWrap.title = 'Play or pause preview';

    const img = document.createElement('img');
    img.className = 'tidp-art';
    img.alt = '';
    img.src = toImageSrc(track.artUrl, fallbackArt);

    const overlay = document.createElement('div');
    overlay.className = 'tidp-art-overlay';
    overlay.innerHTML = PLAY_ICON;
    overlay.dataset['trackId'] = track.id;

    artWrap.append(img, overlay);

    const info = document.createElement('div');
    info.className = 'tidp-info';

    const title = document.createElement('div');
    title.className = 'tidp-title';
    appendTidalLink(title, 'track', track.id, track.title);

    const artists = document.createElement('div');
    artists.className = 'tidp-artist';
    appendArtistLinks(artists, track.artists);

    info.append(title, artists);

    const duration = document.createElement('span');
    duration.className = 'tidp-duration';
    duration.textContent = track.duration;

    const actions = document.createElement('div');
    actions.className = 'tidp-actions';

    const favBtn = document.createElement('button');
    favBtn.className = 'tidp-btn-fav';
    favBtn.dataset['trackId'] = track.id;
    favBtn.innerHTML = HEART_SVG;
    favBtn.setAttribute('aria-label', 'Add to favorites');
    favBtn.title = 'Add to favorites';
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onToggleFavorite(track.id, favBtn);
    });

    const plBtn = document.createElement('button');
    plBtn.className = 'tidp-btn-pl';
    plBtn.innerHTML = PLUS_SVG;
    plBtn.setAttribute('aria-label', 'Add to playlist');
    plBtn.title = 'Add to playlist';
    plBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onTogglePlaylist(track.id, plBtn);
    });

    artWrap.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onPlay(track.id, li);
    });

    actions.append(favBtn, plBtn);
    li.append(artWrap, info, duration, actions);
    listEl.appendChild(li);
  }
}

export function bindTidalLinkDelegation(listEl: HTMLElement): void {
  listEl.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const link = target.closest('.tidp-link');
    if (!link) return;
    e.preventDefault();
    openTidalLink(
      (link as HTMLElement).dataset['appUrl'] ?? '',
      (link as HTMLElement).dataset['webUrl'] ?? '',
    );
  });
}

export function syncPlaybackIcons(
  container: ParentNode,
  trackId: string | null,
  state: string,
): void {
  const overlays = container.querySelectorAll<HTMLDivElement>('.tidp-art-overlay');
  for (const ol of overlays) {
    ol.innerHTML = (ol.dataset['trackId'] === trackId && state === 'PLAYING') ? PAUSE_ICON : PLAY_ICON;
  }
}

export function markFavoritedButtons(
  listEl: HTMLUListElement,
  favIds: Set<string>,
): void {
  for (const btn of Array.from(listEl.querySelectorAll<HTMLButtonElement>('.tidp-btn-fav[data-track-id]'))) {
    const trackId = btn.dataset['trackId']!;
    if (favIds.has(trackId) && !btn.classList.contains('favorited')) {
      setFavoriteButtonState(btn, true, { animate: false });
    }
  }
}

export function setFavoriteButtonState(
  btn: HTMLButtonElement,
  favorited: boolean,
  options: { animate?: boolean } = {},
): void {
  btn.classList.toggle('favorited', favorited);
  btn.classList.toggle('tidp-no-anim', favorited && options.animate === false);
  btn.setAttribute('aria-label', favorited ? 'Remove from favorites' : 'Add to favorites');
  btn.setAttribute('aria-pressed', String(favorited));
  btn.title = favorited ? 'Remove from favorites' : 'Add to favorites';

  const heartPath = btn.querySelector<SVGPathElement>('svg path');
  if (heartPath) {
    heartPath.style.setProperty('fill', favorited ? 'currentColor' : 'none', 'important');
    heartPath.style.setProperty('stroke', 'currentColor', 'important');
  }
}

// Whether Tidal has the track as a favorite, or null when that can't be determined.
async function confirmFavorite(trackId: string): Promise<boolean | null> {
  try {
    const result = (await chrome.runtime.sendMessage({
      type: 'GET_FAVORITES',
      forceRefresh: true,
    })) as FavoritesResponse;
    if (result.trackIds?.includes(trackId)) return true;
    return result.error ? null : false;
  } catch {
    return null;
  }
}

function flashButtonFeedback(
  btn: HTMLButtonElement,
  className: string,
  message: string,
  restoreTitle: () => string,
  durationMs = ACTION_FEEDBACK_MS,
  clearClasses: string[] = [className],
): void {
  const existing = buttonFeedbackTimers.get(btn);
  if (existing !== undefined) clearTimeout(existing);
  for (const cls of clearClasses) btn.classList.remove(cls);
  btn.classList.add(className);
  btn.title = message;
  const timer = setTimeout(() => {
    btn.classList.remove(className);
    btn.title = restoreTitle();
    buttonFeedbackTimers.delete(btn);
  }, durationMs);
  buttonFeedbackTimers.set(btn, timer);
}

export async function toggleFavoriteTrack(
  trackId: string,
  btn: HTMLButtonElement,
  onFeedback: ActionFeedbackHandler,
): Promise<void> {
  const isFavorited = btn.classList.contains('favorited');
  const nextFavorited = !isFavorited;
  const errorClass = 'tidp-btn-fav-error';
  const restoreTitle = () => (btn.classList.contains('favorited') ? 'Remove from favorites' : 'Add to favorites');

  const existingTimer = buttonFeedbackTimers.get(btn);
  if (existingTimer !== undefined) {
    clearTimeout(existingTimer);
    buttonFeedbackTimers.delete(btn);
  }
  btn.classList.remove(errorClass);
  btn.disabled = true;
  setFavoriteButtonState(btn, nextFavorited);

  const rollbackWithFeedback = (rawError: unknown, status?: number) => {
    const friendly = toFriendlyError(rawError, status);
    console.warn('[tidl] Favorite toggle failed:', friendly.diagnostic ?? rawError);
    setFavoriteButtonState(btn, isFavorited);
    flashButtonFeedback(btn, errorClass, friendly.message, restoreTitle);
    onFeedback(friendly.message, 'error');
  };

  try {
    if (isFavorited) {
      const result = (await chrome.runtime.sendMessage({ type: 'REMOVE_FAVORITE', trackId })) as MutationResponse;
      if (result?.error && (await confirmFavorite(trackId)) !== false) {
        rollbackWithFeedback(result.error, result.status);
      }
    } else {
      const result = (await chrome.runtime.sendMessage({ type: 'ADD_FAVORITE', trackId })) as MutationResponse;
      if (result?.error && (await confirmFavorite(trackId)) !== true) {
        rollbackWithFeedback(result.error, result.status);
      }
    }
  } catch (err) {
    rollbackWithFeedback(err);
  } finally {
    btn.disabled = false;
  }
}

export function positionFloatingPicker(btn: HTMLButtonElement, pickerEl: HTMLElement): void {
  const margin = 8;
  const gap = 4;
  const btnRect = btn.getBoundingClientRect();
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const pickerRect = pickerEl.getBoundingClientRect();
  const pickerW = pickerRect.width || pickerEl.offsetWidth || 200;
  const pickerH = pickerRect.height || pickerEl.offsetHeight || 220;

  // Vertical: prefer below, flip above when clipped below and more room above
  const spaceBelow = vh - btnRect.bottom - gap - margin;
  const spaceAbove = btnRect.top - gap - margin;
  let top = btnRect.bottom + gap;
  if (pickerH > spaceBelow && spaceAbove > spaceBelow) {
    top = btnRect.top - pickerH - gap;
  }
  const maxTop = Math.max(margin, vh - pickerH - margin);
  top = Math.max(margin, Math.min(top, maxTop));

  // Horizontal: align right edge to button, flip to left edge if clipped on the left, then clamp
  let left = btnRect.right - pickerW;
  if (left < margin) {
    left = btnRect.left;
  }
  const maxLeft = Math.max(margin, vw - pickerW - margin);
  left = Math.max(margin, Math.min(left, maxLeft));

  pickerEl.style.right = 'auto';
  pickerEl.style.top = `${Math.round(top)}px`;
  pickerEl.style.left = `${Math.round(left)}px`;
}

export interface PlaylistPickerController {
  element: HTMLElement;
  open(trackId: string, btn: HTMLButtonElement): Promise<void>;
  close(): void;
  destroy(): void;
  isOpen(): boolean;
}

type RefreshPlaylistsResult =
  | { ok: true; playlists: Playlist[] }
  | { ok: false; error: unknown; status?: number };

export function createPlaylistPicker(onFeedback: ActionFeedbackHandler): PlaylistPickerController {
  // Mounted on <html> when first opened, so position:fixed isn't clipped by the panel's CSS transform.
  const pickerEl = document.createElement('div');
  pickerEl.className = 'tidp-pl-picker tidp-hidden';
  pickerEl.innerHTML = '<div class="tidp-pl-header">Add to playlist</div><ul class="tidp-pl-list"></ul>';
  const listEl = pickerEl.querySelector<HTMLElement>('.tidp-pl-list')!;

  let playlists: Playlist[] = [];
  let activeBtn: HTMLButtonElement | null = null;
  let activeTrackId: string | null = null;
  let filterInput: HTMLInputElement | null = null;
  let listenersBound = false;
  let destroyed = false;
  const addedMap = new Map<string, Set<string>>();

  const onResize = () => {
    if (isOpen()) close();
  };

  const onScroll = (e: Event) => {
    if (!isOpen()) return;
    if (e.target instanceof Node && pickerEl.contains(e.target)) return;
    close();
  };

  function bindViewportListeners(): void {
    if (listenersBound) return;
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    listenersBound = true;
  }

  function unbindViewportListeners(): void {
    if (!listenersBound) return;
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onScroll, true);
    listenersBound = false;
  }

  function close(): void {
    pickerEl.classList.add('tidp-hidden');
    pickerEl.style.visibility = '';
    activeBtn = null;
    activeTrackId = null;
    unbindViewportListeners();
  }

  function destroy(): void {
    destroyed = true;
    close();
    pickerEl.remove();
  }

  function flashPlaylistButton(btn: HTMLButtonElement, className: string, message: string, durationMs?: number): void {
    flashButtonFeedback(
      btn, className, message, () => 'Add to playlist', durationMs, ['tidp-btn-pl-empty', 'tidp-btn-pl-error'],
    );
  }

  function showPlaylistError(btn: HTMLButtonElement, context: string, rawError: unknown, status?: number): void {
    const friendly = toFriendlyError(rawError, status);
    console.warn(`[tidl] ${context}:`, friendly.diagnostic ?? rawError);
    flashPlaylistButton(btn, 'tidp-btn-pl-error', friendly.message);
    onFeedback(friendly.message, 'error');
  }

  function isOpen(): boolean {
    return activeBtn !== null;
  }

  function ensureFilterInput(): HTMLInputElement {
    if (filterInput) return filterInput;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'tidp-pl-filter';
    input.placeholder = 'Filter playlists…';
    input.setAttribute('aria-label', 'Filter playlists');
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('mousedown', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
    });
    input.addEventListener('input', () => {
      if (activeTrackId && activeBtn) {
        renderFilteredPlaylists(activeTrackId, activeBtn, input.value);
      }
    });
    pickerEl.insertBefore(input, listEl);
    filterInput = input;
    return input;
  }

  function renderFilteredPlaylists(trackId: string, btn: HTMLButtonElement, query: string): void {
    listEl.innerHTML = '';
    const needle = query.trim().toLowerCase();
    const visible = needle
      ? playlists.filter((p) => p.name.toLowerCase().includes(needle))
      : playlists;

    if (!visible.length) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'tidp-pl-empty-filter';
      emptyLi.textContent = 'No matching playlists';
      listEl.appendChild(emptyLi);
      return;
    }

    for (const playlist of visible) {
      const alreadyIn = addedMap.get(trackId)?.has(playlist.id) ?? false;
      const li = document.createElement('li');
      if (alreadyIn) {
        li.classList.add('tidp-pl-added');
        const check = document.createElement('span');
        check.className = 'tidp-pl-check';
        check.textContent = '✓';
        li.append(check, document.createTextNode(playlist.name));
      } else {
        li.textContent = playlist.name;
      }

      li.addEventListener('click', async () => {
        close();
        btn.disabled = true;

        try {
          const result = (await chrome.runtime.sendMessage({
            type: 'ADD_TO_PLAYLIST',
            trackId,
            playlistId: playlist.id,
          })) as MutationResponse;

          if (result?.error) {
            showPlaylistError(btn, 'Add to playlist failed', result.error, result.status);
            btn.disabled = false;
            return;
          }

          if (!addedMap.has(trackId)) addedMap.set(trackId, new Set());
          addedMap.get(trackId)!.add(playlist.id);
          btn.classList.remove('tidp-btn-pl-empty', 'tidp-btn-pl-error');
          btn.innerHTML = CHECK_SVG;
          btn.classList.add('added');
          btn.title = 'Added to playlist';
          setTimeout(() => {
            btn.innerHTML = PLUS_SVG;
            btn.classList.remove('added');
            btn.title = 'Add to playlist';
            btn.disabled = false;
          }, 1500);
        } catch (err) {
          showPlaylistError(btn, 'Add to playlist failed', err);
          btn.disabled = false;
        }
      });

      listEl.appendChild(li);
    }
  }

  async function refreshPlaylists(): Promise<RefreshPlaylistsResult> {
    try {
      const result = await chrome.runtime.sendMessage({ type: 'GET_PLAYLISTS' }) as PlaylistsResponse;
      if (!result || result.error) {
        return {
          ok: false,
          error: result?.error ?? 'Failed to load playlists',
          ...(result?.status !== undefined ? { status: result.status } : {}),
        };
      }
      if (!Array.isArray(result.data)) {
        return { ok: false, error: 'Failed to load playlists' };
      }

      const loaded = result.data.map(p => ({
        id: p.id,
        name: getPlaylistName(p.attributes),
      }));
      return { ok: true, playlists: loaded };
    } catch (err) {
      return { ok: false, error: err };
    }
  }

  async function open(trackId: string, btn: HTMLButtonElement): Promise<void> {
    if (activeBtn === btn && !pickerEl.classList.contains('tidp-hidden')) {
      close();
      return;
    }

    btn.disabled = true;
    const refreshResult = await refreshPlaylists();
    btn.disabled = false;

    if (destroyed) return;

    if (!refreshResult.ok) {
      playlists = [];
      showPlaylistError(btn, 'Failed to load playlists', refreshResult.error, refreshResult.status);
      return;
    }

    playlists = refreshResult.playlists;

    if (!playlists.length) {
      flashPlaylistButton(btn, 'tidp-btn-pl-empty', 'No playlists found', EMPTY_PLAYLIST_FLASH_MS);
      onFeedback('No playlists found yet.', 'info');
      return;
    }

    activeBtn = btn;
    activeTrackId = trackId;

    if (playlists.length > PLAYLIST_FILTER_THRESHOLD) {
      const input = ensureFilterInput();
      input.value = '';
      input.classList.remove('tidp-hidden');
    } else if (filterInput) {
      filterInput.value = '';
      filterInput.classList.add('tidp-hidden');
    }

    renderFilteredPlaylists(trackId, btn, '');

    // Last in the DOM so it stacks above the panel; invisible while its real size is measured.
    document.documentElement.appendChild(pickerEl);
    pickerEl.style.visibility = 'hidden';
    pickerEl.classList.remove('tidp-hidden');
    positionFloatingPicker(btn, pickerEl);
    pickerEl.style.visibility = '';
    bindViewportListeners();
  }

  return { element: pickerEl, open, close, destroy, isOpen };
}

export function getPlaylistName(attributes: Record<string, unknown> | undefined): string {
  return (attributes?.['name'] as string | undefined)
    ?? (attributes?.['title'] as string | undefined)
    ?? 'Untitled Playlist';
}

export function appendArtistLinks(container: HTMLElement, artists: Track['artists']): void {
  if (!artists.length) {
    container.textContent = 'Unknown Artist';
    return;
  }

  artists.forEach((artist, index) => {
    if (index > 0) container.append(document.createTextNode(', '));
    appendTidalLink(container, 'artist', artist.id, artist.name);
  });
}

export function appendTidalLink(
  container: HTMLElement,
  kind: 'track' | 'artist',
  id: string,
  text: string,
): void {
  const encodedId = encodeURIComponent(id);
  const link = document.createElement('a');
  link.className = 'tidp-link';
  link.href = '#';
  link.dataset['appUrl'] = `tidal://${kind}/${encodedId}`;
  link.dataset['webUrl'] = `https://tidal.com/${kind}/${encodedId}`;
  link.textContent = text;
  container.appendChild(link);
}

export function toCssImageUrl(url: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('data:image/')) return null;
  const safeUrl = trimmed
    .replace(/[\n\r\f]/g, '')
    .replace(/\\/g, '%5C')
    .replace(/"/g, '%22');
  return `url("${safeUrl}")`;
}

export function toImageSrc(url: string | null, fallback: string): string {
  if (!url) return fallback;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:image/')) return trimmed;
  return fallback;
}
