import { CHECK_SVG, PLUS_SVG } from './icons';
import { addToPlaylist, getPlaylists } from './tidal';
import type { Playlist } from './tidal';

// Missing from TypeScript's DOM types
type PopoverElement = HTMLElement & { showPopover(options: { source: HTMLElement }): void };

const FILTER_THRESHOLD = 8;
const ADDED_FLASH_MS = 1500;

/** Drives the #picker popover. The browser handles its stacking, position and dismissal. */
export function createPlaylistPicker(
  picker: HTMLElement,
  { onEmpty, onError }: { onEmpty: () => void; onError: (err: unknown) => void },
) {
  const filter = picker.querySelector<HTMLInputElement>('.picker-filter')!;
  const list = picker.querySelector<HTMLUListElement>('.picker-list')!;
  const added = new Set<string>(); // "trackId:playlistId"
  let playlists: Playlist[] = [];
  let trackId = '';
  let button: HTMLButtonElement | null = null;

  const isOpen = () => picker.matches(':popover-open');

  function render(): void {
    const needle = filter.value.trim().toLowerCase();
    const rows = playlists.filter(({ name }) => name.toLowerCase().includes(needle)).map((playlist) => {
      const row = document.createElement('li');
      row.textContent = playlist.name;
      row.classList.toggle('added', added.has(`${trackId}:${playlist.id}`));
      row.addEventListener('click', () => void add(playlist.id));
      return row;
    });
    list.replaceChildren(...rows);
  }

  async function add(playlistId: string): Promise<void> {
    const btn = button!;
    const key = `${trackId}:${playlistId}`;
    picker.hidePopover();
    btn.disabled = true;
    try {
      await addToPlaylist(trackId, playlistId);
    } catch (err) {
      btn.disabled = false;
      onError(err);
      return;
    }
    added.add(key);
    btn.innerHTML = CHECK_SVG;
    btn.classList.add('added');
    setTimeout(() => {
      btn.innerHTML = PLUS_SVG;
      btn.classList.remove('added');
      btn.disabled = false;
    }, ADDED_FLASH_MS);
  }

  async function toggle(forTrackId: string, btn: HTMLButtonElement): Promise<void> {
    const wasOpenHere = isOpen() && button === btn;
    picker.hidePopover();
    if (wasOpenHere) return;

    btn.disabled = true;
    try {
      playlists = await getPlaylists();
    } catch (err) {
      onError(err);
      return;
    } finally {
      btn.disabled = false;
    }
    if (!btn.isConnected) return; // A new search replaced the row
    if (!playlists.length) {
      onEmpty();
      return;
    }

    trackId = forTrackId;
    button = btn;
    filter.hidden = playlists.length <= FILTER_THRESHOLD;
    filter.value = '';
    render();
    // Makes the button part of the popover, so clicking it again reaches toggle() while still open.
    btn.popoverTargetElement = picker;
    btn.popoverTargetAction = 'hide';
    picker.hidePopover(); // Another row's request may have opened it meanwhile
    (picker as PopoverElement).showPopover({ source: btn });
  }

  filter.addEventListener('input', render);

  return { toggle, isOpen, close: () => picker.hidePopover() };
}
