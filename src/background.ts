// tIDl — Background Service Worker
// Opens the search window from the context menu, and Settings from the toolbar icon.

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'tidl-search', title: 'Search in Tidal', contexts: ['selection'] });
  });
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.contextMenus.onClicked.addListener(({ selectionText = '' }) => {
  void chrome.windows.create({
    url: chrome.runtime.getURL(`search/search.html?q=${encodeURIComponent(selectionText)}`),
    type: 'popup',
    width: 500,
    height: 620,
  });
});

export {};
