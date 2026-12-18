export type ErrorKind =
  | 'auth'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'invalid_query'
  | 'generic';

export interface FriendlyError {
  kind: ErrorKind;
  message: string;
  diagnostic?: string;
  canOpenSettings: boolean;
  canRetry: boolean;
}

const API_STATUS_RE = /\bAPI error (\d{3})\b/i;

export function toFriendlyError(raw: unknown, status?: number): FriendlyError {
  const rawMessage = extractRawMessage(raw);
  const resolvedStatus = status ?? parseStatusFromMessage(rawMessage);
  const lower = rawMessage.toLowerCase();

  const diagnostic = rawMessage ? { diagnostic: rawMessage } : {};

  if (lower.includes('not authenticated')) {
    return {
      kind: 'auth',
      message: 'Sign in to Tidal in Settings to continue.',
      canOpenSettings: true,
      canRetry: false,
      ...diagnostic,
    };
  }

  if (resolvedStatus === 401) {
    return {
      kind: 'auth',
      message: 'Your Tidal session expired. Reconnect in Settings.',
      canOpenSettings: true,
      canRetry: false,
      ...diagnostic,
    };
  }

  if (resolvedStatus === 403) {
    return {
      kind: 'auth',
      message: 'Tidal denied access. Reconnect in Settings.',
      canOpenSettings: true,
      canRetry: false,
      ...diagnostic,
    };
  }

  if (resolvedStatus === 429) {
    return {
      kind: 'rate_limit',
      message: 'Too many requests. Wait a moment and try again.',
      canOpenSettings: false,
      canRetry: true,
      ...diagnostic,
    };
  }

  if (resolvedStatus !== undefined && resolvedStatus >= 500 && resolvedStatus <= 599) {
    return {
      kind: 'server',
      message: 'Tidal is having trouble right now. Try again shortly.',
      canOpenSettings: false,
      canRetry: true,
      ...diagnostic,
    };
  }

  if (lower.includes('invalid query')) {
    return {
      kind: 'invalid_query',
      message: 'Enter 2–256 characters to search.',
      canOpenSettings: false,
      canRetry: false,
      ...diagnostic,
    };
  }

  if (isNetworkMessage(lower)) {
    return {
      kind: 'network',
      message: 'Network error. Check your connection and try again.',
      canOpenSettings: false,
      canRetry: true,
      ...diagnostic,
    };
  }

  return {
    kind: 'generic',
    message: 'Something went wrong. Please try again.',
    canOpenSettings: false,
    canRetry: true,
    ...diagnostic,
  };
}

export async function openExtensionSettings(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
  } catch (err) {
    console.warn('[tidl] Failed to open settings:', err);
  }
}

function extractRawMessage(raw: unknown): string {
  if (raw instanceof Error) return raw.message.trim();
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object' && 'error' in raw && typeof (raw as { error?: unknown }).error === 'string') {
    return ((raw as { error: string }).error).trim();
  }
  return raw == null ? '' : String(raw).trim();
}

function parseStatusFromMessage(message: string): number | undefined {
  const match = API_STATUS_RE.exec(message);
  if (!match?.[1]) return undefined;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isNetworkMessage(lower: string): boolean {
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('network error') ||
    lower.includes('offline') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('err_network') ||
    lower.includes('message channel closed') ||
    lower.includes('extension context invalidated')
  );
}
