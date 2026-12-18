/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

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

import type {
  renderTracks as RenderTracks,
  runSearch as RunSearch,
  toggleFavorite as ToggleFavorite,
  togglePlaylistPicker as TogglePlaylistPicker,
} from '../src/results/results';

// results.ts has top-level DOM queries — set up HTML before importing the module
const HTML = `
  <header>
    <span class="logo">tIDl</span>
    <span class="query-arrow" aria-hidden="true">→</span>
    <input id="query-input" class="query-input" type="text" placeholder="Search Tidal tracks…" aria-label="Search Tidal tracks" />
  </header>
  <div id="state-loading" class="hidden"></div>
  <div id="state-empty" class="hidden"><p id="empty-message">No tracks found.</p></div>
  <div id="state-error" class="hidden">
    <p id="error-message"></p>
    <div class="error-actions">
      <button type="button" id="settings-btn" class="hidden">Open Settings</button>
      <button type="button" id="retry-btn" class="hidden">Retry</button>
    </div>
  </div>
  <ul id="results-list"></ul>
  <div id="action-toast" class="action-toast hidden"></div>
  <div id="playlist-picker" class="hidden">
    <ul id="playlist-list"></ul>
  </div>
`;

let toggleFavorite: typeof ToggleFavorite;
let togglePlaylistPicker: typeof TogglePlaylistPicker;
let renderTracks: typeof RenderTracks;
let runSearch: typeof RunSearch;

// Playlists module state — manipulated via the exported togglePlaylistPicker
// The module's `playlists` array is only populated from init(), but we can
// test the empty-playlists path directly, and the with-playlists path by
// loading playlists via the module mock.

beforeAll(async () => {
  document.body.innerHTML = HTML;
  // Mock chrome.storage.session.get so init() doesn't throw
  (chrome.storage.session.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
  const mod = await import('../src/results/results');
  toggleFavorite = mod.toggleFavorite;
  togglePlaylistPicker = mod.togglePlaylistPicker;
  renderTracks = mod.renderTracks;
  runSearch = mod.runSearch;
});

beforeEach(() => {
  // Reset playlist-picker state
  document.getElementById('playlist-picker')!.classList.add('hidden');
  document.getElementById('playlist-list')!.innerHTML = '';
  document.getElementById('results-list')!.innerHTML = '';
  vi.clearAllMocks();
  // Re-apply storage mock after clearAllMocks
  (chrome.storage.session.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
});

function makeButton(): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.innerHTML = '<svg><path></path></svg>';
  document.body.appendChild(btn);
  return btn;
}

describe('toggleFavorite', () => {
  it('immediately disables button on click', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    const p = toggleFavorite('track-1', btn);
    expect(btn.disabled).toBe(true);
    await p;
  });

  it('adds favorited class on success and re-enables button', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavorite('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.getAttribute('aria-label')).toBe('Remove from favorites');
    expect(btn.disabled).toBe(false);
  });

  it('re-enables button on error', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ error: 'Not authenticated' });
    const btn = makeButton();
    await toggleFavorite('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });

  it('keeps heart filled when add reports error but refreshed favorites includes track', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockResolvedValueOnce({ trackIds: ['track-1'] });
    const btn = makeButton();
    await toggleFavorite('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.querySelector('path')?.style.getPropertyValue('fill')).toBe('currentcolor');
    expect(btn.disabled).toBe(false);
  });

  it('sends REMOVE_FAVORITE and removes favorited class on second call', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavorite('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(true);
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockClear();
    await toggleFavorite('track-1', btn);
    expect(sendMock).toHaveBeenCalledWith({ type: 'REMOVE_FAVORITE', trackId: 'track-1' });
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Add to favorites');
  });

  it('re-enables button when favorite verification fails', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockRejectedValueOnce(new Error('message channel closed'));
    const btn = makeButton();
    await toggleFavorite('track-1', btn);
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });
});

describe('togglePlaylistPicker', () => {
  it('flashes empty class when playlists array is empty', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ data: [] });
    const btn = makeButton();
    const e = new MouseEvent('click');
    togglePlaylistPicker(e, 'track-1', btn);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(btn.classList.contains('btn-pl-empty')).toBe(true);
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'GET_PLAYLISTS', forceRefresh: true });
  });
});

describe('renderTracks security', () => {
  it('renders API-provided names and ids without creating HTML from them', () => {
    renderTracks([
      {
        id: '123"><img src=x onerror=alert(1)>',
        title: 'Track <img src=x onerror=alert(1)>',
        artists: [{ id: 'artist"><svg onload=alert(1)>', name: 'Artist <script>alert(1)</script>' }],
        duration: '1:23',
        artUrl: 'javascript:alert(1)',
      },
    ]);

    const list = document.getElementById('results-list')!;
    expect(list.querySelector('script')).toBeNull();
    expect(list.querySelector('img[src="x"]')).toBeNull();
    expect(list.textContent).toContain('Track <img src=x onerror=alert(1)>');
    expect(list.textContent).toContain('Artist <script>alert(1)</script>');

    const trackLink = list.querySelector<HTMLAnchorElement>('.track-title .track-link')!;
    expect(trackLink.dataset['webUrl']).toBe(
      'https://tidal.com/track/123%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
    );
    expect(list.querySelector<HTMLImageElement>('.track-art')!.src).toContain('data:image/svg+xml');
  });
});

describe('results search ergonomics and recovery CTAs', () => {
  it('supports Enter to re-search, persists tidlQuery, and clears below 2 chars', async () => {
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    const sessionSetMock = chrome.storage.session.set as ReturnType<typeof vi.fn>;
    sessionSetMock.mockResolvedValue(undefined);
    sendMock.mockImplementation((msg: { type: string }) => {
      if (msg.type === 'SEARCH') {
        return Promise.resolve({
          data: { id: 's1', type: 'searchResults', relationships: { tracks: { data: [{ id: 't1', type: 'tracks' }] } } },
          included: [{ id: 't1', type: 'tracks', attributes: { title: 'Teardrop', duration: 'PT5M30S' }, relationships: { artists: { data: [] }, albums: { data: [] } } }],
        });
      }
      return Promise.resolve({ trackIds: [] });
    });

    const input = document.getElementById('query-input') as HTMLInputElement;
    input.value = 'Massive Attack';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(sessionSetMock).toHaveBeenCalledWith({ tidlQuery: 'Massive Attack' });
    expect(sendMock).toHaveBeenCalledWith({ type: 'SEARCH', query: 'Massive Attack' });
    expect(document.getElementById('results-list')?.textContent).toContain('Teardrop');

    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(document.getElementById('state-empty')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('empty-message')?.textContent).toContain('at least 2 characters');
  });

  it('shows Settings button on auth error and Retry button on server error', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;

    sendMock.mockResolvedValueOnce({ error: 'Not authenticated' });
    await runSearch('Burial');

    const settingsBtn = document.getElementById('settings-btn') as HTMLButtonElement;
    const retryBtn = document.getElementById('retry-btn') as HTMLButtonElement;
    expect(settingsBtn.classList.contains('hidden')).toBe(false);
    expect(retryBtn.classList.contains('hidden')).toBe(true);

    sendMock.mockClear();
    sendMock.mockResolvedValue({ ok: true });
    settingsBtn.click();
    expect(sendMock).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS' });

    sendMock.mockResolvedValueOnce({ error: 'API error 502', status: 502 });
    await runSearch('Burial');
    expect(settingsBtn.classList.contains('hidden')).toBe(true);
    expect(retryBtn.classList.contains('hidden')).toBe(false);
    warnSpy.mockRestore();
  });

  it('closes popup window on Escape when picker is closed', () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
    closeSpy.mockRestore();
  });
});
