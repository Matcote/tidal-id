// tIDl — Shared Player Module
// Wraps @tidal-music/player SDK with scrub bar UI for track preview.

import {
  bootstrap,
  setCredentialsProvider,
  setEventSender,
  load,
  play as sdkPlay,
  pause as sdkPause,
  seek as sdkSeek,
  reset,
  events,
  getAssetPosition,
  getPlaybackState,
} from '@tidal-music/player';
import { initAuth, credentialsProvider } from './auth';

export interface Player {
  play(trackId: string, trackLi: HTMLLIElement): Promise<void>;
  stop(): void;
  getCurrentTrackId(): string | null;
  isPlaying(): boolean;
  destroy(): void;
}

let initialized = false;

async function ensureInitialized(): Promise<void> {
  if (initialized) return;

  // Initialize the auth SDK so its credentialsProvider is ready
  await initAuth();

  bootstrap({
    outputDevices: false,
    players: [{ itemTypes: ['track'], player: 'shaka', qualities: ['LOW', 'HIGH', 'LOSSLESS', 'HI_RES_LOSSLESS'] }],
  });

  // Pass the SDK's own credentialsProvider — it handles token refresh,
  // scopes, and clientUniqueKey automatically.
  setCredentialsProvider(credentialsProvider);

  // Stub event sender — SDK requires one but we don't need analytics.
  // Runtime only calls .sendEvent() on the object.
  setEventSender({ sendEvent: () => Promise.resolve() } as never);

  initialized = true;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatPreviewTitle(reason?: string): string {
  switch (reason) {
    case 'FULL_REQUIRES_SUBSCRIPTION':
      return 'Preview only — full track requires a Tidal subscription';
    case 'FULL_REQUIRES_PURCHASE':
      return 'Preview only — full track requires purchase';
    case 'FULL_REQUIRES_HIGHER_ACCESS_TIER':
      return 'Preview only — full track requires a higher Tidal tier';
    default:
      return 'Playing preview';
  }
}

export function createPlayer(
  prefix: string,
): Player {
  let currentTrackId: string | null = null;
  let duration = 0;
  let progressInterval: ReturnType<typeof setInterval> | null = null;
  let scrubBar: HTMLLIElement | null = null;
  let fillEl: HTMLDivElement | null = null;
  let elapsedEl: HTMLSpanElement | null = null;
  let totalEl: HTMLSpanElement | null = null;
  let previewBadgeEl: HTMLSpanElement | null = null;
  let currentArtEl: HTMLImageElement | null = null;
  let destroyed = false;
  let loadSeq = 0;

  // --- Scrub bar DOM ---

  function createScrubBar(): HTMLLIElement {
    const li = document.createElement('li');
    li.className = `${prefix}-player-bar`;

    const row = document.createElement('div');
    row.className = `${prefix}-player-row`;

    const elapsed = document.createElement('span');
    elapsed.className = `${prefix}-player-time`;
    elapsed.textContent = '0:00';
    elapsedEl = elapsed;

    const track = document.createElement('div');
    track.className = `${prefix}-player-track`;

    const fill = document.createElement('div');
    fill.className = `${prefix}-player-fill`;
    fillEl = fill;

    track.appendChild(fill);

    const total = document.createElement('span');
    total.className = `${prefix}-player-time`;
    total.textContent = '0:00';
    totalEl = total;

    const badge = document.createElement('span');
    badge.className = `${prefix}-player-badge`;
    badge.hidden = true;
    previewBadgeEl = badge;

    const stopBtn = document.createElement('button');
    stopBtn.className = `${prefix}-player-stop`;
    stopBtn.setAttribute('aria-label', 'Stop');
    stopBtn.title = 'Stop preview';
    stopBtn.textContent = '×';
    stopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stop();
    });

    row.append(elapsed, track, total, badge, stopBtn);
    li.appendChild(row);

    // Seek on click
    track.addEventListener('click', (e) => {
      if (!duration) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      sdkSeek(ratio * duration);
    });

    return li;
  }

  function insertScrubBar(afterLi: HTMLLIElement): void {
    removeScrubBar();
    scrubBar = createScrubBar();
    afterLi.insertAdjacentElement('afterend', scrubBar);
  }

  function removeScrubBar(): void {
    if (scrubBar) {
      scrubBar.remove();
      scrubBar = null;
      fillEl = null;
      elapsedEl = null;
      totalEl = null;
      previewBadgeEl = null;
    }
  }

  function updatePreviewBadge(actualAssetPresentation?: string, previewReason?: string): void {
    if (!previewBadgeEl) return;
    const isPreview = actualAssetPresentation === 'PREVIEW';
    if (!isPreview) {
      previewBadgeEl.hidden = true;
      previewBadgeEl.textContent = '';
      previewBadgeEl.removeAttribute('title');
      scrubBar?.classList.remove(`${prefix}-player-preview`);
      return;
    }
    const isThirtySec = duration > 0 && duration <= 31;
    previewBadgeEl.textContent = isThirtySec ? '30s preview' : 'Preview';
    previewBadgeEl.title = formatPreviewTitle(previewReason);
    previewBadgeEl.hidden = false;
    scrubBar?.classList.add(`${prefix}-player-preview`);
  }

  // --- Progress ---

  function startProgress(): void {
    stopProgress();
    progressInterval = setInterval(updateProgress, 250);
  }

  function stopProgress(): void {
    if (progressInterval !== null) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
  }

  function updateProgress(): void {
    if (!fillEl || !elapsedEl) return;
    const pos = getAssetPosition();
    const pct = duration > 0 ? Math.min(100, (pos / duration) * 100) : 0;
    fillEl.style.width = `${pct}%`;
    elapsedEl.textContent = formatTime(pos);
  }

  // --- Events ---

  function onStateChange(e: Event): void {
    const detail = (e as CustomEvent<{ state: string }>).detail;
    if (detail.state === 'PLAYING') {
      startProgress();
    } else {
      stopProgress();
    }
    document.dispatchEvent(new CustomEvent('tidl-playback-state', {
      detail: { trackId: currentTrackId, state: detail.state },
    }));
  }

  function onTransition(e: Event): void {
    const detail = (e as CustomEvent<{ playbackContext: {
      actualDuration: number;
      actualAssetPresentation: string;
      assetPresentation: string;
      previewReason?: string;
    } }>).detail;
    const ctx = detail.playbackContext;
    duration = ctx.actualDuration;
    if (totalEl) totalEl.textContent = formatTime(duration);
    updatePreviewBadge(ctx.actualAssetPresentation, ctx.previewReason);
  }

  function onEnded(): void {
    stop();
  }

  events.addEventListener('playback-state-change', onStateChange);
  events.addEventListener('media-product-transition', onTransition);
  events.addEventListener('ended', onEnded);

  // --- Public API ---

  async function play(trackId: string, trackLi: HTMLLIElement): Promise<void> {
    if (destroyed) return;

    // Toggle pause/resume if same track
    if (currentTrackId === trackId) {
      const resumeSeq = ++loadSeq;
      const state = getPlaybackState();
      if (state === 'PLAYING') {
        sdkPause();
      } else {
        try {
          await sdkPlay();
        } catch (err) {
          console.warn('[tidl] Playback resume failed:', err);
          if (!destroyed && resumeSeq === loadSeq && currentTrackId === trackId) {
            stop();
          }
        }
      }
      return;
    }

    const seq = ++loadSeq;

    try {
      await ensureInitialized();
      if (destroyed || seq !== loadSeq) return;

      // Verify we have a valid token before proceeding
      const creds = await credentialsProvider.getCredentials();
      if (destroyed || seq !== loadSeq) return;
      if (!creds.token) return;
    } catch (err) {
      console.warn('[tidl] Player init failed:', err);
      return;
    }

    // Update art indicators
    if (currentArtEl) currentArtEl.classList.remove(`${prefix}-art-playing`);
    const art = trackLi.querySelector<HTMLImageElement>(`.${prefix}-art`);
    if (art) {
      art.classList.add(`${prefix}-art-playing`);
      currentArtEl = art;
    }

    currentTrackId = trackId;
    duration = 0;
    insertScrubBar(trackLi);

    try {
      await load({
        productId: trackId,
        productType: 'track',
        sourceId: 'tidl-extension',
        sourceType: 'SEARCH',
      });

      if (destroyed || seq !== loadSeq) return;

      await sdkPlay();
    } catch (err) {
      console.warn('[tidl] Playback failed:', err);
      if (!destroyed && seq === loadSeq) {
        stop();
      }
    }
  }

  function stop(): void {
    loadSeq++;
    const stoppedTrackId = currentTrackId;
    stopProgress();
    removeScrubBar();
    if (currentArtEl) {
      currentArtEl.classList.remove(`${prefix}-art-playing`);
      currentArtEl = null;
    }
    currentTrackId = null;
    duration = 0;
    reset().catch(() => {});
    document.dispatchEvent(new CustomEvent('tidl-playback-state', {
      detail: { trackId: stoppedTrackId, state: 'IDLE' },
    }));
  }

  function getCurrentTrackId(): string | null {
    return currentTrackId;
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    stop();
    events.removeEventListener('playback-state-change', onStateChange);
    events.removeEventListener('media-product-transition', onTransition);
    events.removeEventListener('ended', onEnded);
  }

  function isPlaying(): boolean {
    return getPlaybackState() === 'PLAYING';
  }

  return { play, stop, getCurrentTrackId, isPlaying, destroy };
}
