/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock @tidal-music/player before importing our module
const mockBootstrap = vi.fn();
const mockSetCredentialsProvider = vi.fn();
const mockSetEventSender = vi.fn();
const mockLoad = vi.fn().mockResolvedValue(undefined);
const mockPlay = vi.fn().mockResolvedValue(undefined);
const mockPause = vi.fn();
const mockSeek = vi.fn().mockResolvedValue(undefined);
const mockReset = vi.fn().mockResolvedValue(undefined);
const mockGetAssetPosition = vi.fn().mockReturnValue(0);
const mockGetPlaybackState = vi.fn().mockReturnValue('IDLE');

const eventListeners = new Map<string, Set<(e: Event) => void>>();
const mockEvents = {
  addEventListener: vi.fn((type: string, fn: (e: Event) => void) => {
    if (!eventListeners.has(type)) eventListeners.set(type, new Set());
    eventListeners.get(type)!.add(fn);
  }),
  removeEventListener: vi.fn((type: string, fn: (e: Event) => void) => {
    eventListeners.get(type)?.delete(fn);
  }),
};

function dispatchPlayerEvent(type: string, detail: unknown): void {
  const event = new CustomEvent(type, { detail });
  eventListeners.get(type)?.forEach(fn => fn(event));
}

vi.mock('@tidal-music/player', () => ({
  bootstrap: mockBootstrap,
  setCredentialsProvider: mockSetCredentialsProvider,
  setEventSender: mockSetEventSender,
  load: mockLoad,
  play: mockPlay,
  pause: mockPause,
  seek: mockSeek,
  reset: mockReset,
  events: mockEvents,
  getAssetPosition: mockGetAssetPosition,
  getPlaybackState: mockGetPlaybackState,
}));

// Mock the auth module
const mockGetCredentials = vi.fn().mockResolvedValue({
  token: 'test-token',
  clientId: 'test-client',
  userId: 'test-user',
  requestedScopes: [],
});

vi.mock('../../src/shared/auth', () => ({
  initAuth: vi.fn().mockResolvedValue(undefined),
  credentialsProvider: {
    bus: () => {},
    getCredentials: (...args: unknown[]) => mockGetCredentials(...args),
  },
}));

// Dynamic import so the mock is in place first
const { createPlayer } = await import('../../src/search/player');

function makeTrackLi(_trackId: string): HTMLLIElement {
  const li = document.createElement('li');
  const img = document.createElement('img');
  img.className = 'art';
  li.appendChild(img);
  return li;
}

const onChange = vi.fn();

describe('createPlayer', () => {
  let container: HTMLUListElement;

  beforeEach(() => {
    vi.clearAllMocks();
    eventListeners.clear();
    mockGetCredentials.mockResolvedValue({
      token: 'test-token',
      clientId: 'test-client',
      userId: 'test-user',
      requestedScopes: [],
    });
    container = document.createElement('ul');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('calls load and play with correct MediaProduct', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    expect(mockLoad).toHaveBeenCalledWith({
      productId: 'track-1',
      productType: 'track',
      sourceId: 'tidl-extension',
      sourceType: 'SEARCH',
    });
    expect(mockPlay).toHaveBeenCalled();
  });

  it('inserts scrub bar after the track li', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    const scrubBar = li.nextElementSibling;
    expect(scrubBar).not.toBeNull();
    expect(scrubBar!.classList.contains('player')).toBe(true);
  });

  it('toggles pause when same track is playing', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    mockGetPlaybackState.mockReturnValue('PLAYING');
    await player.play('track-1', li);

    expect(mockPause).toHaveBeenCalled();
  });

  it('toggles resume when same track is paused', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    mockPlay.mockClear();
    mockGetPlaybackState.mockReturnValue('NOT_PLAYING');
    await player.play('track-1', li);

    expect(mockPlay).toHaveBeenCalled();
    expect(mockLoad).toHaveBeenCalledTimes(1); // no second load
  });

  it('switches tracks when different track is played', async () => {
    const player = createPlayer(onChange);
    const li1 = makeTrackLi('track-1');
    const li2 = makeTrackLi('track-2');
    container.append(li1, li2);

    await player.play('track-1', li1);
    mockGetAssetPosition.mockReturnValueOnce(12);
    // Like the SDK, which ends the previous track while it loads the next one
    mockLoad.mockImplementationOnce(() => {
      dispatchPlayerEvent('ended', { reason: 'skip', mediaProduct: { productId: 'track-1' } });
      return Promise.resolve();
    });
    await player.play('track-2', li2);
    expect(mockPlay).toHaveBeenCalledTimes(2);
    expect(li2.nextElementSibling?.querySelector('.player-time')?.textContent).toBe('0:00'); // Not track 1's time

    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(mockLoad).toHaveBeenLastCalledWith(expect.objectContaining({ productId: 'track-2' }));

    // Scrub bar moved to after li2
    expect(li2.nextElementSibling?.classList.contains('player')).toBe(true);
    // Old scrub bar removed
    expect(li1.nextElementSibling).toBe(li2);
  });

  it.each(['completed', 'error'])('closes the scrub bar when the track ends as %s', async (reason) => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);
    await player.play('track-1', li);
    dispatchPlayerEvent('ended', { reason, mediaProduct: { productId: 'track-1' } });
    expect(container.querySelector('.player')).toBeNull();
  });

  it('stop removes scrub bar and resets state', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    player.stop();

    expect(container.querySelector('.player')).toBeNull();
    expect(mockReset).toHaveBeenCalled();
  });

  it('scrub bar click calls seek with correct position', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    // Simulate media-product-transition with duration
    dispatchPlayerEvent('media-product-transition', {
      playbackContext: { actualDuration: 200 },
      mediaProduct: { productId: 'track-1' },
    });

    const trackBar = container.querySelector('.player-scrubber') as HTMLElement;
    expect(trackBar).not.toBeNull();

    // Mock getBoundingClientRect for the track bar
    vi.spyOn(trackBar, 'getBoundingClientRect').mockReturnValue({
      left: 0, right: 100, width: 100, top: 0, bottom: 4, height: 4, x: 0, y: 0, toJSON: () => {},
    });

    trackBar.dispatchEvent(new MouseEvent('click', { clientX: 50, bubbles: true }));
    expect(mockSeek).toHaveBeenCalledWith(100); // 50% of 200s
  });

  it('does not play if credentials have no token', async () => {
    mockGetCredentials.mockResolvedValue({ token: '', clientId: '', userId: '', requestedScopes: [] });
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('reports the playing track, and null when paused or stopped', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);
    await player.play('track-1', li);

    dispatchPlayerEvent('playback-state-change', { state: 'PLAYING' });
    expect(onChange).toHaveBeenLastCalledWith('track-1');
    dispatchPlayerEvent('playback-state-change', { state: 'NOT_PLAYING' });
    expect(onChange).toHaveBeenLastCalledWith(null);
    dispatchPlayerEvent('playback-state-change', { state: 'PLAYING' });
    player.stop();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('catches load() errors and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockLoad.mockRejectedValueOnce(new Error('DRM error'));

    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    expect(container.querySelector('.player')).toBeNull();
    expect(li.classList.contains('playing')).toBe(false);
    expect(mockPlay).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(null);
    warnSpy.mockRestore();
  });

  it('catches sdkPlay() errors on initial play and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockPlay.mockRejectedValueOnce(new Error('Autoplay blocked'));

    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    expect(container.querySelector('.player')).toBeNull();
    expect(li.classList.contains('playing')).toBe(false);
    warnSpy.mockRestore();
  });

  it('catches sdkPlay() errors on resume and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    mockGetPlaybackState.mockReturnValue('NOT_PLAYING');
    mockPlay.mockRejectedValueOnce(new Error('Resume failed'));

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    expect(container.querySelector('.player')).toBeNull();
    warnSpy.mockRestore();
  });

  it('ignores stale track A when track B is clicked while track A awaits getCredentials', async () => {
    let resolveCredsA!: (v: unknown) => void;
    const credsA = new Promise((res) => { resolveCredsA = res; });

    mockGetCredentials
      .mockReturnValueOnce(credsA)
      .mockResolvedValueOnce({
        token: 'token-b',
        clientId: 'test-client',
        userId: 'test-user',
        requestedScopes: [],
      });

    const player = createPlayer(onChange);
    const liA = makeTrackLi('track-a');
    const liB = makeTrackLi('track-b');
    container.append(liA, liB);

    const playA = player.play('track-a', liA);
    // Let track A advance past ensureInitialized() into getCredentials()
    await Promise.resolve();
    const playB = player.play('track-b', liB);
    await playB;

    // Now stale credentials for track A resolve
    resolveCredsA({
      token: 'token-a',
      clientId: 'test-client',
      userId: 'test-user',
      requestedScopes: [],
    });
    await playA;

    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledWith(expect.objectContaining({ productId: 'track-b' }));
    expect(liB.nextElementSibling?.classList.contains('player')).toBe(true);
    expect(liA.classList.contains('playing')).toBe(false);
    expect(liB.classList.contains('playing')).toBe(true);
  });

  it('loads track C only once track A has settled, and ignores its failure', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let rejectLoadA!: (err: unknown) => void;
    const loadA = new Promise<void>((_, rej) => { rejectLoadA = rej; });

    mockLoad
      .mockReturnValueOnce(loadA)
      .mockResolvedValueOnce(undefined);

    const player = createPlayer(onChange);
    const liA = makeTrackLi('track-a');
    const liB = makeTrackLi('track-b');
    const liC = makeTrackLi('track-c');
    container.append(liA, liB, liC);

    const playA = player.play('track-a', liA);
    await vi.waitFor(() => expect(mockLoad).toHaveBeenCalled());

    const playB = player.play('track-b', liB);
    const playC = player.play('track-c', liC);
    await Promise.resolve();
    expect(mockLoad).toHaveBeenCalledTimes(1);

    rejectLoadA(new Error('Network abort'));
    await Promise.all([playA, playB, playC]);
    // Track B was already replaced, so it is never loaded
    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(mockLoad).toHaveBeenLastCalledWith(expect.objectContaining({ productId: 'track-c' }));

    expect(liC.nextElementSibling?.classList.contains('player')).toBe(true);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('waits for the load when the same track is clicked again', async () => {
    let resolveLoad!: () => void;
    mockLoad.mockReturnValueOnce(new Promise<void>((res) => { resolveLoad = res; }));
    mockGetPlaybackState.mockReturnValue('NOT_PLAYING');
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    const plays = [player.play('track-1', li)];
    await vi.waitFor(() => expect(mockLoad).toHaveBeenCalled());
    plays.push(player.play('track-1', li));
    await Promise.resolve();
    expect(mockPlay).not.toHaveBeenCalled();
    resolveLoad();
    await Promise.all(plays);
    expect(mockPlay).toHaveBeenCalled();
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(li.classList.contains('playing')).toBe(true);
  });

  it('cancels pending load() when stop() is called before load resolves', async () => {
    let resolveLoad!: () => void;
    const pendingLoad = new Promise<void>((res) => { resolveLoad = res; });
    mockLoad.mockReturnValueOnce(pendingLoad);

    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    const playPromise = player.play('track-1', li);
    await Promise.resolve();
    await Promise.resolve();

    player.stop();
    resolveLoad();
    await playPromise;

    expect(container.querySelector('.player')).toBeNull();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('shows 30s preview badge and reason tooltip when actualAssetPresentation is PREVIEW', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    dispatchPlayerEvent('media-product-transition', {
      playbackContext: {
        actualDuration: 30,
        actualAssetPresentation: 'PREVIEW',
        assetPresentation: 'PREVIEW',
        previewReason: 'FULL_REQUIRES_SUBSCRIPTION',
      },
    });

    const badge = container.querySelector<HTMLElement>('.player-badge')!;
    expect(badge).not.toBeNull();
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('30s preview');
    expect(badge.title).toContain('subscription');
  });

  it('shows generic Preview badge for non-30s preview and hides it for FULL tracks', async () => {
    const player = createPlayer(onChange);
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    dispatchPlayerEvent('media-product-transition', {
      playbackContext: {
        actualDuration: 60,
        actualAssetPresentation: 'PREVIEW',
        previewReason: 'FULL_REQUIRES_PURCHASE',
      },
    });

    const badge = container.querySelector<HTMLElement>('.player-badge')!;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('Preview');
    expect(badge.title).toContain('purchase');

    dispatchPlayerEvent('media-product-transition', {
      playbackContext: {
        actualDuration: 210,
        actualAssetPresentation: 'FULL',
      },
    });

    expect(badge.hidden).toBe(true);
  });
});
