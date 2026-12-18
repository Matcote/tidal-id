import { CHECK_SVG, HEART_SVG, PAUSE_ICON, PLAY_ICON, PLUS_SVG } from './icons';
import { openTidalLink } from './utils';
import type {
  FavoritesResponse,
  MutationResponse,
  Playlist,
  PlaylistsResponse,
  Track,
} from './types';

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
  plBtn: string;
  plEmpty: string;
  pickerAdded: string;
  pickerCheck: string;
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
  plBtn: 'tidp-btn-pl',
  plEmpty: 'tidp-btn-pl-empty',
  pickerAdded: 'tidp-pl-added',
  pickerCheck: 'tidp-pl-check',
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
  plBtn: 'btn-playlist',
  plEmpty: 'btn-pl-empty',
  pickerAdded: 'pl-added',
  pickerCheck: 'pl-check',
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

export async function toggleFavoriteTrack(
  trackId: string,
  btn: HTMLButtonElement,
  noAnimClass: string,
): Promise<void> {
  const isFavorited = btn.classList.contains('favorited');
  const nextFavorited = !isFavorited;
  btn.disabled = true;
  setFavoriteButtonState(btn, nextFavorited, noAnimClass);

  try {
    if (isFavorited) {
      const result = (await chrome.runtime.sendMessage({ type: 'REMOVE_FAVORITE', trackId })) as MutationResponse;
      if (result?.error && (await confirmFavorite(trackId)) !== false) {
        setFavoriteButtonState(btn, isFavorited, noAnimClass);
      }
    } else {
      const result = (await chrome.runtime.sendMessage({ type: 'ADD_FAVORITE', trackId })) as MutationResponse;
      if (result?.error && (await confirmFavorite(trackId)) !== true) {
        setFavoriteButtonState(btn, isFavorited, noAnimClass);
      }
    }
  } catch {
    setFavoriteButtonState(btn, isFavorited, noAnimClass);
  } finally {
    btn.disabled = false;
  }
}

export interface PlaylistPickerOptions {
  pickerEl: HTMLElement;
  listEl: HTMLElement;
  classes: Pick<TrackListClasses, 'hidden' | 'plEmpty' | 'pickerAdded' | 'pickerCheck'>;
  isActive?: () => boolean;
  positionPicker: (btn: HTMLButtonElement, pickerEl: HTMLElement) => void;
}

export interface PlaylistPickerController {
  open(trackId: string, btn: HTMLButtonElement): Promise<void>;
  close(): void;
  reset(): void;
  isOpen(): boolean;
}

export function createPlaylistPicker(options: PlaylistPickerOptions): PlaylistPickerController {
  const { pickerEl, listEl, classes, positionPicker } = options;
  let playlists: Playlist[] = [];
  let activeBtn: HTMLButtonElement | null = null;
  const addedMap = new Map<string, Set<string>>();

  function close(): void {
    pickerEl.classList.add(classes.hidden);
    activeBtn = null;
  }

  function reset(): void {
    close();
    playlists = [];
    addedMap.clear();
  }

  function isOpen(): boolean {
    return activeBtn !== null;
  }

  async function refreshPlaylists(): Promise<void> {
    const result = await chrome.runtime.sendMessage({ type: 'GET_PLAYLISTS', forceRefresh: true }) as PlaylistsResponse;
    if (!result.data) {
      playlists = [];
      return;
    }

    playlists = result.data.map(p => ({
      id: p.id,
      name: getPlaylistName(p.attributes),
    }));
  }

  async function open(trackId: string, btn: HTMLButtonElement): Promise<void> {
    if (options.isActive && !options.isActive()) return;

    if (activeBtn === btn && !pickerEl.classList.contains(classes.hidden)) {
      close();
      return;
    }

    btn.disabled = true;
    try {
      await refreshPlaylists();
    } catch {
      playlists = [];
    } finally {
      btn.disabled = false;
    }

    if (options.isActive && !options.isActive()) return;

    if (!playlists.length) {
      btn.classList.add(classes.plEmpty);
      setTimeout(() => { btn.classList.remove(classes.plEmpty); }, 2000);
      return;
    }

    activeBtn = btn;
    listEl.innerHTML = '';

    for (const playlist of playlists) {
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
          })) as { error?: string };

          if (result?.error) {
            btn.disabled = false;
            return;
          }

          if (!addedMap.has(trackId)) addedMap.set(trackId, new Set());
          addedMap.get(trackId)!.add(playlist.id);
          btn.innerHTML = CHECK_SVG;
          btn.classList.add('added');
          btn.title = 'Added to playlist';
          setTimeout(() => {
            btn.innerHTML = PLUS_SVG;
            btn.classList.remove('added');
            btn.title = 'Add to playlist';
            btn.disabled = false;
          }, 1500);
        } catch {
          btn.disabled = false;
        }
      });

      listEl.appendChild(li);
    }

    positionPicker(btn, pickerEl);
    pickerEl.classList.remove(classes.hidden);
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
