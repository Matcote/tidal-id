/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { isEditable } from '../src/content';
import { CLOSE_PANEL_MESSAGE, MAX_QUERY_LENGTH } from '../src/shared/constants';

// Not implemented by jsdom
Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
  configurable: true,
  get(this: HTMLElement) { return this.contentEditable === 'true'; },
});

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

const getButton = () => document.getElementById('tidl-button');
const getPanel = () => document.getElementById('tidl-panel');

async function openPanel(query: string): Promise<HTMLIFrameElement> {
  const attachShadow = vi.spyOn(Element.prototype, 'attachShadow');
  triggerSelection(query, 3);
  await vi.advanceTimersByTimeAsync(10);
  getButton()!.click();
  expect(attachShadow).toHaveBeenCalledWith({ mode: 'closed' });
  return (attachShadow.mock.results[0]!.value as ShadowRoot).querySelector('iframe')!;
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

describe('isEditable', () => {
  it('returns false for null', () => {
    expect(isEditable(null)).toBe(false);
  });
  it('returns true for input', () => {
    expect(isEditable(document.createElement('input'))).toBe(true);
  });
  it('returns true for textarea', () => {
    expect(isEditable(document.createElement('textarea'))).toBe(true);
  });
  it('returns true for select', () => {
    expect(isEditable(document.createElement('select'))).toBe(true);
  });
  it('returns true for contenteditable element', () => {
    const div = document.createElement('div');
    div.contentEditable = 'true';
    expect(isEditable(div)).toBe(true);
  });
  it('returns true for child node when isContentEditable is true', () => {
    const host = document.createElement('div');
    host.contentEditable = 'true';
    const child = document.createElement('span');
    Object.defineProperty(child, 'isContentEditable', { value: true, configurable: true });
    host.appendChild(child);
    expect(isEditable(child)).toBe(true);
  });
  it('returns false when isContentEditable is explicitly false inside contenteditable parent', () => {
    const host = document.createElement('div');
    host.contentEditable = 'true';
    const child = document.createElement('span');
    Object.defineProperty(child, 'isContentEditable', { value: false, configurable: true });
    host.appendChild(child);
    expect(isEditable(child)).toBe(false);
  });
  it('returns false for a normal div', () => {
    expect(isEditable(document.createElement('div'))).toBe(false);
  });
  it('returns false for a paragraph', () => {
    expect(isEditable(document.createElement('p'))).toBe(false);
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
    expect(getButton()).toBeNull();
  });

  it('cancels pending double-click popup timer on Escape', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('Daft Punk', 2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    await vi.advanceTimersByTimeAsync(250);
    expect(getButton()).toBeNull();
  });

  it('stays away from sandboxed pages, where the panel cannot run', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
    vi.spyOn(window, 'origin', 'get').mockReturnValue('null');

    triggerSelection('Daft Punk', 3);
    await vi.advanceTimersByTimeAsync(10);
    expect(getButton()).toBeNull();
  });

  it('suppresses popup for selections exceeding MAX_QUERY_LENGTH', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('a'.repeat(MAX_QUERY_LENGTH + 1), 3);
    await vi.advanceTimersByTimeAsync(10);

    expect(getButton()).toBeNull();
  });

  it('shows popup for selections at exactly MAX_QUERY_LENGTH', async () => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({ selectionPopup: true });

    triggerSelection('a'.repeat(MAX_QUERY_LENGTH), 3);
    await vi.advanceTimersByTimeAsync(10);

    expect(getButton()).not.toBeNull();
  });
});

describe('search panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
  });

  it('replaces the button with the search page, out of reach of the site', async () => {
    const frame = await openPanel('AC/DC & 100%');
    expect(getButton()).toBeNull();
    expect(getPanel()!.shadowRoot).toBeNull();
    expect(new URL(frame.src).searchParams.get('q')).toBe('AC/DC & 100%');
    expect(frame.hasAttribute('credentialless')).toBe(true);
    expect(frame.allow).toContain('encrypted-media');
  });

  it('stays open for clicks inside and closes for clicks on the page', async () => {
    await openPanel('Radiohead');
    getPanel()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(getPanel()).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(getPanel()).toBeNull();
  });

  it('closes when its own page asks, but not when the site does', async () => {
    const frame = await openPanel('Radiohead');
    const message = (source: Window | null) =>
      window.dispatchEvent(new MessageEvent('message', { data: CLOSE_PANEL_MESSAGE, source }));
    message(window);
    expect(getPanel()).not.toBeNull();
    message(frame.contentWindow);
    expect(getPanel()).toBeNull();
  });

  it.each([
    ['below a selection at the top', 100, 120, 128],
    ['above a selection at the bottom', 700, 720, 355],
  ])('opens %s, inside the window', async (_name, top, bottom, expected) => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1000, configurable: true });
    const rect = (el: { top: number; bottom: number }) => ({ left: 900, right: 1000, width: 100, height: 20, ...el }) as DOMRect;
    triggerSelection('Radiohead', 3);
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Radiohead',
      getRangeAt: () => ({ getBoundingClientRect: () => rect({ top, bottom }) }),
    } as unknown as Selection);
    await vi.advanceTimersByTimeAsync(10);
    const button = getButton()!;
    const buttonTop = Number.parseFloat(button.style.top);
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 852, top: buttonTop, bottom: buttonTop + 34, width: 140, height: 34 } as DOMRect);
    button.click();
    expect(getPanel()!.style.left).toBe('592px'); // 1000 - 400 - 8
    expect(getPanel()!.style.top).toBe(`${expected}px`);
  });
});
