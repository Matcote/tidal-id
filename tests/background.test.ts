import { expect, it, vi } from 'vitest';

await import('../src/background');
// Listeners register on import, before the shared beforeEach clears the mocks
const listener = (event: { addListener: unknown }) =>
  (event.addListener as ReturnType<typeof vi.fn>).mock.calls[0]![0] as (...args: unknown[]) => void;
const onInstalled = listener(chrome.runtime.onInstalled);
const onActionClicked = listener(chrome.action.onClicked);
const onMenuClicked = listener(chrome.contextMenus.onClicked);

it('adds the context menu item for selected text', () => {
  onInstalled();
  expect(chrome.contextMenus.create).toHaveBeenCalledWith(expect.objectContaining({ contexts: ['selection'] }));
});

it('opens Settings from the toolbar icon', () => {
  onActionClicked();
  expect(chrome.runtime.openOptionsPage).toHaveBeenCalledOnce();
});

it('opens the search window with the selected text escaped', () => {
  onMenuClicked({ selectionText: 'AC/DC & 100%' });
  const { url, type } = (chrome.windows.create as ReturnType<typeof vi.fn>).mock.calls[0]![0] as chrome.windows.CreateData;
  expect(type).toBe('popup');
  expect(new URL(url as string).searchParams.get('q')).toBe('AC/DC & 100%');
  expect(url).toContain('/search/search.html');
});
