/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@tidal-music/player', () => import('./setup/player-mock'));

import { isEditableTarget } from '../src/content';
import { MAX_QUERY_LENGTH } from '../src/shared/constants';
import { flushPromises, makeSearchResponse } from './setup/fixtures';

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

function triggerSelection(text: string, detail = 2): void {
  mockSelection(text);
  document.dispatchEvent(new MouseEvent('mousedown', { detail, clientX: 10, clientY: 10, bubbles: true }));
  document.dispatchEvent(new MouseEvent('mouseup', { detail, clientX: 10, clientY: 10, bubbles: true }));
}

async function openPanel(query: string): Promise<void> {
  triggerSelection(query, 3);
  await vi.advanceTimersByTimeAsync(10);
  document.getElementById('tidl-popup')!.click();
  await flushPromises();
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  vi.useRealTimers();
  vi.restoreAllMocks();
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

describe('search panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: { type: string }) => Promise.resolve(
      msg.type === 'SEARCH' ? makeSearchResponse('t1', 'Teardrop')
        : msg.type === 'GET_PLAYLISTS' ? { data: [{ id: 'p1', type: 'playlists', attributes: { name: 'Mix' } }] }
          : { trackIds: [] },
    ));
  });

  it('replaces the popup and searches for the selected text', async () => {
    await openPanel('Massive Attack');
    expect(document.getElementById('tidl-popup')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('#tidl-panel .tidp-query')!.value).toBe('Massive Attack');
    expect(document.querySelector('#tidl-panel .tidp-results')!.textContent).toContain('Teardrop');
  });

  it('removes its tidl-playback-state listener when closed', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    await openPanel('Radiohead');
    const added = addSpy.mock.calls.find(([type]) => type === 'tidl-playback-state')?.[1];
    expect(added).toBeDefined();

    document.querySelector<HTMLButtonElement>('.tidp-close')!.click();
    expect(document.getElementById('tidl-panel')).toBeNull();
    expect(removeSpy).toHaveBeenCalledWith('tidl-playback-state', added);
  });

  it('stays open for clicks in the playlist picker and closes for clicks on the page', async () => {
    await openPanel('Radiohead');
    document.querySelector<HTMLButtonElement>('.tidp-btn-pl')!.click();
    await flushPromises();

    document.querySelector('.tidp-pl-picker li')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.getElementById('tidl-panel')).not.toBeNull();

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.getElementById('tidl-panel')).toBeNull();
    expect(document.querySelector('.tidp-pl-picker')).toBeNull();
  });
});
