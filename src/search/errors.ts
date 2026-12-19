import { NOT_SIGNED_IN } from './tidal';

export interface FriendlyError {
  message: string;
  /** What the user can do about it. */
  action: 'settings' | 'retry';
}

export function toFriendlyError(error: unknown): FriendlyError {
  const { message = '', status = 0 } = error as { message?: string; status?: number };

  if (message === NOT_SIGNED_IN) return { message: 'Sign in to Tidal in Settings to continue.', action: 'settings' };
  if (status === 401) return { message: 'Your Tidal session expired. Reconnect in Settings.', action: 'settings' };
  if (status === 403) return { message: 'Tidal denied access. Reconnect in Settings.', action: 'settings' };
  if (status === 429) return { message: 'Too many requests. Wait a moment and try again.', action: 'retry' };
  if (status >= 500) return { message: 'Tidal is having trouble right now. Try again shortly.', action: 'retry' };
  // fetch() reports every network failure as a TypeError
  if (error instanceof TypeError) return { message: 'Network error. Check your connection and try again.', action: 'retry' };
  return { message: 'Something went wrong. Please try again.', action: 'retry' };
}
