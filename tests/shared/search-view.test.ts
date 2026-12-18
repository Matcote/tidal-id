/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises, makeSearchResponse } from '../setup/fixtures';

vi.mock('@tidal-music/player', () => import('../setup/player-mock'));

import { MAX_QUERY_LENGTH } from '../../src/shared/constants';
import { createSearchView } from '../../src/shared/search-view';
import type { SearchView } from '../../src/shared/search-view';
import type { SearchResponse } from '../../src/shared/types';

const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
const STATES = ['loading', 'results', 'empty', 'error'];

let root: HTMLElement;
let view: SearchView;
let onSearch: ReturnType<typeof vi.fn<(query: string) => void>>;

const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const isHidden = (selector: string) => find(selector).classList.contains('tidp-hidden');
const visibleStates = () => STATES.filter((state) => !isHidden(`.tidp-${state}`));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function respond(handlers: Record<string, unknown>): void {
  sendMock.mockImplementation((msg: { type: string; query?: string }) => {
    const handler = handlers[msg.type];
    return Promise.resolve(typeof handler === 'function' ? handler(msg) : handler ?? {});
  });
}

function typeQuery(value: string): void {
  find<HTMLInputElement>('.tidp-query').value = value;
  find('.tidp-query').dispatchEvent(new Event('input'));
}

function pressEnter(): void {
  find('.tidp-query').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
  onSearch = vi.fn();
  view = createSearchView({ root, logoHtml: '<b class="logo">tIDl</b>', onSearch });
});

afterEach(() => {
  view.destroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('searching', () => {
  it('starts on the loading state with a labelled search box', () => {
    expect(visibleStates()).toEqual(['loading']);
    expect(find('.logo').textContent).toBe('tIDl');
    expect(find<HTMLInputElement>('.tidp-query').placeholder).toBeTruthy();
    expect(find('.tidp-query').getAttribute('aria-label')).toBeTruthy();
    expect(find<HTMLInputElement>('.tidp-query').maxLength).toBe(MAX_QUERY_LENGTH);
  });

  it('opens with a trimmed query, reports it, and shows tracks', async () => {
    respond({ SEARCH: makeSearchResponse('t1', 'Teardrop'), GET_FAVORITES: { trackIds: ['t1'] } });
    await view.open('  Massive Attack ');
    await flushPromises();

    expect(sendMock).toHaveBeenCalledWith({ type: 'SEARCH', query: 'Massive Attack' });
    expect(onSearch).toHaveBeenCalledWith('Massive Attack');
    expect(visibleStates()).toEqual(['results']);
    expect(find('.tidp-results').textContent).toContain('Teardrop');
    expect(find('.tidp-btn-fav').classList.contains('favorited')).toBe(true);
  });

  it.each(['', 'a', 'x'.repeat(MAX_QUERY_LENGTH + 1)])('rejects an invalid opening query without searching', async (query) => {
    await view.open(query);
    expect(visibleStates()).toEqual(['error']);
    expect(isHidden('.tidp-btn-retry')).toBe(true);
    expect(onSearch).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('shows the empty state when nothing matches', async () => {
    respond({ SEARCH: { data: [], included: [] } });
    await view.open('zzzz');
    expect(visibleStates()).toEqual(['empty']);
    expect(find('.tidp-empty').textContent).toBe('No tracks found.');
  });

  it('covers current results while searching again, but not the first loading state', async () => {
    const second = deferred<SearchResponse>();
    respond({ SEARCH: makeSearchResponse('t1', 'First') });
    const first = view.open('first');
    expect(isHidden('.tidp-body-overlay')).toBe(true);
    await first;

    respond({ SEARCH: () => second.promise });
    typeQuery('second');
    pressEnter();
    expect(visibleStates()).toEqual(['results']);
    expect(isHidden('.tidp-body-overlay')).toBe(false);

    second.resolve(makeSearchResponse('t2', 'Second'));
    await flushPromises();
    expect(isHidden('.tidp-body-overlay')).toBe(true);
    expect(find('.tidp-results').textContent).toContain('Second');
  });

  it('debounces typing, and Enter searches at once without a duplicate', async () => {
    respond({ SEARCH: makeSearchResponse('t1', 'Roygbiv') });
    typeQuery('Boards');
    await vi.advanceTimersByTimeAsync(499);
    expect(onSearch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onSearch).toHaveBeenCalledExactlyOnceWith('Boards');

    onSearch.mockClear();
    typeQuery('Boards of Canada');
    pressEnter();
    await vi.advanceTimersByTimeAsync(600);
    expect(onSearch).toHaveBeenCalledExactlyOnceWith('Boards of Canada');
  });

  it('clears results below 2 characters and ignores the search in flight', async () => {
    const pending = deferred<SearchResponse>();
    respond({ SEARCH: () => pending.promise });
    void view.open('Burial');
    typeQuery('a');
    expect(visibleStates()).toEqual(['empty']);
    expect(find('.tidp-empty').textContent).toContain('at least 2 characters');

    pending.resolve(makeSearchResponse('t1', 'Archangel'));
    await flushPromises();
    expect(visibleStates()).toEqual(['empty']);
  });

  it('ignores stale search and favorites responses', async () => {
    const searches = [deferred<SearchResponse>(), deferred<SearchResponse>(), deferred<SearchResponse>()];
    const favorites = [deferred<{ trackIds: string[] }>(), deferred<{ trackIds: string[] }>()];
    let searchCalls = 0;
    let favoriteCalls = 0;
    respond({
      SEARCH: () => searches[searchCalls++]!.promise,
      GET_FAVORITES: () => favorites[favoriteCalls++]!.promise,
    });

    void view.open('first');
    void view.open('second');
    searches[1]!.resolve(makeSearchResponse('t1', 'New Track'));
    await flushPromises();
    searches[0]!.resolve(makeSearchResponse('t0', 'Old Track'));
    await flushPromises();
    expect(find('.tidp-results').textContent).toContain('New Track');
    expect(find('.tidp-results').textContent).not.toContain('Old Track');

    // Favorites for the second search arrive after the third has rendered the same track
    void view.open('third');
    searches[2]!.resolve(makeSearchResponse('t1', 'Third Track'));
    await flushPromises();
    favorites[0]!.resolve({ trackIds: ['t1'] });
    await flushPromises();
    expect(find('.tidp-btn-fav').classList.contains('favorited')).toBe(false);
  });
});

describe('errors', () => {
  it('offers Settings for auth errors', async () => {
    respond({ SEARCH: { error: 'Not authenticated' } });
    await view.open('Burial');
    expect(visibleStates()).toEqual(['error']);
    expect(find('.tidp-error-message').textContent).toContain('Settings');
    expect(isHidden('.tidp-btn-settings')).toBe(false);
    expect(isHidden('.tidp-btn-retry')).toBe(true);

    find('.tidp-btn-settings').click();
    expect(sendMock).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS' });
  });

  it('offers Retry for transient errors and recovers', async () => {
    respond({ SEARCH: { error: 'API error 503', status: 503 } });
    await view.open('Portishead');
    expect(isHidden('.tidp-btn-settings')).toBe(true);
    expect(isHidden('.tidp-btn-retry')).toBe(false);

    respond({ SEARCH: makeSearchResponse('t1', 'Glory Box') });
    find('.tidp-btn-retry').click();
    await flushPromises();
    expect(visibleStates()).toEqual(['results']);
    expect(find('.tidp-results').textContent).toContain('Glory Box');
  });

  it('shows an error when the background cannot be reached', async () => {
    sendMock.mockRejectedValue(new Error('Extension context invalidated'));
    await view.open('Burial');
    expect(visibleStates()).toEqual(['error']);
  });
});

describe('playlist picker', () => {
  beforeEach(async () => {
    respond({
      SEARCH: makeSearchResponse('t1', 'Teardrop'),
      GET_PLAYLISTS: { data: [{ id: 'p1', type: 'playlists', attributes: { name: 'Mix' } }] },
    });
    await view.open('Massive Attack');
    expect(document.querySelector('.tidp-pl-picker')).toBeNull();
    find('.tidp-btn-pl').click();
    await flushPromises();
  });

  it('counts as part of the view although it is mounted outside the root', () => {
    const item = document.querySelector('.tidp-pl-picker li')!;
    expect(view.isPickerOpen()).toBe(true);
    expect(root.contains(item)).toBe(false);
    expect(view.contains(item)).toBe(true);
    expect(view.contains(document.body)).toBe(false);
  });

  it('closes on a click elsewhere in the view', () => {
    find('.tidp-header').click();
    expect(view.isPickerOpen()).toBe(false);
  });

  it('closes when a new search starts', () => {
    void view.open('Portishead');
    expect(view.isPickerOpen()).toBe(false);
  });

  it('is removed when the view is destroyed', () => {
    view.destroy();
    expect(document.querySelector('.tidp-pl-picker')).toBeNull();
  });
});

describe('destroy', () => {
  it('ignores a search still in flight and cancels a pending one', async () => {
    const pending = deferred<SearchResponse>();
    respond({ SEARCH: () => pending.promise });
    void view.open('Burial');
    typeQuery('Burial Untrue');
    view.destroy();

    pending.resolve(makeSearchResponse('t1', 'Archangel'));
    await vi.advanceTimersByTimeAsync(600);
    expect(find('.tidp-results').textContent).toBe('');
    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});
