'use client';

import React from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import {
  ERROR_CONTENT,
  type ErrorActionType,
  type ErrorCode,
} from '@/lib/errorTypes';

interface ErrorCardProps {
  /** Classified error code mapped to user-friendly copy. */
  code: ErrorCode;
  /** 'compact' uses tighter spacing for inline chat bubbles. */
  variant?: 'default' | 'compact';
  /** Unified handler receiving the semantic action type. */
  onAction?: (action: ErrorActionType) => void;
  /** Optional direct handlers overriding onAction for specific buttons. */
  onRetry?: () => void;
  onDismiss?: () => void;
  onSecondary?: () => void;
}

/**
 * Inline error card that presents calm, user-friendly messaging
 * without exposing raw technical details or stack traces.
 */
export const ErrorCard: React.FC<ErrorCardProps> = ({
  code,
  variant = 'default',
  onAction,
  onRetry,
  onDismiss,
  onSecondary,
}) => {
  const content = ERROR_CONTENT[code] ?? ERROR_CONTENT.unknown;
  const compact = variant === 'compact';

  const handleAction = (action: ErrorActionType, isPrimary: boolean) => {
    if (action === 'retry' && onRetry) return onRetry();
    if (action === 'dismiss' && onDismiss) return onDismiss();
    if (!isPrimary && onSecondary) return onSecondary();
    onAction?.(action);
  };

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 bg-white border border-red-200/70 rounded-2xl shadow-sm ${
        compact ? 'px-3.5 py-3 max-w-md' : 'px-4 sm:px-5 py-4 max-w-xl'
      }`}
    >
      <div
        className={`rounded-full bg-red-50 flex items-center justify-center flex-shrink-0 mt-0.5 ${
          compact ? 'w-6 h-6' : 'w-8 h-8'
        }`}
      >
        <AlertTriangle
          className={compact ? 'w-3 h-3 text-red-500' : 'w-4 h-4 text-red-500'}
        />
      </div>

      <div className="min-w-0 flex-1">
        <p
          className={`font-semibold text-stone-800 ${
            compact ? 'text-[13px]' : 'text-[14px]'
          }`}
        >
          {content.title}
        </p>
        <p
          className={`text-stone-500 mt-1 leading-relaxed ${
            compact ? 'text-[12px]' : 'text-[13px]'
          }`}
        >
          {content.message}
        </p>

        <div className="flex items-center gap-2 mt-3">
          <button
            type="button"
            onClick={() => handleAction(content.primary.action, true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-900 text-white text-[12px] font-medium hover:bg-stone-800 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            {content.primary.label}
          </button>

          {content.secondary && (
            <button
              type="button"
              onClick={() => handleAction(content.secondary!.action, false)}
              className="px-3 py-1.5 rounded-full border border-black/10 text-stone-600 text-[12px] font-medium hover:bg-stone-50 transition-colors"
            >
              {content.secondary.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface ErrorBannerProps {
  /** Classified error code used for fallback copy and primary button label. */
  code: ErrorCode;
  onDismiss: () => void;
  onRetry?: () => void;
  /** Optional custom message overriding the default copy for this error code. */
  message?: string;
}

/**
 * Floating top pill banner for global/transient states (e.g., offline)
 * that are not tied to a single chat message.
 */
export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  code,
  onDismiss,
  onRetry,
  message,
}) => {
  const content = ERROR_CONTENT[code] ?? ERROR_CONTENT.unknown;
  const text = message ?? content.message;

  return (
    <div className="w-full flex justify-center px-4 pt-3 pointer-events-none">
      <div
        role="alert"
        className="pointer-events-auto flex items-center gap-2.5 bg-amber-50 border border-amber-300/70 text-amber-900 rounded-xl shadow-sm px-4 py-2.5 max-w-xl w-full sm:w-auto"
      >
        <AlertTriangle
          className="w-4 h-4 text-amber-500 flex-shrink-0"
          strokeWidth={2.25}
        />
        <span className="text-[13px] leading-snug flex-1">{text}</span>

        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="text-[12.5px] font-semibold underline underline-offset-2 hover:opacity-75 transition-opacity flex-shrink-0"
          >
            {content.primary.label}
          </button>
        )}

        <button
          type="button"
          onClick={onDismiss}
          title="Dismiss"
          aria-label="Dismiss"
          className="flex-shrink-0 text-amber-600/70 hover:text-amber-900 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};