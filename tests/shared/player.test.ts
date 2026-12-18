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
const { createPlayer } = await import('../../src/shared/player');

function makeTrackLi(trackId: string): HTMLLIElement {
  const li = document.createElement('li');
  const img = document.createElement('img');
  img.className = 'test-art';
  li.appendChild(img);
  return li;
}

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
    const player = createPlayer('test');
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
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    const scrubBar = li.nextElementSibling;
    expect(scrubBar).not.toBeNull();
    expect(scrubBar!.classList.contains('test-player-bar')).toBe(true);
  });

  it('toggles pause when same track is playing', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    mockGetPlaybackState.mockReturnValue('PLAYING');
    await player.play('track-1', li);

    expect(mockPause).toHaveBeenCalled();
  });

  it('toggles resume when same track is paused', async () => {
    const player = createPlayer('test');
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
    const player = createPlayer('test');
    const li1 = makeTrackLi('track-1');
    const li2 = makeTrackLi('track-2');
    container.append(li1, li2);

    await player.play('track-1', li1);
    await player.play('track-2', li2);

    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(mockLoad).toHaveBeenLastCalledWith(expect.objectContaining({ productId: 'track-2' }));

    // Scrub bar moved to after li2
    expect(li2.nextElementSibling?.classList.contains('test-player-bar')).toBe(true);
    // Old scrub bar removed
    expect(li1.nextElementSibling).toBe(li2);
  });

  it('adds playing class to art element', async () => {
    const player = createPlayer('test');
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.className = 'test-art';
    li.appendChild(img);
    container.appendChild(li);

    await player.play('track-1', li);
    expect(img.classList.contains('test-art-playing')).toBe(true);
  });

  it('stop removes scrub bar and resets state', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    player.stop();

    expect(player.getCurrentTrackId()).toBeNull();
    expect(container.querySelector('.test-player-bar')).toBeNull();
    expect(mockReset).toHaveBeenCalled();
  });

  it('getCurrentTrackId returns correct value', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    expect(player.getCurrentTrackId()).toBeNull();
    await player.play('track-1', li);
    expect(player.getCurrentTrackId()).toBe('track-1');
  });

  it('destroy cleans up event listeners', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    player.destroy();

    expect(mockEvents.removeEventListener).toHaveBeenCalledWith('playback-state-change', expect.any(Function));
    expect(mockEvents.removeEventListener).toHaveBeenCalledWith('media-product-transition', expect.any(Function));
    expect(mockEvents.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(player.getCurrentTrackId()).toBeNull();
  });

  it('scrub bar click calls seek with correct position', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    // Simulate media-product-transition with duration
    dispatchPlayerEvent('media-product-transition', {
      playbackContext: { actualDuration: 200 },
      mediaProduct: { productId: 'track-1' },
    });

    const trackBar = container.querySelector('.test-player-track') as HTMLElement;
    expect(trackBar).not.toBeNull();

    // Mock getBoundingClientRect for the track bar
    vi.spyOn(trackBar, 'getBoundingClientRect').mockReturnValue({
      left: 0, right: 100, width: 100, top: 0, bottom: 4, height: 4, x: 0, y: 0, toJSON: () => {},
    });

    trackBar.dispatchEvent(new MouseEvent('click', { clientX: 50, bubbles: true }));
    expect(mockSeek).toHaveBeenCalledWith(100); // 50% of 200s
  });

  it('does not play after destroy', async () => {
    const player = createPlayer('test');
    player.destroy();

    const li = makeTrackLi('track-1');
    container.appendChild(li);
    await player.play('track-1', li);

    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('does not play if credentials have no token', async () => {
    mockGetCredentials.mockResolvedValue({ token: '', clientId: '', userId: '', requestedScopes: [] });
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('isPlaying returns true when playback state is PLAYING', () => {
    const player = createPlayer('test');
    mockGetPlaybackState.mockReturnValue('PLAYING');
    expect(player.isPlaying()).toBe(true);
  });

  it('isPlaying returns false when playback state is not PLAYING', () => {
    const player = createPlayer('test');
    mockGetPlaybackState.mockReturnValue('IDLE');
    expect(player.isPlaying()).toBe(false);
  });

  it('dispatches tidl-playback-state event on state change', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    const received: { trackId: string | null; state: string }[] = [];
    document.addEventListener('tidl-playback-state', ((e: CustomEvent) => {
      received.push(e.detail);
    }) as EventListener);

    dispatchPlayerEvent('playback-state-change', { state: 'PLAYING' });

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({ trackId: 'track-1', state: 'PLAYING' });
  });

  it('dispatches tidl-playback-state with IDLE on stop', async () => {
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);

    const received: { trackId: string | null; state: string }[] = [];
    document.addEventListener('tidl-playback-state', ((e: CustomEvent) => {
      received.push(e.detail);
    }) as EventListener);

    player.stop();

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({ trackId: 'track-1', state: 'IDLE' });
  });

  it('catches load() errors and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockLoad.mockRejectedValueOnce(new Error('DRM error'));

    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    const received: { trackId: string | null; state: string }[] = [];
    const listener = ((e: CustomEvent) => {
      received.push(e.detail);
    }) as EventListener;
    document.addEventListener('tidl-playback-state', listener);

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    document.removeEventListener('tidl-playback-state', listener);
    expect(player.getCurrentTrackId()).toBeNull();
    expect(container.querySelector('.test-player-bar')).toBeNull();
    expect(li.querySelector('.test-art')?.classList.contains('test-art-playing')).toBe(false);
    expect(mockPlay).not.toHaveBeenCalled();
    expect(received).toContainEqual({ trackId: 'track-1', state: 'IDLE' });
    warnSpy.mockRestore();
  });

  it('catches sdkPlay() errors on initial play and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockPlay.mockRejectedValueOnce(new Error('Autoplay blocked'));

    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    expect(player.getCurrentTrackId()).toBeNull();
    expect(container.querySelector('.test-player-bar')).toBeNull();
    expect(li.querySelector('.test-art')?.classList.contains('test-art-playing')).toBe(false);
    warnSpy.mockRestore();
  });

  it('catches sdkPlay() errors on resume and resets UI state cleanly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    await player.play('track-1', li);
    mockGetPlaybackState.mockReturnValue('NOT_PLAYING');
    mockPlay.mockRejectedValueOnce(new Error('Resume failed'));

    await expect(player.play('track-1', li)).resolves.toBeUndefined();

    expect(player.getCurrentTrackId()).toBeNull();
    expect(container.querySelector('.test-player-bar')).toBeNull();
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

    const player = createPlayer('test');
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

    expect(player.getCurrentTrackId()).toBe('track-b');
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledWith(expect.objectContaining({ productId: 'track-b' }));
    expect(liB.nextElementSibling?.classList.contains('test-player-bar')).toBe(true);
    expect(liA.querySelector('.test-art')?.classList.contains('test-art-playing')).toBe(false);
    expect(liB.querySelector('.test-art')?.classList.contains('test-art-playing')).toBe(true);
  });

  it('ignores stale track A load() resolution and rejection after track B starts', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let rejectLoadA!: (err: unknown) => void;
    const loadA = new Promise<void>((_, rej) => { rejectLoadA = rej; });

    mockLoad
      .mockReturnValueOnce(loadA)
      .mockResolvedValueOnce(undefined);

    const player = createPlayer('test');
    const liA = makeTrackLi('track-a');
    const liB = makeTrackLi('track-b');
    container.append(liA, liB);

    const playA = player.play('track-a', liA);
    await Promise.resolve();
    await Promise.resolve();

    const playB = player.play('track-b', liB);
    await playB;

    // Stale load A rejects after track B is already active
    rejectLoadA(new Error('Network abort'));
    await playA;

    expect(player.getCurrentTrackId()).toBe('track-b');
    expect(liB.nextElementSibling?.classList.contains('test-player-bar')).toBe(true);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('cancels pending load() when stop() is called before load resolves', async () => {
    let resolveLoad!: () => void;
    const pendingLoad = new Promise<void>((res) => { resolveLoad = res; });
    mockLoad.mockReturnValueOnce(pendingLoad);

    const player = createPlayer('test');
    const li = makeTrackLi('track-1');
    container.appendChild(li);

    const playPromise = player.play('track-1', li);
    await Promise.resolve();
    await Promise.resolve();

    player.stop();
    resolveLoad();
    await playPromise;

    expect(player.getCurrentTrackId()).toBeNull();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('shows 30s preview badge and reason tooltip when actualAssetPresentation is PREVIEW', async () => {
    const player = createPlayer('test');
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

    const badge = container.querySelector<HTMLElement>('.test-player-badge')!;
    expect(badge).not.toBeNull();
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('30s preview');
    expect(badge.title).toContain('subscription');
    expect(container.querySelector('.test-player-bar')?.classList.contains('test-player-preview')).toBe(true);
  });

  it('shows generic Preview badge for non-30s preview and hides it for FULL tracks', async () => {
    const player = createPlayer('test');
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

    const badge = container.querySelector<HTMLElement>('.test-player-badge')!;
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
    expect(container.querySelector('.test-player-bar')?.classList.contains('test-player-preview')).toBe(false);
  });
});
