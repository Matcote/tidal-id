// Stand-in for @tidal-music/player, whose import has side effects (localStorage, network requests).
// Use with: vi.mock('@tidal-music/player', () => import('<path>/setup/player-mock'));
import { vi } from 'vitest';

export const bootstrap = vi.fn();
export const setCredentialsProvider = vi.fn();
export const setEventSender = vi.fn();
export const load = vi.fn().mockResolvedValue(undefined);
export const play = vi.fn().mockResolvedValue(undefined);
export const pause = vi.fn();
export const seek = vi.fn().mockResolvedValue(undefined);
export const reset = vi.fn().mockResolvedValue(undefined);
export const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
export const getAssetPosition = vi.fn().mockReturnValue(0);
export const getPlaybackState = vi.fn().mockReturnValue('IDLE');
