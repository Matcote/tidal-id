/**
 * @vitest-environment jsdom
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../setup/popover';
import { deferred, flushPromises } from '../setup/promises';
import type { Track } from '../../src/search/tracks';

const tidal = {
  search: vi.fn(), getFavorites: vi.fn(), setFavorite: vi.fn(), getPlaylists: vi.fn(), addToPlaylist: vi.fn(),
};
const play = vi.fn();
let reportPlaying: (trackId: string | null) => void;

vi.mock('../../src/shared/auth', () => ({ initAuth: vi.fn(), credentialsProvider: {} }));
vi.mock('../../src/search/tidal', async (importOriginal) => ({ ...await importOriginal<object>(), ...tidal }));
vi.mock('../../src/search/player', () => ({
  createPlayer: (onChange: typeof reportPlaying) => {
    reportPlaying = onChange;
    return { play, stop: vi.fn() };
  },
}));

const html = fs.readFileSync('search/search.html', 'utf8');
const track = (id: string, overrides: Partial<Track> = {}): Track =>
  ({ id, title: `Track ${id}`, artists: [{ id: 'ar1', name: 'Artist' }], duration: '3:00', artUrl: null, ...overrides });
const apiError = async (status: number) => new (await import('../../src/search/tidal')).TidalError('API error', status);

const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const isVisible = (id: string) => !find(`#${id}`).hidden;
const visibleState = () => ['loading', 'results', 'message'].filter(isVisible);
const isPickerOpen = () => find('#picker').matches(':popover-open');
const toast = () => (isVisible('toast') ? find('#toast').textContent : null);

// The page runs on import, so each test loads a fresh copy into fresh markup.
let documentListeners: [string, EventListener][] = [];
async function openPage(query: string): Promise<void> {
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)![1]!;
  history.replaceState(null, '', `?q=${encodeURIComponent(query)}`);
  vi.resetModules();
  const spy = vi.spyOn(document, 'addEventListener');
  await import('../../src/search/search');
  documentListeners = spy.mock.calls.map(([type, listener]) => [type, listener as EventListener]);
  spy.mockRestore();
  await flushPromises();
}
function type(value: string): void {
  find<HTMLInputElement>('#query').value = value;
  find('#query').dispatchEvent(new Event('input'));
}
const press = (key: string, target: EventTarget = document) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const mock of Object.values(tidal)) mock.mockReset().mockResolvedValue(undefined);
  tidal.search.mockResolvedValue([track('t1')]);
  tidal.getFavorites.mockResolvedValue([]);
  play.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  for (const [name, listener] of documentListeners) document.removeEventListener(name, listener);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('searching', () => {
  it('searches for the query it was opened with', async () => {
    tidal.search.mockResolvedValue([track('t1'), track('t2')]);
    tidal.getFavorites.mockResolvedValue(['t2']);
    await openPage('  Massive Attack & more ');
    expect(tidal.search).toHaveBeenCalledExactlyOnceWith('Massive Attack & more');
    expect(visibleState()).toEqual(['results']);
    expect([...document.querySelectorAll('.favorite')].map((btn) => btn.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it.each(['', 'a', 'x'.repeat(257)])('asks for a usable query instead of searching', async (query) => {
    await openPage(query);
    expect(tidal.search).not.toHaveBeenCalled();
    expect(find('#message-text').textContent).toContain('2–256 characters');
    expect(isVisible('retry')).toBe(false);
  });

  it('says when nothing matches', async () => {
    tidal.search.mockResolvedValue([]);
    await openPage('zzzz');
    expect(visibleState()).toEqual(['message']);
    expect(find('#message-text').textContent).toBe('No tracks found.');
  });

  it('shows the loading state first, and covers the results when searching again', async () => {
    const searches = [deferred<Track[]>(), deferred<Track[]>()];
    tidal.search.mockReturnValueOnce(searches[0]!.promise).mockReturnValueOnce(searches[1]!.promise);
    await openPage('first');
    expect(visibleState()).toEqual(['loading']);
    expect(isVisible('overlay')).toBe(false);
    searches[0]!.resolve([track('t1')]);
    await flushPromises();

    type('second');
    press('Enter', find('#query'));
    expect(visibleState()).toEqual(['results']);
    expect(isVisible('overlay')).toBe(true);
    searches[1]!.resolve([track('t2')]);
    await flushPromises();
    expect(isVisible('overlay')).toBe(false);
    expect(find('#results').textContent).toContain('Track t2');
  });

  it('waits for typing to pause, and Enter searches once right away', async () => {
    await openPage('first');
    tidal.search.mockClear();
    type('Boards');
    await vi.advanceTimersByTimeAsync(499);
    expect(tidal.search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(tidal.search).toHaveBeenCalledExactlyOnceWith('Boards');

    tidal.search.mockClear();
    type('Boards of Canada');
    press('Enter', find('#query'));
    await vi.advanceTimersByTimeAsync(600);
    expect(tidal.search).toHaveBeenCalledExactlyOnceWith('Boards of Canada');
  });

  it('ignores responses to older searches', async () => {
    const searches = [deferred<Track[]>(), deferred<Track[]>()];
    const favorites = deferred<string[]>();
    tidal.search.mockReturnValueOnce(searches[0]!.promise).mockReturnValueOnce(searches[1]!.promise);
    tidal.getFavorites.mockReturnValueOnce(favorites.promise);
    await openPage('first');
    type('second');
    press('Enter', find('#query'));
    searches[1]!.resolve([track('new')]);
    await flushPromises();
    searches[0]!.resolve([track('old')]);
    await flushPromises();
    expect(find('#results').textContent).toContain('Track new');
    expect(find('#results').textContent).not.toContain('Track old');

    type('a'); // Too short, which also counts as a newer search
    favorites.resolve(['new']);
    await flushPromises();
    expect(visibleState()).toEqual(['message']);
    expect(find('.favorite').getAttribute('aria-pressed')).toBe('false');
  });

  it('offers Retry for an outage and recovers', async () => {
    tidal.search.mockRejectedValueOnce(await apiError(503));
    await openPage('Portishead');
    expect([isVisible('retry'), isVisible('settings')]).toEqual([true, false]);
    find('#retry').click();
    await flushPromises();
    expect(visibleState()).toEqual(['results']);
  });

  it('offers Settings when the session expired', async () => {
    tidal.search.mockRejectedValueOnce(await apiError(401));
    await openPage('Portishead');
    expect([isVisible('retry'), isVisible('settings')]).toEqual([false, true]);
    find('#settings').click();
    expect(chrome.runtime.openOptionsPage).toHaveBeenCalledOnce();
  });

  it('never creates HTML from API data', async () => {
    const evil = '"><img src=x onerror=alert(1)>';
    tidal.search.mockResolvedValue([track(evil, { title: evil, artists: [{ id: evil, name: evil }], duration: evil, artUrl: `https://img/${evil}` })]);
    await openPage('evil');
    expect(document.querySelectorAll('#results img')).toHaveLength(1); // The artwork
    expect(find('.title').textContent).toBe(evil);
    expect(find('.artist').textContent).toBe(evil);
  });
});

describe('favorites', () => {
  it('flips the heart right away and sends the change', async () => {
    const saved = deferred<void>();
    tidal.setFavorite.mockReturnValueOnce(saved.promise);
    await openPage('query');
    const btn = find<HTMLButtonElement>('.favorite');
    btn.click();
    expect(tidal.setFavorite).toHaveBeenCalledWith('t1', true);
    expect([btn.getAttribute('aria-pressed'), btn.title, btn.disabled]).toEqual(['true', 'Remove from favorites', true]);
    saved.resolve();
    await flushPromises();
    expect(btn.disabled).toBe(false);

    btn.click();
    expect(tidal.setFavorite).toHaveBeenLastCalledWith('t1', false);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });

  it('flips it back and explains when the change fails', async () => {
    tidal.setFavorite.mockRejectedValueOnce(await apiError(500));
    await openPage('query');
    const btn = find<HTMLButtonElement>('.favorite');
    btn.click();
    await flushPromises();
    expect([btn.getAttribute('aria-pressed'), btn.disabled]).toEqual(['false', false]);
    expect(toast()).toContain('Tidal is having trouble');
    await vi.advanceTimersByTimeAsync(3000);
    expect(toast()).toBeNull();
  });
});

describe('playlist picker', () => {
  const playlists = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Playlist ${i}` }));
  const rows = () => [...document.querySelectorAll<HTMLElement>('.picker-list li')];
  async function openPicker(count = 2): Promise<HTMLButtonElement> {
    tidal.getPlaylists.mockResolvedValue(playlists(count));
    await openPage('query');
    const btn = find<HTMLButtonElement>('.playlist');
    btn.click();
    await flushPromises();
    return btn;
  }

  it('opens, and closes when the button is clicked again', async () => {
    const btn = await openPicker();
    expect(isPickerOpen()).toBe(true);
    expect(rows().map((row) => row.textContent)).toEqual(['Playlist 0', 'Playlist 1']);
    btn.click();
    await flushPromises();
    expect(isPickerOpen()).toBe(false);
    expect(tidal.getPlaylists).toHaveBeenCalledTimes(1);
  });

  it('adds the track, confirms, and remembers it', async () => {
    const btn = await openPicker();
    rows()[1]!.click();
    await flushPromises();
    expect(tidal.addToPlaylist).toHaveBeenCalledWith('t1', 'p1');
    expect(isPickerOpen()).toBe(false);
    expect(btn.classList.contains('added')).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect([btn.classList.contains('added'), btn.disabled]).toEqual([false, false]);

    btn.click();
    await flushPromises();
    expect(rows().map((row) => row.classList.contains('added'))).toEqual([false, true]);
  });

  it('explains a failed add', async () => {
    tidal.addToPlaylist.mockRejectedValueOnce(await apiError(403));
    const btn = await openPicker();
    rows()[0]!.click();
    await flushPromises();
    expect(toast()).toContain('Settings');
    expect([btn.classList.contains('added'), btn.disabled]).toEqual([false, false]);
  });

  it('explains when playlists fail to load, and when there are none', async () => {
    const btn = await openPicker(0);
    expect(isPickerOpen()).toBe(false);
    expect(toast()).toBe('No playlists found yet.');
    tidal.getPlaylists.mockRejectedValueOnce(await apiError(503));
    btn.click();
    await flushPromises();
    expect(toast()).toContain('Tidal is having trouble');
    expect(btn.disabled).toBe(false);
  });

  it('only offers a filter for more than 8 playlists', async () => {
    await openPicker(8);
    expect(find('.picker-filter').hidden).toBe(true);
    await openPicker(9);
    const filter = find<HTMLInputElement>('.picker-filter');
    expect(filter.hidden).toBe(false);
    filter.value = 'LIST 7';
    filter.dispatchEvent(new Event('input'));
    expect(rows().map((row) => row.textContent)).toEqual(['Playlist 7']);
  });

  it('closes when a new search starts, and stays closed if it was still loading', async () => {
    const btn = await openPicker();
    press('Enter', find('#query'));
    expect(isPickerOpen()).toBe(false);
    await flushPromises();
    expect(btn.isConnected).toBe(false);

    const loading = deferred<unknown>();
    tidal.getPlaylists.mockReturnValueOnce(loading.promise);
    find('.playlist').click();
    press('Enter', find('#query'));
    await flushPromises();
    loading.resolve(playlists(2));
    await flushPromises();
    expect(isPickerOpen()).toBe(false);
  });

  it('gets Escape before the page does', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    await openPicker();
    press('Escape');
    expect(close).not.toHaveBeenCalled();
  });
});

describe('playback', () => {
  it('plays from the artwork and shows which track is playing', async () => {
    tidal.search.mockResolvedValue([track('t1'), track('t2')]);
    await openPage('query');
    const icon = (n: number) => document.querySelectorAll('.art-overlay')[n]!.innerHTML;
    const playIcon = icon(0);
    document.querySelectorAll<HTMLElement>('.art-wrap')[1]!.click();
    await vi.waitFor(() => expect(play).toHaveBeenCalledWith('t2', document.querySelectorAll('.track')[1]));
    reportPlaying('t2');
    expect([icon(0) === playIcon, icon(1) === playIcon]).toEqual([true, false]);
    reportPlaying(null);
    expect(icon(1)).toBe(playIcon);
  });
});

describe('closing', () => {
  it.each([['Escape', () => press('Escape')], ['the close button', () => find('#close').click()]])(
    'closes its window with %s', async (_name, act) => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      await openPage('query');
      act();
      expect(close).toHaveBeenCalledOnce();
    },
  );

  it('asks the content script to close it when framed', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    const postMessage = vi.fn();
    vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
    await openPage('query');
    find('#close').click();
    expect(postMessage).toHaveBeenCalledWith('tidl-close-panel', '*');
    expect(close).not.toHaveBeenCalled();
  });
});
