/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createPlaylistPicker,
  createToastController,
  PLAYLIST_FILTER_THRESHOLD,
  positionFloatingPicker,
  renderTrackList,
  toggleFavoriteTrack,
} from '../../src/shared/track-list';
import type { ActionFeedbackHandler } from '../../src/shared/track-list';

function makeButton(): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.innerHTML = '<svg><path></path></svg>';
  btn.title = 'Add to favorites';
  document.body.appendChild(btn);
  return btn;
}

function makePicker(onFeedback: ActionFeedbackHandler = vi.fn()) {
  const picker = createPlaylistPicker(onFeedback);
  const listEl = picker.element.querySelector<HTMLElement>('.tidp-pl-list')!;
  return { picker, pickerEl: picker.element, listEl };
}

function makePlaylists(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `pl-${i + 1}`,
    type: 'playlists',
    attributes: { name: i === 0 ? 'Synthwave Gems' : `Playlist ${i + 1}` },
  }));
}

function mockRect(el: Element, rect: Partial<DOMRect>) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    right: rect.right ?? (rect.left ?? 0) + (rect.width ?? 0),
    bottom: rect.bottom ?? (rect.top ?? 0) + (rect.height ?? 0),
    width: rect.width ?? 0,
    height: rect.height ?? 0,
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    toJSON: () => {},
  } as DOMRect);
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.querySelector('.tidp-pl-picker')?.remove();
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('renderTrackList security', () => {
  it('renders API-provided names and ids without creating HTML from them', () => {
    const list = document.createElement('ul');
    document.body.appendChild(list);

    renderTrackList([
      {
        id: '123"><img src=x onerror=alert(1)>',
        title: 'Track <img src=x onerror=alert(1)>',
        artists: [{ id: 'artist"><svg onload=alert(1)>', name: 'Artist <script>alert(1)</script>' }],
        duration: '1:23',
        artUrl: 'javascript:alert(1)',
      },
    ], list, { onPlay: vi.fn(), onToggleFavorite: vi.fn(), onTogglePlaylist: vi.fn() });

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

describe('toggleFavoriteTrack', () => {
  it('immediately disables button on click', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    const p = toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.disabled).toBe(true);
    await p;
  });

  it('adds favorited class on success', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.getAttribute('aria-label')).toBe('Remove from favorites');
  });

  it('re-enables button on error', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ error: 'Not authenticated' });
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });

  it('keeps heart filled when add reports error but refreshed favorites includes track', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockResolvedValueOnce({ trackIds: ['track-1'] });
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.querySelector('path')?.style.getPropertyValue('fill')).toBe('currentcolor');
    expect(btn.disabled).toBe(false);
  });

  it('sends REMOVE_FAVORITE and removes favorited class on second call', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.classList.contains('favorited')).toBe(true);
    const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
    sendMock.mockClear();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(sendMock).toHaveBeenCalledWith({ type: 'REMOVE_FAVORITE', trackId: 'track-1' });
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Add to favorites');
  });

  it('re-enables button when favorite verification fails', async () => {
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 409', status: 409 })
      .mockRejectedValueOnce(new Error('message channel closed'));
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, vi.fn());
    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.disabled).toBe(false);
  });
});

describe('toggleFavoriteTrack feedback', () => {
  it('adds error class, tooltip, and invokes callback when favorite add rolls back', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 500', status: 500 })
      .mockResolvedValueOnce({ trackIds: [] });

    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, onFeedback);

    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.classList.contains('tidp-btn-fav-error')).toBe(true);
    expect(btn.title).toContain('Tidal is having trouble');
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Tidal is having trouble'), 'error');
    expect(btn.disabled).toBe(false);
    warnSpy.mockRestore();
  });

  it('adds error feedback when favorite remove throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    const btn = makeButton();
    btn.classList.add('favorited');

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Failed to fetch'));
    await toggleFavoriteTrack('track-1', btn, onFeedback);

    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.classList.contains('tidp-btn-fav-error')).toBe(true);
    expect(onFeedback).toHaveBeenCalledWith(expect.stringMatching(/network/i), 'error');
    warnSpy.mockRestore();
  });
});

describe('toggleFavoriteTrack verification', () => {
  const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;

  it('keeps an add that errored when Tidal saved the track anyway', async () => {
    sendMock
      .mockResolvedValueOnce({ error: 'API error 500', status: 500 })
      .mockResolvedValueOnce({ trackIds: ['track-1'], error: 'API error 500' });
    const onFeedback = vi.fn();
    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, onFeedback);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(onFeedback).not.toHaveBeenCalled();
  });

  it('undoes a failed remove when favorites cannot be loaded to verify it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    sendMock
      .mockResolvedValueOnce({ error: 'API error 500', status: 500 })
      .mockResolvedValueOnce({ trackIds: [], error: 'API error 500' });
    const onFeedback = vi.fn();
    const btn = makeButton();
    btn.classList.add('favorited');
    await toggleFavoriteTrack('track-1', btn, onFeedback);
    expect(btn.classList.contains('favorited')).toBe(true);
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Tidal is having trouble'), 'error');
  });
});

describe('createPlaylistPicker feedback and filtering', () => {
  it('shows error class (not empty amber flash) when GET_PLAYLISTS fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    const { picker } = makePicker(onFeedback);

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      error: 'API error 503',
      status: 503,
    });

    const btn = makeButton();
    await picker.open('track-1', btn);

    expect(btn.classList.contains('tidp-btn-pl-error')).toBe(true);
    expect(btn.classList.contains('tidp-btn-pl-empty')).toBe(false);
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Tidal is having trouble'), 'error');
    expect(picker.isOpen()).toBe(false);
    warnSpy.mockRestore();
  });

  it('shows empty amber flash (not error class) when user genuinely has 0 playlists', async () => {
    const onFeedback = vi.fn();
    const { picker } = makePicker(onFeedback);

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: [] });

    const btn = makeButton();
    await picker.open('track-1', btn);

    expect(btn.classList.contains('tidp-btn-pl-empty')).toBe(true);
    expect(btn.classList.contains('tidp-btn-pl-error')).toBe(false);
    expect(onFeedback).toHaveBeenCalledWith('No playlists found yet.', 'info');
  });

  it('shows inline error feedback when ADD_TO_PLAYLIST fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    const { picker, listEl } = makePicker(onFeedback);

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ data: makePlaylists(2) })
      .mockResolvedValueOnce({ error: 'API error 403', status: 403 });

    const btn = makeButton();
    await picker.open('track-1', btn);
    listEl.querySelector<HTMLLIElement>('li')!.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains('tidp-btn-pl-error')).toBe(true);
    expect(btn.title).toContain('Settings');
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Settings'), 'error');
    warnSpy.mockRestore();
  });

  it('does not render filter input for <= threshold playlists', async () => {
    const { picker, pickerEl } = makePicker();

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(PLAYLIST_FILTER_THRESHOLD),
    });

    await picker.open('track-1', makeButton());
    expect(pickerEl.querySelector('.tidp-pl-filter')).toBeNull();
  });

  it('renders and filters playlists when count exceeds threshold', async () => {
    const { picker, pickerEl, listEl } = makePicker();

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(PLAYLIST_FILTER_THRESHOLD + 2),
    });

    await picker.open('track-1', makeButton());
    const filterInput = pickerEl.querySelector<HTMLInputElement>('.tidp-pl-filter')!;
    expect(filterInput).not.toBeNull();
    expect(listEl.querySelectorAll('li')).toHaveLength(PLAYLIST_FILTER_THRESHOLD + 2);

    filterInput.value = 'synth';
    filterInput.dispatchEvent(new Event('input'));
    expect(listEl.querySelectorAll('li')).toHaveLength(1);
    expect(listEl.textContent).toContain('Synthwave Gems');

    filterInput.value = 'zzzz';
    filterInput.dispatchEvent(new Event('input'));
    expect(listEl.querySelectorAll('li')).toHaveLength(1);
    expect(listEl.querySelector('.tidp-pl-empty-filter')).not.toBeNull();
  });

  it('closes on window resize and outer scroll, but stays open on inner picker scroll', async () => {
    const { picker, listEl } = makePicker();

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(2),
    });

    await picker.open('track-1', makeButton());
    expect(picker.isOpen()).toBe(true);

    // Scroll inside picker should NOT close it
    listEl.dispatchEvent(new Event('scroll', { bubbles: false }));
    expect(picker.isOpen()).toBe(true);

    // Outer scroll SHOULD close it
    window.dispatchEvent(new Event('scroll'));
    expect(picker.isOpen()).toBe(false);

    // Re-open and test resize
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(2),
    });
    await picker.open('track-1', makeButton());
    expect(picker.isOpen()).toBe(true);

    window.dispatchEvent(new Event('resize'));
    expect(picker.isOpen()).toBe(false);
  });
});

describe('positionFloatingPicker', () => {
  it('flips above and clamps horizontally within viewport edges', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 300, configurable: true });

    const btn = makeButton();
    const pickerEl = document.createElement('div');
    document.body.appendChild(pickerEl);

    // Trigger near bottom-left so default below + right-aligned would clip both edges
    mockRect(btn, { left: 10, top: 260, right: 32, bottom: 282, width: 22, height: 22 });
    mockRect(pickerEl, { width: 200, height: 150 });

    positionFloatingPicker(btn, pickerEl);

    expect(pickerEl.style.left).toBe('10px'); // flipped to button left edge, >= 8px margin
    expect(pickerEl.style.top).toBe('106px'); // 260 - 150 - 4 = 106 (flipped above)
    expect(pickerEl.style.right).toBe('auto');
  });

  it('clamps right edge when button is near the far right', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 600, configurable: true });

    const btn = makeButton();
    const pickerEl = document.createElement('div');
    document.body.appendChild(pickerEl);

    mockRect(btn, { left: 300, top: 40, right: 322, bottom: 62, width: 22, height: 22 });
    mockRect(pickerEl, { width: 200, height: 120 });

    positionFloatingPicker(btn, pickerEl);

    // maxLeft = 320 - 200 - 8 = 112
    expect(pickerEl.style.left).toBe('112px');
    expect(pickerEl.style.top).toBe('66px');
  });
});

describe('createToastController', () => {
  it('shows error/info toast and hides after timeout', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    el.className = 'tidp-hidden';
    document.body.appendChild(el);

    const toast = createToastController(el, 1000);
    toast.show('Oops', 'error');
    expect(el.classList.contains('tidp-hidden')).toBe(false);
    expect(el.classList.contains('tidp-toast-error')).toBe(true);
    expect(el.textContent).toBe('Oops');

    vi.advanceTimersByTime(1000);
    expect(el.classList.contains('tidp-hidden')).toBe(true);
    expect(el.classList.contains('tidp-toast-error')).toBe(false);
  });
});
