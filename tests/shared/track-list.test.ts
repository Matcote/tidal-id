/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createPlaylistPicker,
  createToastController,
  PLAYLIST_FILTER_THRESHOLD,
  positionFloatingPicker,
  RESULTS_TRACK_LIST_CLASSES,
  toggleFavoriteTrack,
} from '../../src/shared/track-list';

function makeButton(): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.innerHTML = '<svg><path></path></svg>';
  btn.title = 'Add to favorites';
  document.body.appendChild(btn);
  return btn;
}

function makePickerDom() {
  const pickerEl = document.createElement('div');
  pickerEl.className = 'hidden';
  const header = document.createElement('div');
  header.textContent = 'Add to playlist';
  const listEl = document.createElement('ul');
  pickerEl.append(header, listEl);
  document.body.appendChild(pickerEl);
  return { pickerEl, listEl };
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
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('toggleFavoriteTrack feedback', () => {
  it('adds error class, tooltip, and invokes callback when favorite add rolls back', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ error: 'API error 500', status: 500 })
      .mockResolvedValueOnce({ trackIds: [] });

    const btn = makeButton();
    await toggleFavoriteTrack('track-1', btn, 'no-anim', {
      errorClass: 'btn-fav-error',
      onFeedback,
    });

    expect(btn.classList.contains('favorited')).toBe(false);
    expect(btn.classList.contains('btn-fav-error')).toBe(true);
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
    await toggleFavoriteTrack('track-1', btn, 'no-anim', {
      errorClass: 'btn-fav-error',
      onFeedback,
    });

    expect(btn.classList.contains('favorited')).toBe(true);
    expect(btn.classList.contains('btn-fav-error')).toBe(true);
    expect(onFeedback).toHaveBeenCalledWith(expect.stringMatching(/network/i), 'error');
    warnSpy.mockRestore();
  });
});

describe('createPlaylistPicker feedback and filtering', () => {
  it('shows error class (not empty amber flash) when GET_PLAYLISTS fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
      onFeedback,
    });

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      error: 'API error 503',
      status: 503,
    });

    const btn = makeButton();
    await picker.open('track-1', btn);

    expect(btn.classList.contains(RESULTS_TRACK_LIST_CLASSES.plError)).toBe(true);
    expect(btn.classList.contains(RESULTS_TRACK_LIST_CLASSES.plEmpty)).toBe(false);
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Tidal is having trouble'), 'error');
    expect(picker.isOpen()).toBe(false);
    warnSpy.mockRestore();
  });

  it('shows empty amber flash (not error class) when user genuinely has 0 playlists', async () => {
    const onFeedback = vi.fn();
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
      onFeedback,
    });

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: [] });

    const btn = makeButton();
    await picker.open('track-1', btn);

    expect(btn.classList.contains(RESULTS_TRACK_LIST_CLASSES.plEmpty)).toBe(true);
    expect(btn.classList.contains(RESULTS_TRACK_LIST_CLASSES.plError)).toBe(false);
    expect(onFeedback).toHaveBeenCalledWith('No playlists found yet.', 'info');
  });

  it('shows inline error feedback when ADD_TO_PLAYLIST fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFeedback = vi.fn();
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
      onFeedback,
    });

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ data: makePlaylists(2) })
      .mockResolvedValueOnce({ error: 'API error 403', status: 403 });

    const btn = makeButton();
    await picker.open('track-1', btn);
    listEl.querySelector<HTMLLIElement>('li')!.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains(RESULTS_TRACK_LIST_CLASSES.plError)).toBe(true);
    expect(btn.title).toContain('Settings');
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Settings'), 'error');
    warnSpy.mockRestore();
  });

  it('does not render filter input for <= threshold playlists', async () => {
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
    });

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(PLAYLIST_FILTER_THRESHOLD),
    });

    await picker.open('track-1', makeButton());
    expect(pickerEl.querySelector(`.${RESULTS_TRACK_LIST_CLASSES.pickerFilter}`)).toBeNull();
  });

  it('renders and filters playlists when count exceeds threshold', async () => {
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
    });

    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: makePlaylists(PLAYLIST_FILTER_THRESHOLD + 2),
    });

    await picker.open('track-1', makeButton());
    const filterInput = pickerEl.querySelector<HTMLInputElement>(`.${RESULTS_TRACK_LIST_CLASSES.pickerFilter}`)!;
    expect(filterInput).not.toBeNull();
    expect(listEl.querySelectorAll('li')).toHaveLength(PLAYLIST_FILTER_THRESHOLD + 2);

    filterInput.value = 'synth';
    filterInput.dispatchEvent(new Event('input'));
    expect(listEl.querySelectorAll('li')).toHaveLength(1);
    expect(listEl.textContent).toContain('Synthwave Gems');

    filterInput.value = 'zzzz';
    filterInput.dispatchEvent(new Event('input'));
    expect(listEl.querySelectorAll('li')).toHaveLength(1);
    expect(listEl.querySelector(`.${RESULTS_TRACK_LIST_CLASSES.pickerEmpty}`)).not.toBeNull();
  });

  it('closes on window resize and outer scroll, but stays open on inner picker scroll', async () => {
    const { pickerEl, listEl } = makePickerDom();
    const picker = createPlaylistPicker({
      pickerEl,
      listEl,
      classes: RESULTS_TRACK_LIST_CLASSES,
      positionPicker: vi.fn(),
    });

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

    positionFloatingPicker(btn, pickerEl, { margin: 8, gap: 4 });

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

    positionFloatingPicker(btn, pickerEl, { margin: 8, gap: 4 });

    // maxLeft = 320 - 200 - 8 = 112
    expect(pickerEl.style.left).toBe('112px');
    expect(pickerEl.style.top).toBe('66px');
  });
});

describe('createToastController', () => {
  it('shows error/info toast and hides after timeout', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    el.className = 'hidden';
    document.body.appendChild(el);

    const toast = createToastController(el, { hidden: 'hidden', error: 'err', info: 'inf' }, 1000);
    toast.show('Oops', 'error');
    expect(el.classList.contains('hidden')).toBe(false);
    expect(el.classList.contains('err')).toBe(true);
    expect(el.textContent).toBe('Oops');

    vi.advanceTimersByTime(1000);
    expect(el.classList.contains('hidden')).toBe(true);
    expect(el.classList.contains('err')).toBe(false);
  });
});
