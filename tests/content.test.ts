/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock @tidal-music/player to prevent SDK side effects (localStorage, network requests)
vi.mock('@tidal-music/player', () => ({
  bootstrap: vi.fn(),
  setCredentialsProvider: vi.fn(),
  setEventSender: vi.fn(),
  load: vi.fn().mockResolvedValue(undefined),
  play: vi.fn().mockResolvedValue(undefined),
  pause: vi.fn(),
  seek: vi.fn().mockResolvedValue(undefined),
  reset: vi.fn().mockResolvedValue(undefined),
  events: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
  getAssetPosition: vi.fn().mockReturnValue(0),
  getPlaybackState: vi.fn().mockReturnValue('IDLE'),
}));

import { toggleFavoriteInline, togglePlaylistPickerInline, isEditableTarget, renderTracks } from '../src/content';
import { MAX_QUERY_LENGTH } from '../src/shared/constants';
import type { SearchResponse } from '../src/shared/types';

const plPickerMountedAtLoad = document.documentElement.querySelector('.tidp-pl-picker') !== null;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function mockSelection(text: string): void {
  const rect = {
    left: 100,
    right: 220,
    top: 100,
    bottom: 120,
    width: 120,
    height: 20,
    x: 100,
    y: 100,
    toJSON: () => {},
  } as DOMRect;
  const range = { getBoundingClientRect: () => rect } as unknown as Range;
  vi.spyOn(window, 'getSelection').mockReturnValue({
    toString: () => text,
    getRangeAt: () => range,
  } as unknown as Selection);
}

function makeSearchResponse(trackId: string, title: string): SearchResponse {
  return {
    data: {
      id: `search-${trackId}`,
      type: 'searchResults',
      relationships: {
        tracks: { data: [{ id: trackId, type: 'tracks' }] },
      },
    },
    included: [
      {
        id: trackId,
        type: 'tracks',
        attributes: { title, duration: 'PT3M0S' },
        relationships: { artists: { data: [] }, albums: { data: [] } },
      },
    ],
  };
}

function triggerSelection(text: string, detail = 2): void {
  mockSelection(text);
  document.dispatchEvent(new MouseEvent('mousedown', { detail, clientX: 10, clientY: 10, bubbles: true }));
  document.dispatchEvent(new MouseEvent('mouseup', { detail, clientX: 10, clientY: 10, bubbles: true }));
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// panelPlaylists and tidalPanel are module-level in content.ts.
// We test the exported functions directly, providing a panel fixture.

function makePanel(): HTMLDivElement {
  const panel = document.createElement('div');
  panel.id = 'tidl-panel';
  panel.innerHTML = `
    <div class="tidp-inner">
      <div class="tidp-pl-picker tidp-hidden">
        <ul class="tidp-pl-list"></ul>
      </div>
    </div>
  `;
  document.body.appendChild(panel);
  return panel;
}

function makeButton(): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.innerHTML = '<svg><path></path></svg>';
  document.body.appendChild(btn);
  return btn;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.querySelector('.tidp-pl-picker')?.remove();
  vi.useRealTimers();
});

afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('toggleFavoriteInline', () => {
  it('immediately disables button on click', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    const p = toggleFavoriteInline('track-1', btn);
    expect(btn.disabled).toBe(true);
    await p;
  });

  it('adds favorited class on success', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavoriteInline('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.getAttribute('aria-label')).toBe('Remove from favorites');
  });

  it('re-enables button on error', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ error: 'Not authenticated' });
    const btn = makeButton();
    await toggleFavoriteInline('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });

  it('keeps heart filled when add reports error but refreshed favorites includes track', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockResolvedValueOnce({ trackIds: ['track-1'] });
    const btn = makeButton();
    await toggleFavoriteInline('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.querySelector('path')?.style.getPropertyValue('fill')).toBe('currentcolor');
    expect(btn.disabled).toBe(false);
  });

  it('sends REMOVE_FAVORITE and removes favorited class on second call', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavoriteInline('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockClear();
    await toggleFavoriteInline('track-1', btn);
    expect(sendMock).toHaveBeenCalledWith({ type: 'REMOVE_FAVORITE', trackId: 'track-1' });
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Add to favorites');
  });

  it('re-enables button when favorite verification fails', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockRejectedValueOnce(new Error('message channel closed'));
    const btn = makeButton();
    await toggleFavoriteInline('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });
});

describe('isEditableTarget', () => {
  it('returns false for null', () => {
    expect(isEditableTarget(null)).toBe(false);
  });
  it('returns true for input', () => {
    expect(isEditableTarget(document.createElement('input'))).toBe(true);
  });
  it('returns true for textarea', () => {
    expect(isEditableTarget(document.createElement('textarea'))).toBe(true);
  });
  it('returns true for select', () => {
    expect(isEditableTarget(document.createElement('select'))).toBe(true);
  });
  it('returns true for contenteditable element', () => {
    const div = document.createElement('div');
    div.contentEditable = 'true';
    expect(isEditableTarget(div)).toBe(true);
  });
  it('returns true for child node when isContentEditable is true', () => {
    const host = document.createElement('div');
    host.contentEditable = 'true';
    const child = document.createElement('span');
    Object.defineProperty(child, 'isContentEditable', { value: true, configurable: true });
    host.appendChild(child);
    expect(isEditableTarget(child)).toBe(true);
  });
  it('returns false when isContentEditable is explicitly false inside contenteditable parent', () => {
    const host = document.createElement('div');
    host.contentEditable = 'true';
    const child = document.createElement('span');
    Object.defineProperty(child, 'isContentEditable', { value: false, configurable: true });
    host.appendChild(child);
    expect(isEditableTarget(child)).toBe(false);
  });
  it('returns false for a normal div', () => {
    expect(isEditableTarget(document.createElement('div'))).toBe(false);
  });
  it('returns false for a paragraph', () => {
    expect(isEditableTarget(document.createElement('p'))).toBe(false);
  });
});

describe('togglePlaylistPickerInline — no panel', () => {
  it('does nothing when tidalPanel is null', () => {
    // No panel appended — togglePlaylistPickerInline returns early
    const btn = makeButton();
    const e = new MouseEvent('click');
    togglePlaylistPickerInline(e, 'track-1', btn);
    // No throw, no side effects — button innerHTML unchanged
    expect(btn.querySelector('svg')).not.toBeNull();
  });
});

describe('renderTracks security', () => {
  it('renders API-provided names and ids without creating HTML from them', () => {
    const list = document.createElement('ul');
    document.body.appendChild(list);

    renderTracks([
      {
        id: '123"><img src=x onerror=alert(1)>',
        title: 'Track <img src=x onerror=alert(1)>',
        artists: [{ id: 'artist"><svg onload=alert(1)>', name: 'Artist <script>alert(1)</script>' }],
        duration: '1:23',
        artUrl: 'javascript:alert(1)',
      },
    ], list);

    expect(list.querySelector('script')).toBeNull();
    expect(list.querySelector('img[src="x"]')).toBeNull();
    expect(list.textContent).toContain('Track <img src=x onerror=alert(1)>');
    expect(list.textContent).toContain('Artist <script>alert(1)</script>');

    const trackLink = list.querySelector<HTMLAnchorElement>('.tidp-title .tidp-link')!;
    expect(trackLink.dataset['webUrl']).toBe(
      'https://tidal.com/track/123%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
    );
    expect(list.querySelector<HTMLImageElement>('.tidp-art')!.src).toContain('data:image/svg+xml');
  });
});

describe('lazy-mounted playlist picker', () => {
  it('does not append plPicker to documentElement at script load', () => {
    expect(plPickerMountedAtLoad).toBe(false);
  });
});

describe('selection popup timer and length handling', () => {
  it('cancels pending double-click popup timer on mousedown', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('Daft Punk', 2);
    // Click elsewhere before the 200ms double-click delay expires
    document.dispatchEvent(new MouseEvent('mousedown', { detail: 1, clientX: 50, clientY: 50, bubbles: true }));

    await vi.advanceTimersByTimeAsync(250);
    expect(document.getElementById('tidl-popup')).toBeNull();
  });

  it('cancels pending double-click popup timer on Escape', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('Daft Punk', 2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    await vi.advanceTimersByTimeAsync(250);
    expect(document.getElementById('tidl-popup')).toBeNull();
  });

  it('suppresses popup for selections exceeding MAX_QUERY_LENGTH', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('a'.repeat(MAX_QUERY_LENGTH + 1), 3);
    await vi.advanceTimersByTimeAsync(10);

    expect(document.getElementById('tidl-popup')).toBeNull();
  });

  it('shows popup for selections at exactly MAX_QUERY_LENGTH', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('a'.repeat(MAX_QUERY_LENGTH), 3);
    await vi.advanceTimersByTimeAsync(10);

    expect(document.getElementById('tidl-popup')).not.toBeNull();
  });
});

describe('search panel listeners and race conditions', () => {
  it('removes tidl-playback-state listener when panel closes', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return Promise.resolve({ data: [], included: [] });
      return Promise.resolve({ trackIds: [] });
    });

    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    triggerSelection('Radiohead', 3);
    await vi.advanceTimersByTimeAsync(10);
    document.getElementById('tidl-popup')!.click();
    await flushPromises();

    const added = addSpy.mock.calls.find(([type]) => type === 'tidl-playback-state')?.[1];
    expect(added).toBeDefined();

    document.querySelector<HTMLButtonElement>('.tidp-close')!.click();
    expect(removeSpy).toHaveBeenCalledWith('tidl-playback-state', added);
  });

  it('ignores stale SEARCH and GET_FAVORITES responses from superseded queries', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    const search1 = deferred<SearchResponse>();
    const search2 = deferred<SearchResponse>();
    const fav1 = deferred<{ trackIds: string[] }>();
    const fav2 = deferred<{ trackIds: string[] }>();

    let searchCalls = 0;
    let favCalls = 0;
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return ++searchCalls === 1 ? search1.promise : search2.promise;
      if (msg.type === 'GET_FAVORITES') return ++favCalls === 1 ? fav1.promise : fav2.promise;
      return Promise.resolve({ ok: true });
    });

    // Open panel -> triggers search #1
    triggerSelection('First query', 3);
    await vi.advanceTimersByTimeAsync(10);
    document.getElementById('tidl-popup')!.click();

    // Edit query -> triggers search #2 after 500ms debounce
    const input = document.querySelector<HTMLInputElement>('.tidp-query')!;
    input.value = 'Second query';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(500);

    // Search #2 resolves first
    search2.resolve(makeSearchResponse('track-new', 'New Track'));
    await flushPromises();
    expect(document.querySelector('.tidp-results')?.textContent).toContain('New Track');

    // Stale search #1 resolves later — must NOT overwrite search #2 results
    search1.resolve(makeSearchResponse('track-old', 'Old Track'));
    await flushPromises();
    expect(document.querySelector('.tidp-results')?.textContent).toContain('New Track');
    expect(document.querySelector('.tidp-results')?.textContent).not.toContain('Old Track');

    // Also test stale GET_FAVORITES: trigger search #3 while fav #2 is still pending
    const search3 = deferred<SearchResponse>();
    const fav3 = deferred<{ trackIds: string[] }>();
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return search3.promise;
      if (msg.type === 'GET_FAVORITES') return fav3.promise;
      return Promise.resolve({ ok: true });
    });

    input.value = 'Third query';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(500);

    search3.resolve(makeSearchResponse('track-new', 'Third Track'));
    await flushPromises();

    // Stale fav #2 resolves with track-new favorited — must NOT mark track-new on search #3
    fav2.resolve({ trackIds: ['track-new'] });
    await flushPromises();
    expect(document.querySelector('.tidp-btn-fav')?.classList.contains('favorited')).toBe(false);

    // Current fav #3 resolves with track-new not favorited
    fav3.resolve({ trackIds: [] });
    await flushPromises();
    expect(document.querySelector('.tidp-btn-fav')?.classList.contains('favorited')).toBe(false);
  });

  it('adds placeholder/aria-label, searches immediately on Enter cancelling debounce, and clears below 2 chars', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockImplementation((msg: { type: string; query?: string }) => {
      if (msg.type === 'SEARCH') return Promise.resolve(makeSearchResponse('t-1', `Result for ${msg.query}`));
      return Promise.resolve({ trackIds: [] });
    });

    triggerSelection('Initial query', 3);
    await vi.advanceTimersByTimeAsync(10);
    document.getElementById('tidl-popup')!.click();
    await flushPromises();

    const input = document.querySelector<HTMLInputElement>('.tidp-query')!;
    expect(input.placeholder).toBeTruthy();
    expect(input.getAttribute('aria-label')).toBeTruthy();

    sendMock.mockClear();
    input.value = 'Boards of Canada';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises();

    expect(sendMock).toHaveBeenCalledWith({ type: 'SEARCH', query: 'Boards of Canada' });
    expect(document.querySelector('.tidp-results')?.textContent).toContain('Result for Boards of Canada');

    // Advancing past debounce should NOT trigger a duplicate search
    sendMock.mockClear();
    await vi.advanceTimersByTimeAsync(600);
    expect(sendMock).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'SEARCH' }));

    // Clearing below 2 chars clears stale results intentionally
    input.value = 'a';
    input.dispatchEvent(new Event('input'));
    expect(document.querySelector('.tidp-results')?.classList.contains('tidp-hidden')).toBe(true);
    expect(document.querySelector('.tidp-empty')?.classList.contains('tidp-hidden')).toBe(false);
    expect(document.querySelector('.tidp-empty')?.textContent).toContain('at least 2 characters');
  });

  it('shows Settings CTA sending OPEN_OPTIONS for auth errors and Retry CTA for transient errors', async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return Promise.resolve({ error: 'Not authenticated' });
      return Promise.resolve({ ok: true });
    });

    triggerSelection('Radiohead', 3);
    await vi.advanceTimersByTimeAsync(10);
    document.getElementById('tidl-popup')!.click();
    await flushPromises();

    const settingsBtn = document.querySelector<HTMLButtonElement>('.tidp-btn-settings')!;
    const retryBtn = document.querySelector<HTMLButtonElement>('.tidp-btn-retry')!;
    expect(settingsBtn.classList.contains('tidp-hidden')).toBe(false);
    expect(retryBtn.classList.contains('tidp-hidden')).toBe(true);
    expect(document.querySelector('.tidp-error-message')?.textContent).toContain('Settings');

    sendMock.mockClear();
    settingsBtn.click();
    expect(sendMock).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS' });

    // Now simulate transient 503 error and verify Retry works
    sendMock.mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return Promise.resolve({ error: 'API error 503', status: 503 });
      return Promise.resolve({ trackIds: [] });
    });
    const input = document.querySelector<HTMLInputElement>('.tidp-query')!;
    input.value = 'Portishead';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises();

    expect(settingsBtn.classList.contains('tidp-hidden')).toBe(true);
    expect(retryBtn.classList.contains('tidp-hidden')).toBe(false);

    sendMock.mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') return Promise.resolve(makeSearchResponse('t-ok', 'Glory Box'));
      return Promise.resolve({ trackIds: [] });
    });
    retryBtn.click();
    await flushPromises();
    expect(document.querySelector('.tidp-results')?.textContent).toContain('Glory Box');
    warnSpy.mockRestore();
  });
});
