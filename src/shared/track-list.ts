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
  classes: { hidden: string; error: string; info: string },
  durationMs = 3000,
): ToastController {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function hide(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    el.classList.add(classes.hidden);
    el.classList.remove(classes.error, classes.info);
  }

  function show(message: string, kind: ActionFeedbackKind): void {
    if (timer !== null) clearTimeout(timer);
    el.textContent = message;
    el.classList.remove(classes.hidden, classes.error, classes.info);
    el.classList.add(kind === 'error' ? classes.error : classes.info);
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    timer = setTimeout(hide, durationMs);
  }

  return { show, hide };
}

export interface TrackListClasses {
  item: string;
  artWrap: string;
  art: string;
  artOverlay: string;
  artSize: number;
  info: string;
  title: string;
  artist: string;
  link: string;
  duration: string;
  actions: string;
  favBtn: string;
  favNoAnim: string;
  favError: string;
  plBtn: string;
  plEmpty: string;
  plError: string;
  pickerAdded: string;
  pickerCheck: string;
  pickerFilter: string;
  pickerEmpty: string;
  hidden: string;
  rowArtBgVar?: string;
}

export const INLINE_TRACK_LIST_CLASSES: TrackListClasses = {
  item: 'tidp-track',
  artWrap: 'tidp-art-wrap',
  art: 'tidp-art',
  artOverlay: 'tidp-art-overlay',
  artSize: 40,
  info: 'tidp-info',
  title: 'tidp-title',
  artist: 'tidp-artist',
  link: 'tidp-link',
  duration: 'tidp-duration',
  actions: 'tidp-actions',
  favBtn: 'tidp-btn-fav',
  favNoAnim: 'tidp-no-anim',
  favError: 'tidp-btn-fav-error',
  plBtn: 'tidp-btn-pl',
  plEmpty: 'tidp-btn-pl-empty',
  plError: 'tidp-btn-pl-error',
  pickerAdded: 'tidp-pl-added',
  pickerCheck: 'tidp-pl-check',
  pickerFilter: 'tidp-pl-filter',
  pickerEmpty: 'tidp-pl-empty-filter',
  hidden: 'tidp-hidden',
  rowArtBgVar: '--tidp-row-art-bg',
};

export const RESULTS_TRACK_LIST_CLASSES: TrackListClasses = {
  item: 'track-item',
  artWrap: 'track-art-wrap',
  art: 'track-art',
  artOverlay: 'track-art-overlay',
  artSize: 44,
  info: 'track-info',
  title: 'track-title',
  artist: 'track-artist',
  link: 'track-link',
  duration: 'track-duration',
  actions: 'track-actions',
  favBtn: 'btn-fav',
  favNoAnim: 'no-anim',
  favError: 'btn-fav-error',
  plBtn: 'btn-playlist',
  plEmpty: 'btn-pl-empty',
  plError: 'btn-pl-error',
  pickerAdded: 'pl-added',
  pickerCheck: 'pl-check',
  pickerFilter: 'picker-filter',
  pickerEmpty: 'picker-empty',
  hidden: 'hidden',
};

export interface RenderTrackListOptions {
  classes: TrackListClasses;
  onPlay: (trackId: string, li: HTMLLIElement, event: MouseEvent) => void;
  onToggleFavorite: (trackId: string, btn: HTMLButtonElement) => void;
  onTogglePlaylist: (event: MouseEvent, trackId: string, btn: HTMLButtonElement) => void;
}

export function renderTrackList(
  tracks: Track[],
  listEl: HTMLUListElement,
  options: RenderTrackListOptions,
): void {
  const { classes } = options;
  listEl.innerHTML = '';

  const fallbackArt =
    `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${classes.artSize} ${classes.artSize}">` +
    `<rect width="${classes.artSize}" height="${classes.artSize}" fill="%231a1a1a"/></svg>`;

  for (const [i, track] of tracks.entries()) {
    const li = document.createElement('li');
    li.className = classes.item;
    li.style.setProperty('--i', String(i));
    if (classes.rowArtBgVar) {
      const auraBg = toCssImageUrl(track.artUrl);
      if (auraBg) li.style.setProperty(classes.rowArtBgVar, auraBg);
    }

    const artWrap = document.createElement('div');
    artWrap.className = classes.artWrap;
    artWrap.title = 'Play or pause preview';

    const img = document.createElement('img');
    img.className = classes.art;
    img.alt = '';
    img.src = toImageSrc(track.artUrl, fallbackArt);

    const overlay = document.createElement('div');
    overlay.className = classes.artOverlay;
    overlay.innerHTML = PLAY_ICON;
    overlay.dataset['trackId'] = track.id;

    artWrap.append(img, overlay);

    const info = document.createElement('div');
    info.className = classes.info;

    const title = document.createElement('div');
    title.className = classes.title;
    appendTidalLink(title, classes.link, 'track', track.id, track.title);

    const artists = document.createElement('div');
    artists.className = classes.artist;
    appendArtistLinks(artists, track.artists, classes.link);

    info.append(title, artists);

    const duration = document.createElement('span');
    duration.className = classes.duration;
    duration.textContent = track.duration;

    const actions = document.createElement('div');
    actions.className = classes.actions;

    const favBtn = document.createElement('button');
    favBtn.className = classes.favBtn;
    favBtn.dataset['trackId'] = track.id;
    favBtn.innerHTML = HEART_SVG;
    favBtn.setAttribute('aria-label', 'Add to favorites');
    favBtn.title = 'Add to favorites';
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onToggleFavorite(track.id, favBtn);
    });

    const plBtn = document.createElement('button');
    plBtn.className = classes.plBtn;
    plBtn.innerHTML = PLUS_SVG;
    plBtn.setAttribute('aria-label', 'Add to playlist');
    plBtn.title = 'Add to playlist';
    plBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onTogglePlaylist(e, track.id, plBtn);
    });

    artWrap.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onPlay(track.id, li, e);
    });

    actions.append(favBtn, plBtn);
    li.append(artWrap, info, duration, actions);
    listEl.appendChild(li);
  }
}

export function bindTidalLinkDelegation(listEl: HTMLElement, linkClass: string): void {
  listEl.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const link = target.closest(`.${linkClass}`);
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
  overlayClass: string,
  trackId: string | null,
  state: string,
): void {
  const overlays = container.querySelectorAll<HTMLDivElement>(`.${overlayClass}`);
  for (const ol of overlays) {
    ol.innerHTML = (ol.dataset['trackId'] === trackId && state === 'PLAYING') ? PAUSE_ICON : PLAY_ICON;
  }
}

export function markFavoritedButtons(
  listEl: HTMLUListElement,
  classes: Pick<TrackListClasses, 'favBtn' | 'favNoAnim'>,
  favIds: Set<string>,
): void {
  for (const btn of Array.from(listEl.querySelectorAll<HTMLButtonElement>(`.${classes.favBtn}[data-track-id]`))) {
    const trackId = btn.dataset['trackId']!;
    if (favIds.has(trackId) && !btn.classList.contains('favorited')) {
      setFavoriteButtonState(btn, true, classes.favNoAnim, { animate: false });
    }
  }
}

export function setFavoriteButtonState(
  btn: HTMLButtonElement,
  favorited: boolean,
  noAnimClass: string,
  options: { animate?: boolean } = {},
): void {
  btn.classList.toggle('favorited', favorited);
  btn.classList.toggle(noAnimClass, favorited && options.animate === false);
  btn.setAttribute('aria-label', favorited ? 'Remove from favorites' : 'Add to favorites');
  btn.setAttribute('aria-pressed', String(favorited));
  btn.title = favorited ? 'Remove from favorites' : 'Add to favorites';

  const heartPath = btn.querySelector<SVGPathElement>('svg path');
  if (heartPath) {
    heartPath.style.setProperty('fill', favorited ? 'currentColor' : 'none', 'important');
    heartPath.style.setProperty('stroke', 'currentColor', 'important');
  }
}

async function confirmFavorite(trackId: string): Promise<boolean | null> {
  try {
    const result = (await chrome.runtime.sendMessage({
      type: 'GET_FAVORITES',
      forceRefresh: true,
    })) as FavoritesResponse;
    return new Set(result.trackIds ?? []).has(trackId);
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

export interface ToggleFavoriteOptions {
  errorClass?: string;
  onFeedback?: ActionFeedbackHandler;
}

export async function toggleFavoriteTrack(
  trackId: string,
  btn: HTMLButtonElement,
  noAnimClass: string,
  options: ToggleFavoriteOptions = {},
): Promise<void> {
  const isFavorited = btn.classList.contains('favorited');
  const nextFavorited = !isFavorited;
  const errorClass = options.errorClass ?? 'fav-error';
  const restoreTitle = () => (btn.classList.contains('favorited') ? 'Remove from favorites' : 'Add to favorites');

  const existingTimer = buttonFeedbackTimers.get(btn);
  if (existingTimer !== undefined) {
    clearTimeout(existingTimer);
    buttonFeedbackTimers.delete(btn);
  }
  btn.classList.remove(errorClass);
  btn.disabled = true;
  setFavoriteButtonState(btn, nextFavorited, noAnimClass);

  const rollbackWithFeedback = (rawError: unknown, status?: number) => {
    const friendly = toFriendlyError(rawError, status);
    console.warn('[tidl] Favorite toggle failed:', friendly.diagnostic ?? rawError);
    setFavoriteButtonState(btn, isFavorited, noAnimClass);
    flashButtonFeedback(btn, errorClass, friendly.message, restoreTitle);
    options.onFeedback?.(friendly.message, 'error');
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

export interface PositionPickerOptions {
  margin?: number;
  gap?: number;
}

export function positionFloatingPicker(
  btn: HTMLButtonElement,
  pickerEl: HTMLElement,
  options: PositionPickerOptions = {},
): void {
  const margin = options.margin ?? 8;
  const gap = options.gap ?? 4;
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

export interface PlaylistPickerOptions {
  pickerEl: HTMLElement;
  listEl: HTMLElement;
  classes: Pick<
    TrackListClasses,
    'hidden' | 'plEmpty' | 'plError' | 'pickerAdded' | 'pickerCheck' | 'pickerFilter' | 'pickerEmpty'
  >;
  isActive?: () => boolean;
  positionPicker: (btn: HTMLButtonElement, pickerEl: HTMLElement) => void;
  onFeedback?: ActionFeedbackHandler;
}

export interface PlaylistPickerController {
  open(trackId: string, btn: HTMLButtonElement): Promise<void>;
  close(): void;
  reset(): void;
  isOpen(): boolean;
}

type RefreshPlaylistsResult =
  | { ok: true; playlists: Playlist[] }
  | { ok: false; error: unknown; status?: number };

export function createPlaylistPicker(options: PlaylistPickerOptions): PlaylistPickerController {
  const { pickerEl, listEl, classes, positionPicker, onFeedback } = options;
  let playlists: Playlist[] = [];
  let activeBtn: HTMLButtonElement | null = null;
  let activeTrackId: string | null = null;
  let filterInput: HTMLInputElement | null = null;
  let listenersBound = false;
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
    pickerEl.classList.add(classes.hidden);
    pickerEl.style.visibility = '';
    activeBtn = null;
    activeTrackId = null;
    unbindViewportListeners();
  }

  function reset(): void {
    close();
    playlists = [];
    addedMap.clear();
  }

  function isOpen(): boolean {
    return activeBtn !== null;
  }

  function ensureFilterInput(): HTMLInputElement {
    if (filterInput) return filterInput;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = classes.pickerFilter;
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
      emptyLi.className = classes.pickerEmpty;
      emptyLi.textContent = 'No matching playlists';
      listEl.appendChild(emptyLi);
      return;
    }

    for (const playlist of visible) {
      const alreadyIn = addedMap.get(trackId)?.has(playlist.id) ?? false;
      const li = document.createElement('li');
      if (alreadyIn) {
        li.classList.add(classes.pickerAdded);
        const check = document.createElement('span');
        check.className = classes.pickerCheck;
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
            const friendly = toFriendlyError(result.error, result.status);
            console.warn('[tidl] Add to playlist failed:', friendly.diagnostic ?? result.error);
            flashButtonFeedback(
              btn,
              classes.plError,
              friendly.message,
              () => 'Add to playlist',
              ACTION_FEEDBACK_MS,
              [classes.plEmpty, classes.plError],
            );
            onFeedback?.(friendly.message, 'error');
            btn.disabled = false;
            return;
          }

          if (!addedMap.has(trackId)) addedMap.set(trackId, new Set());
          addedMap.get(trackId)!.add(playlist.id);
          btn.classList.remove(classes.plEmpty, classes.plError);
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
          const friendly = toFriendlyError(err);
          console.warn('[tidl] Add to playlist failed:', friendly.diagnostic ?? err);
          flashButtonFeedback(
            btn,
            classes.plError,
            friendly.message,
            () => 'Add to playlist',
            ACTION_FEEDBACK_MS,
            [classes.plEmpty, classes.plError],
          );
          onFeedback?.(friendly.message, 'error');
          btn.disabled = false;
        }
      });

      listEl.appendChild(li);
    }
  }

  async function refreshPlaylists(): Promise<RefreshPlaylistsResult> {
    try {
      const result = await chrome.runtime.sendMessage({ type: 'GET_PLAYLISTS', forceRefresh: true }) as PlaylistsResponse;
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
    if (options.isActive && !options.isActive()) return;

    if (activeBtn === btn && !pickerEl.classList.contains(classes.hidden)) {
      close();
      return;
    }

    btn.disabled = true;
    const refreshResult = await refreshPlaylists();
    btn.disabled = false;

    if (options.isActive && !options.isActive()) return;

    if (!refreshResult.ok) {
      playlists = [];
      const friendly = toFriendlyError(refreshResult.error, refreshResult.status);
      console.warn('[tidl] Failed to load playlists:', friendly.diagnostic ?? refreshResult.error);
      flashButtonFeedback(
        btn,
        classes.plError,
        friendly.message,
        () => 'Add to playlist',
        ACTION_FEEDBACK_MS,
        [classes.plEmpty, classes.plError],
      );
      onFeedback?.(friendly.message, 'error');
      return;
    }

    playlists = refreshResult.playlists;

    if (!playlists.length) {
      flashButtonFeedback(
        btn,
        classes.plEmpty,
        'No playlists found',
        () => 'Add to playlist',
        EMPTY_PLAYLIST_FLASH_MS,
        [classes.plEmpty, classes.plError],
      );
      onFeedback?.('No playlists found yet.', 'info');
      return;
    }

    activeBtn = btn;
    activeTrackId = trackId;

    if (playlists.length > PLAYLIST_FILTER_THRESHOLD) {
      const input = ensureFilterInput();
      input.value = '';
      input.classList.remove(classes.hidden);
    } else if (filterInput) {
      filterInput.value = '';
      filterInput.classList.add(classes.hidden);
    }

    renderFilteredPlaylists(trackId, btn, '');

    // Reveal invisibly first so positionPicker can measure real rendered dimensions.
    pickerEl.style.visibility = 'hidden';
    pickerEl.classList.remove(classes.hidden);
    positionPicker(btn, pickerEl);
    pickerEl.style.visibility = '';
    bindViewportListeners();
  }

  return { open, close, reset, isOpen };
}

export function getPlaylistName(attributes: Record<string, unknown> | undefined): string {
  return (attributes?.['name'] as string | undefined)
    ?? (attributes?.['title'] as string | undefined)
    ?? 'Untitled Playlist';
}

export function appendArtistLinks(container: HTMLElement, artists: Track['artists'], className: string): void {
  if (!artists.length) {
    container.textContent = 'Unknown Artist';
    return;
  }

  artists.forEach((artist, index) => {
    if (index > 0) container.append(document.createTextNode(', '));
    appendTidalLink(container, className, 'artist', artist.id, artist.name);
  });
}

export function appendTidalLink(
  container: HTMLElement,
  className: string,
  kind: 'track' | 'artist',
  id: string,
  text: string,
): void {
  const encodedId = encodeURIComponent(id);
  const link = document.createElement('a');
  link.className = className;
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
