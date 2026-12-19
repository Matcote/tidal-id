// Plays track previews with the Tidal SDK, and shows a scrub bar under the playing track.

import {
  bootstrap,
  events,
  getAssetPosition,
  getPlaybackState,
  load,
  pause,
  play as resume,
  reset,
  seek,
  setCredentialsProvider,
  setEventSender,
} from '@tidal-music/player';
import { credentialsProvider, initAuth } from '../shared/auth';
import { formatSeconds } from './tracks';

const PREVIEW_REASONS: Record<string, string> = {
  FULL_REQUIRES_SUBSCRIPTION: 'Preview only — full track requires a Tidal subscription',
  FULL_REQUIRES_PURCHASE: 'Preview only — full track requires purchase',
  FULL_REQUIRES_HIGHER_ACCESS_TIER: 'Preview only — full track requires a higher Tidal tier',
};

interface PlaybackContext {
  actualDuration: number;
  actualAssetPresentation?: string;
  previewReason?: string;
}

export interface Player {
  /** Plays the row's track, or pauses and resumes it when it is the current one. */
  play(trackId: string, row: HTMLLIElement): Promise<void>;
  stop(): void;
}

let ready: Promise<void> | null = null;

async function initialize(): Promise<void> {
  await initAuth();
  bootstrap({
    outputDevices: false,
    players: [{ itemTypes: ['track'], player: 'shaka', qualities: ['LOW', 'HIGH', 'LOSSLESS', 'HI_RES_LOSSLESS'] }],
  });
  setCredentialsProvider(credentialsProvider);
  // The SDK requires an event sender, but we don't want analytics.
  setEventSender({ sendEvent: () => Promise.resolve() } as never);
}

/** `onChange` gets the ID of the track that is playing, or null when nothing is. */
export function createPlayer(onChange: (playingId: string | null) => void): Player {
  const bar = document.createElement('li');
  bar.className = 'player';
  bar.innerHTML = `
    <span class="player-time"></span>
    <div class="player-scrubber"><div class="player-fill"></div></div>
    <span class="player-time"></span>
    <span class="player-badge"></span>
    <button class="player-stop" title="Stop preview" aria-label="Stop">×</button>
  `;
  const [elapsed, total] = bar.querySelectorAll<HTMLElement>('.player-time') as unknown as [HTMLElement, HTMLElement];
  const scrubber = bar.querySelector<HTMLElement>('.player-scrubber')!;
  const fill = bar.querySelector<HTMLElement>('.player-fill')!;
  const badge = bar.querySelector<HTMLElement>('.player-badge')!;

  let current: { trackId: string; row: HTMLLIElement } | null = null;
  let duration = 0;
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  let requests = 0; // Bumped by every new track and stop, so slow loads can tell they are stale
  let loaded: Promise<void> = Promise.resolve(); // The SDK can't load two tracks at once, so loads take turns

  function showProgress(position = getAssetPosition()): void {
    fill.style.width = `${duration ? Math.min(100, (position / duration) * 100) : 0}%`;
    elapsed.textContent = formatSeconds(position);
  }

  function showContext({ actualDuration, actualAssetPresentation, previewReason = '' }: PlaybackContext): void {
    duration = actualDuration;
    total.textContent = formatSeconds(duration);
    badge.hidden = actualAssetPresentation !== 'PREVIEW';
    badge.textContent = duration <= 31 ? '30s preview' : 'Preview';
    badge.title = PREVIEW_REASONS[previewReason] ?? 'Playing preview';
  }

  function stop(): void {
    requests++;
    clearInterval(progressTimer);
    current?.row.classList.remove('playing');
    current = null;
    bar.remove();
    onChange(null);
    reset().catch(() => {});
  }

  async function play(trackId: string, row: HTMLLIElement): Promise<void> {
    const isCurrent = current?.row === row;
    if (isCurrent && getPlaybackState() === 'PLAYING') {
      pause();
      return;
    }

    const request = isCurrent ? requests : ++requests;
    const isStale = () => request !== requests;
    try {
      if (!isCurrent) {
        await (ready ??= initialize());
        if (isStale() || !(await credentialsProvider.getCredentials()).token || isStale()) return;

        current?.row.classList.remove('playing');
        current = { trackId, row };
        row.classList.add('playing');
        showContext({ actualDuration: 0 });
        showProgress(0);
        row.after(bar);
        loaded = loaded.catch(() => {}).then(() => (isStale() ? undefined : load({
          productId: trackId, productType: 'track', sourceId: 'tidl-extension', sourceType: 'SEARCH',
        })));
      }
      await loaded;
      if (!isStale()) await resume();
    } catch (err) {
      console.warn('[tidl] Playback failed:', err);
      if (!isStale()) stop();
    }
  }

  const on = <T>(type: string, listener: (detail: T) => void) =>
    events.addEventListener(type, (e) => listener((e as CustomEvent<T>).detail));

  on<{ state: string }>('playback-state-change', ({ state }) => {
    clearInterval(progressTimer);
    if (state === 'PLAYING') progressTimer = setInterval(showProgress, 250);
    onChange(state === 'PLAYING' ? current?.trackId ?? null : null);
  });
  on<{ playbackContext: PlaybackContext }>('media-product-transition', (detail) => showContext(detail.playbackContext));
  // Loading a track also ends the previous one, as skipped. Stopping then would stop the new track.
  on<{ reason: string }>('ended', ({ reason }) => {
    if (reason !== 'skip') stop();
  });

  scrubber.addEventListener('click', (e) => {
    const { left, width } = scrubber.getBoundingClientRect();
    if (duration) void seek(Math.max(0, Math.min(1, (e.clientX - left) / width)) * duration);
  });
  bar.querySelector('.player-stop')!.addEventListener('click', stop);

  return { play, stop };
}
