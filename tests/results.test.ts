/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises, makeSearchResponse } from './setup/fixtures';
import { seedSessionStorage } from './setup/chrome-mocks';

vi.mock('@tidal-music/player', () => import('./setup/player-mock'));

const sendMock = chrome.runtime.sendMessage as ReturnType<typeof vi.fn>;
let keydownListener: EventListener;

// results.ts runs on import, so load a fresh copy into a fresh page for each test.
async function loadResultsPage(): Promise<void> {
  document.body.innerHTML = '<main id="app"></main>';
  const addSpy = vi.spyOn(document, 'addEventListener');
  vi.resetModules();
  await import('../src/results/results');
  keydownListener = addSpy.mock.calls.find(([type]) => type === 'keydown')![1] as EventListener;
  addSpy.mockRestore();
  await flushPromises();
}

const pressEscape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

beforeEach(() => {
  sendMock.mockImplementation((msg: { type: string }) => Promise.resolve(
    msg.type === 'SEARCH' ? makeSearchResponse('t1', 'Teardrop')
      : msg.type === 'GET_PLAYLISTS' ? { data: [{ id: 'p1', type: 'playlists', attributes: { name: 'Mix' } }] }
        : { trackIds: [] },
  ));
});

afterEach(() => {
  document.removeEventListener('keydown', keydownListener);
  vi.restoreAllMocks();
});

describe('results page', () => {
  it('searches for the query handed over by the background worker', async () => {
    seedSessionStorage({ tidlQuery: 'Massive Attack' });
    await loadResultsPage();
    expect(document.querySelector<HTMLInputElement>('.tidp-query')!.value).toBe('Massive Attack');
    expect(sendMock).toHaveBeenCalledWith({ type: 'SEARCH', query: 'Massive Attack' });
    expect(document.querySelector('.tidp-results')!.textContent).toContain('Teardrop');
  });

  it('shows an error without Retry when there is no query', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await loadResultsPage();
    expect(document.querySelector('.tidp-error')!.classList.contains('tidp-hidden')).toBe(false);
    expect(document.querySelector('.tidp-btn-retry')!.classList.contains('tidp-hidden')).toBe(true);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('persists new searches so a reload keeps them', async () => {
    seedSessionStorage({ tidlQuery: 'Massive Attack' });
    await loadResultsPage();
    const input = document.querySelector<HTMLInputElement>('.tidp-query')!;
    input.value = 'Portishead';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(chrome.storage.session.set).toHaveBeenCalledWith({ tidlQuery: 'Portishead' });
  });

  it('closes the picker on Escape first, then the window', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});
    seedSessionStorage({ tidlQuery: 'Massive Attack' });
    await loadResultsPage();
    document.querySelector<HTMLButtonElement>('.tidp-btn-pl')!.click();
    await flushPromises();
    const picker = document.querySelector('.tidp-pl-picker')!;
    expect(picker.classList.contains('tidp-hidden')).toBe(false);

    pressEscape();
    expect(picker.classList.contains('tidp-hidden')).toBe(true);
    expect(closeSpy).not.toHaveBeenCalled();

    pressEscape();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
