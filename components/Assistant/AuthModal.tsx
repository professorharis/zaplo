'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, Mail, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ZaploLogo } from './Brand';
import { FONT_BODY, FONT_HEADING } from './types';

export type AuthMode = 'login' | 'signup';

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const MIN_PASSWORD_LENGTH = 6;

const INPUT_CLASS =
  'w-full bg-white border border-stone-300 rounded-xl py-3 text-[16px] sm:text-[14.5px] text-stone-900 placeholder:text-stone-400 outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-900/5 transition-all';

// Mobile: sheet slides up from the bottom. Desktop: fades in at the center.
const MODAL_CSS = `
  @keyframes zaploSheetUp {
    from { transform: translateY(100%); }
    to { transform: translateY(0); }
  }
  @keyframes zaploModalFade {
    from { opacity: 0; transform: scale(0.98); }
    to { opacity: 1; transform: scale(1); }
  }
  .zaplo-auth-sheet { animation: zaploSheetUp 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
  @media (min-width: 640px) {
    .zaplo-auth-sheet { animation: zaploModalFade 0.18s ease-out; }
  }
`;

function GoogleIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden>
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin h-5 w-5 text-white" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

/** Maps a thrown error to a message the user can act on. */
function toErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (/failed to fetch|network/i.test(message)) {
    return 'Cannot reach the server. Check your internet connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}

/**
 * Login / Sign up window.
 * Mobile: bottom sheet. Desktop: centered dialog.
 */
export function AuthModal({
  open,
  mode,
  onModeChange,
  onClose,
}: {
  open: boolean;
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const isSignup = mode === 'signup';
  const busy = loading || googleLoading;

  // Fresh form every time the window opens.
  useEffect(() => {
    if (!open) return;
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setError('');
    setInfo('');
    setLoading(false);
    setGoogleLoading(false);
  }, [open]);

  // Switching between Login and Sign up clears old messages.
  useEffect(() => {
    setError('');
    setInfo('');
  }, [mode]);

  // Close on Escape and lock page scroll while open.
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setGoogleLoading(true);

    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/` },
      });
      if (oauthError) throw oauthError;
      // On success the browser redirects to Google, so the loading state stays on.
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : toErrorMessage(err));
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (!EMAIL_RE.test(email)) {
      setError('Enter a valid email to continue.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    setLoading(true);
    try {
      if (isSignup) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/` },
        });
        if (signUpError) {
          setError(signUpError.message);
        } else if (data.session) {
          onClose();
        } else {
          setInfo('Account created! Check your email to confirm, then log in.');
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) {
          setError(signInError.message);
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:px-4 sm:py-6">
      <style>{MODAL_CSS}</style>

      <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={isSignup ? 'Sign up' : 'Log in'}
        className="zaplo-auth-sheet relative z-10 w-full sm:max-w-[400px] max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/5 shadow-[0_-8px_40px_rgba(0,0,0,0.18)] sm:shadow-[0_12px_60px_rgba(0,0,0,0.22)] px-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-8"
        style={{ fontFamily: FONT_BODY }}
      >
        {/* Drag handle: mobile only */}
        <div className="sm:hidden mx-auto mb-4 h-1 w-10 rounded-full bg-stone-300" aria-hidden />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3.5 right-4 sm:top-4 p-1.5 rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <header className="flex flex-col items-center text-center">
          <ZaploLogo className="w-11 h-11" />
          <h2
            className="mt-4 text-[22px] font-semibold tracking-tight text-stone-900"
            style={{ fontFamily: FONT_HEADING }}
          >
            {isSignup ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="mt-1 text-[13.5px] text-stone-500">
            {isSignup
              ? 'Save your chats and pick up where you left off.'
              : 'Log in to see your saved chats.'}
          </p>
        </header>

        {error && (
          <div role="alert" className="mt-5 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5 text-[12.5px] text-red-700">
            {error}
          </div>
        )}
        {info && (
          <div role="status" className="mt-5 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2.5 text-[12.5px] text-emerald-800">
            {info}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogle}
          disabled={busy}
          className="mt-6 w-full flex items-center justify-center gap-3 bg-white border border-stone-300 text-stone-900 font-medium py-3 rounded-xl hover:bg-stone-50 active:scale-[0.99] disabled:opacity-60 transition-all text-[14.5px]"
        >
          <GoogleIcon />
          {googleLoading ? 'Redirecting…' : 'Continue with Google'}
        </button>

        <div className="flex items-center gap-4 my-5">
          <div className="flex-1 border-t border-stone-200" />
          <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-widest">or</span>
          <div className="flex-1 border-t border-stone-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" strokeWidth={1.6} />
            <input
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Email"
              className={`${INPUT_CLASS} pl-10 pr-4`}
            />
          </div>

          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSignup ? 'Create a password' : 'Password'}
              aria-label="Password"
              className={`${INPUT_CLASS} pl-4 pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-[#3B6BF5] hover:bg-[#2F5BE0] disabled:opacity-60 text-white font-medium py-3 rounded-xl transition-all active:scale-[0.99] text-[14.5px]"
          >
            {loading ? (
              <Spinner />
            ) : (
              <>
                <span>{isSignup ? 'Sign up with email' : 'Log in with email'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <p className="mt-5 text-center text-[13px] text-stone-500">
          {isSignup ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button
            type="button"
            onClick={() => onModeChange(isSignup ? 'login' : 'signup')}
            className="font-medium text-stone-900 underline underline-offset-2 hover:text-[#3B6BF5] transition-colors"
          >
            {isSignup ? 'Log in' : 'Sign up'}
          </button>
        </p>

        <p className="mt-4 text-center text-[11.5px] leading-snug text-stone-400">
          By continuing, you agree to our{' '}
          <a href="/terms" className="underline hover:text-stone-600">Terms</a> and{' '}
          <a href="/privacy" className="underline hover:text-stone-600">Privacy Policy</a>.
        </p>
      </div>
    </div>
  );
}

export default AuthModal;