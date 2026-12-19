import { HEART_SVG, PAUSE_ICON, PLAY_ICON, PLUS_SVG } from './icons';
import { createTidalLink } from './links';
import { setFavorite } from './tidal';
import type { Track } from './tracks';

export interface TrackActions {
  onPlay: (trackId: string, row: HTMLLIElement) => void;
  onFavorite: (trackId: string, btn: HTMLButtonElement) => void;
  onPlaylist: (trackId: string, btn: HTMLButtonElement) => void;
}

export const cssUrl = (url: string | null) => (url ? `url(${JSON.stringify(url)})` : 'none');

// Names and URLs come from the API, so they are only ever set as text and properties.
export function createTrackRow(track: Track, index: number, actions: TrackActions): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'track';
  row.dataset['trackId'] = track.id;
  row.style.setProperty('--i', String(index));
  row.style.setProperty('--row-art', cssUrl(track.artUrl));
  row.innerHTML = `
    <div class="art-wrap" title="Play or pause preview">
      <img class="art" alt="">
      <div class="art-overlay">${PLAY_ICON}</div>
    </div>
    <div class="info"><div class="title"></div><div class="artist"></div></div>
    <span class="duration"></span>
    <button class="icon-button favorite">${HEART_SVG}</button>
    <button class="icon-button playlist" title="Add to playlist" aria-label="Add to playlist">${PLUS_SVG}</button>
  `;
  const find = <T extends HTMLElement>(selector: string) => row.querySelector<T>(selector)!;

  if (track.artUrl) find<HTMLImageElement>('.art').src = track.artUrl;
  find('.title').append(createTidalLink('track', track.id, track.title));
  find('.artist').append(...(track.artists.length
    ? track.artists.flatMap(({ id, name }, i) => [...(i ? [', '] : []), createTidalLink('artist', id, name)])
    : ['Unknown Artist']));
  find('.duration').textContent = track.duration;

  const favoriteBtn = find<HTMLButtonElement>('.favorite');
  const playlistBtn = find<HTMLButtonElement>('.playlist');
  showFavorited(favoriteBtn, false);
  favoriteBtn.addEventListener('click', () => actions.onFavorite(track.id, favoriteBtn));
  playlistBtn.addEventListener('click', () => actions.onPlaylist(track.id, playlistBtn));
  find('.art-wrap').addEventListener('click', () => actions.onPlay(track.id, row));
  return row;
}

export function showPlaying(list: HTMLElement, playingId: string | null): void {
  for (const row of list.querySelectorAll<HTMLElement>('.track')) {
    row.querySelector('.art-overlay')!.innerHTML = row.dataset['trackId'] === playingId ? PAUSE_ICON : PLAY_ICON;
  }
}

export function showFavorites(list: HTMLElement, favorites: string[]): void {
  const ids = new Set(favorites);
  for (const row of list.querySelectorAll<HTMLElement>('.track')) {
    if (ids.has(row.dataset['trackId']!)) showFavorited(row.querySelector<HTMLButtonElement>('.favorite')!, true);
  }
}

function showFavorited(btn: HTMLButtonElement, favorited: boolean): void {
  btn.title = favorited ? 'Remove from favorites' : 'Add to favorites';
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-pressed', String(favorited));
}

/** Flips the heart right away, and back again if Tidal doesn't accept the change. */
export async function toggleFavorite(
  trackId: string, btn: HTMLButtonElement, onError: (err: unknown) => void,
): Promise<void> {
  const favorited = btn.getAttribute('aria-pressed') !== 'true';
  showFavorited(btn, favorited);
  btn.classList.toggle('pop', favorited);
  btn.disabled = true;
  try {
    await setFavorite(trackId, favorited);
  } catch (err) {
    showFavorited(btn, !favorited);
    onError(err);
  } finally {
    btn.disabled = false;
  }
}
