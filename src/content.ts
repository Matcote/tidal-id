// tIDl — Content Script
// Shows a "Search Tidal" button next to selected text, then morphs it into a panel framing the search page.

import { CLOSE_PANEL_MESSAGE, MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from './shared/constants';

const MARGIN = 8;
const BUTTON = { width: 140, height: 34 };
const PANEL = { width: 400, height: 337 };
const DRAG_DISTANCE = 5;
const TRIPLE_CLICK_MS = 200;

const TIDAL_LOGO = '<svg width="20" height="13" viewBox="0 0 512 341.337" fill="white"><path d="M341.331 85.325l-85.308 85.332 85.32 85.337-85.325 85.343-85.349-85.343 85.343-85.337-85.343-85.343L256.018.006l85.319 85.308L426.675 0 512 85.325l-85.325 85.344-85.344-85.344zm-170.656 0l-85.343 85.344L0 85.325 85.332 0l85.343 85.325z"/></svg>';

// The button or the panel that replaced it; at most one is on the page.
let shown: HTMLElement | null = null;
let panelFrame: HTMLIFrameElement | null = null;
let buttonTimer: ReturnType<typeof setTimeout> | undefined;

function show(el: HTMLElement): void {
  dismiss();
  shown = el;
  document.documentElement.append(el);
}

function dismiss(): void {
  clearTimeout(buttonTimer);
  shown?.remove();
  shown = null;
  panelFrame = null;
}

// ─── Selection ───────────────────────────────────────────────────────────────

// A plain click can leave an old selection behind, so only a drag or multi-click counts.
let pressedAt = { x: 0, y: 0 };

document.addEventListener('mousedown', (e) => {
  pressedAt = { x: e.clientX, y: e.clientY };
  if (!isInside(e)) dismiss();
});

document.addEventListener('mouseup', (e) => {
  const dragged = Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > DRAG_DISTANCE;
  if (isInside(e) || !(dragged || e.detail >= 2) || isEditable(document.activeElement)) return;

  // After a double-click, wait in case it becomes a triple-click that selects the whole line.
  clearTimeout(buttonTimer);
  buttonTimer = setTimeout(offerSearch, e.detail === 2 ? TRIPLE_CLICK_MS : 0);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') dismiss();
});

window.addEventListener('message', (e) => {
  if (panelFrame && e.source === panelFrame.contentWindow && e.data === CLOSE_PANEL_MESSAGE) dismiss();
});

function isInside(e: MouseEvent): boolean {
  return shown !== null && e.target instanceof Node && shown.contains(e.target);
}

export function isEditable(el: Element | null): boolean {
  return el !== null && (el.matches('input, textarea, select') || (el as HTMLElement).isContentEditable);
}

// ─── Button ──────────────────────────────────────────────────────────────────

async function offerSearch(): Promise<void> {
  if (isSandboxed()) return;
  try {
    const { selectionPopup = true } = await chrome.storage.local.get('selectionPopup') as { selectionPopup?: boolean };
    if (!selectionPopup) return;
  } catch {
    return; // The extension was updated or removed since this page loaded
  }

  const selection = window.getSelection();
  const query = selection?.toString().trim() ?? '';
  if (!selection || query.length < MIN_QUERY_LENGTH || query.length > MAX_QUERY_LENGTH) return;

  // Below the selection, unless the panel only has room above it
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const above = spaceBelow < PANEL.height && rect.top > spaceBelow;

  const button = document.createElement('button');
  button.id = 'tidl-button';
  button.title = 'Search Tidal';
  button.innerHTML = `${TIDAL_LOGO} Search Tidal`;
  place(
    button,
    rect.left + rect.width / 2 - BUTTON.width / 2,
    above ? rect.top - BUTTON.height - MARGIN : rect.bottom + MARGIN,
    BUTTON,
  );
  button.addEventListener('click', () => openPanel(query, button.getBoundingClientRect(), above));
  show(button);
}

/** Sites like raw.githubusercontent.com sandbox their pages, and the search page can't run in a frame there. */
function isSandboxed(): boolean {
  return window.origin === 'null' && location.protocol !== 'file:';
}

/** Positions an element on the page, kept inside the visible part of it. */
function place(el: HTMLElement, left: number, top: number, size: { width: number; height: number }): void {
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  el.style.left = `${window.scrollX + clamp(left, document.documentElement.clientWidth - size.width)}px`;
  el.style.top = `${window.scrollY + clamp(top, window.innerHeight - size.height)}px`;
}

// ─── Panel ───────────────────────────────────────────────────────────────────

function openPanel(query: string, from: DOMRect, above: boolean): void {
  const panel = document.createElement('div');
  panel.id = 'tidl-panel';
  // Starts as the button, and grows away from the selection
  panel.style.setProperty('--from-width', `${from.width}px`);
  panel.style.setProperty('--from-height', `${from.height}px`);
  panel.style.setProperty('--from-top', above ? `${PANEL.height - from.height}px` : '0px');
  place(panel, from.left, above ? from.bottom - PANEL.height : from.top, PANEL);

  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL(`search/search.html?q=${encodeURIComponent(query)}`);
  frame.allow = 'autoplay *; encrypted-media *';
  frame.setAttribute('credentialless', ''); // Lets it load on cross-origin isolated sites
  frame.style.cssText = `display: block; width: min(${PANEL.width - 2}px, 100vw - 18px); height: ${PANEL.height - 2}px; border: 0;`;

  // The closed shadow root keeps the page from reading the frame's URL and embedding it itself.
  panel.attachShadow({ mode: 'closed' }).append(frame);
  show(panel);
  panelFrame = frame;
}
