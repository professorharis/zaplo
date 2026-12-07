'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type UserSettings } from '@/lib/db';

export type Settings = UserSettings;

const LOCAL_KEY = 'zaplo:settings';

function readLocal(): Settings {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_SETTINGS;
}

function writeLocal(s: Settings) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
  } catch {}
}

const DARK_QUERY = '(prefers-color-scheme: dark)';
let stopWatchingSystem: (() => void) | null = null;

/** Theme  */
export function applyTheme(theme: Settings['theme']) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  const media = window.matchMedia(DARK_QUERY);

  stopWatchingSystem?.();
  stopWatchingSystem = null;

  if (theme === 'system') {
    el.removeAttribute('data-theme');
    const sync = () => el.classList.toggle('dark', media.matches);
    sync();
    media.addEventListener('change', sync);
    stopWatchingSystem = () => media.removeEventListener('change', sync);
  } else {
    el.setAttribute('data-theme', theme);
    el.classList.toggle('dark', theme === 'dark');
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);

  const load = useCallback(async (uidOverride?: string | null) => {
    setError(null);
    const local = readLocal();
    setSettings(local);
    applyTheme(local.theme);

    let uid = uidOverride;
    if (uid === undefined) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      uid = session?.user?.id ?? null;
    }
    userIdRef.current = uid;

    if (uid) {
      const { data, error: err } = await getSettings(uid);
      if (err) {
        console.error('[useSettings] getSettings error:', err.message);
        setError(err.message);
      } else if (data) {
        setSettings(data);
        writeLocal(data);
        applyTheme(data.theme);
      } else {
        const { error: saveErr } = await saveSettings(uid, local);
        if (saveErr) console.error('[useSettings] initial saveSettings error:', saveErr.message);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        void load(session?.user?.id ?? null);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const updateSettings = useCallback(
    async (updates: Partial<Settings>) => {
      const next = { ...settings, ...updates };
      setSettings(next);
      writeLocal(next);
      if (updates.theme) applyTheme(updates.theme);

      const uid = userIdRef.current;
      if (!uid) return; // guest: 
      const { error: err } = await saveSettings(uid, updates);
      if (err) {
        console.error('[useSettings] saveSettings error:', err.message);
        setError(err.message);
      }
    },
    [settings]
  );

  return { settings, loading, error, updateSettings };
}