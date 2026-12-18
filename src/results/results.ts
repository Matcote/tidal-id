// tIDl — Results Page
// Standalone search window opened from the context menu.

import { createSearchView } from '../shared/search-view';

const view = createSearchView({
  root: document.getElementById('app') as HTMLElement,
  logoHtml: '<span class="logo">tIDl</span>',
  onSearch: (query) => {
    void chrome.storage.session.set({ tidlQuery: query }).catch(() => {});
  },
});

// Close picker first, or close popup window on Escape
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (view.isPickerOpen()) view.closePicker();
  else window.close();
});

async function init(): Promise<void> {
  const { tidlQuery } = await chrome.storage.session.get('tidlQuery') as { tidlQuery?: string };
  await view.open(tidlQuery ?? '');
}

void init();
