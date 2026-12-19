const APP_TIMEOUT_MS = 600;

/** A link that opens in the Tidal app, or on tidal.com when the app doesn't take over. */
export function createTidalLink(kind: 'track' | 'artist', id: string, text: string): HTMLAnchorElement {
  const path = `${kind}/${encodeURIComponent(id)}`;
  const link = document.createElement('a');
  link.className = 'link';
  link.href = `https://tidal.com/${path}`;
  link.textContent = text;
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const timer = setTimeout(() => window.open(link.href, '_blank', 'noopener,noreferrer'), APP_TIMEOUT_MS);
    window.addEventListener('blur', () => clearTimeout(timer), { once: true });
    const appLink = document.createElement('a');
    appLink.href = `tidal://${path}`;
    appLink.click();
  });
  return link;
}
