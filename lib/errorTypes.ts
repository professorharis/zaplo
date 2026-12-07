// lib/errorTypes.ts
// Centralized error codes, user-facing copy, and safe error classifiers.

export type ErrorCode =
  | 'offline'
  | 'ai_busy'
  | 'api_error'
  | 'timeout'
  | 'invalid_url'
  | 'scan_failed'
  | 'rate_limit'
  | 'session_expired'
  | 'unknown';

export type ErrorActionType =
  | 'retry'
  | 'dismiss'
  | 'new_scan'
  | 'sign_in'
  | 'ok';

export interface ErrorAction {
  action: ErrorActionType;
  label: string;
}

export interface ErrorContent {
  title: string;
  message: string;
  primary: ErrorAction;
  secondary?: ErrorAction;
}

export const ERROR_CONTENT: Record<ErrorCode, ErrorContent> = {
  offline: {
    title: "You're offline",
    message:
      "We couldn't connect to the internet. Please check your connection and try again.",
    primary: { action: 'retry', label: 'Retry' },
    secondary: { action: 'dismiss', label: 'Dismiss' },
  },
  ai_busy: {
    title: 'Response is taking longer than expected',
    message:
      'Our AI service is currently experiencing high demand. Please try again in a few moments.',
    primary: { action: 'retry', label: 'Retry' },
  },
  api_error: {
    title: 'Unable to complete the request',
    message:
      'Something went wrong while processing your request. Please try again.',
    primary: { action: 'retry', label: 'Retry' },
  },
  timeout: {
    title: 'Request timed out',
    message:
      'The request took longer than expected. Please try again in a moment.',
    primary: { action: 'retry', label: 'Retry' },
    secondary: { action: 'new_scan', label: 'New Chat' },
  },
  invalid_url: {
    title: 'Invalid input',
    message: 'Please check what you entered and try again.',
    primary: { action: 'ok', label: 'OK' },
  },
  scan_failed: {
    title: "Request couldn't be completed",
    message:
      "We couldn't finish processing this content due to an unexpected issue.",
    primary: { action: 'retry', label: 'Retry' },
  },
  rate_limit: {
    title: 'Too many requests',
    message: 'Please wait a moment before trying again.',
    primary: { action: 'ok', label: 'OK' },
  },
  session_expired: {
    title: 'Your session has expired',
    message: 'Please sign in again to continue.',
    primary: { action: 'sign_in', label: 'Sign In' },
  },
  unknown: {
    title: 'Something unexpected happened',
    message: 'Please refresh the page or try again later.',
    primary: { action: 'retry', label: 'Retry' },
  },
};

/** Maps an HTTP status code to a safe user-facing ErrorCode. */
export function codeFromStatus(status: number): ErrorCode {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'session_expired';
  if (status === 408 || status === 504) return 'timeout';
  if (status >= 500) return 'ai_busy';
  return 'api_error';
}

/** Safely extracts a known ErrorCode from an API JSON body. */
export function extractErrorCode(body: unknown): ErrorCode {
  const code = (body as { code?: string } | null)?.code;
  return code && code in ERROR_CONTENT ? (code as ErrorCode) : 'unknown';
}

interface ClassifyInput {
  /** Raw error string inspected only for hints—never displayed to users. */
  rawMessage?: string;
  /** HTTP status code, which takes priority over rawMessage. */
  status?: number;
}

/** Classifies loose error signals (status, network state, message) into an ErrorCode. */
export function classifyError(input: ClassifyInput = {}): ErrorCode {
  const { rawMessage, status } = input;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'offline';
  }

  if (typeof status === 'number') {
    return codeFromStatus(status);
  }

  if (!rawMessage) return 'unknown';

  const msg = rawMessage.toLowerCase();

  if (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('offline')
  ) {
    return 'offline';
  }
  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('abort')
  ) {
    return 'timeout';
  }
  if (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  ) {
    return 'rate_limit';
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('unauthorized') ||
    msg.includes('session')
  ) {
    return 'session_expired';
  }
  if (msg.includes('invalid url') || msg.includes('malformed')) {
    return 'invalid_url';
  }
  if (msg.includes('json') || msg.includes('parse')) {
    return 'scan_failed';
  }
  if (
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('groq')
  ) {
    return 'ai_busy';
  }

  return 'unknown';
}