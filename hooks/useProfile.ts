'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { updateProfileFields, type Profile } from '@/lib/db';

export type { Profile };

type AuthUser = NonNullable<
  Parameters<Parameters<typeof supabase.auth.onAuthStateChange>[0]>[1]
>['user'];

// profile === undefined 
// profile === null       
// profile === Profile    
export function useProfile() {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const inFlightUserIdRef = useRef<string | null>(null);

  const loadForUser = useCallback(async (user: AuthUser | null) => {
    setError(null);

    if (!user) {
      inFlightUserIdRef.current = null;
      setProfile(null);
      return;
    }

    if (inFlightUserIdRef.current === user.id) return;
    inFlightUserIdRef.current = user.id;

    try {
      const fromAuth: Profile = {
        id: user.id,
        email: user.email ?? null,
        name:
          (user.user_metadata?.name as string) ??
          (user.user_metadata?.full_name as string) ??
          null,
        username: null,
        avatar_url:
          (user.user_metadata?.avatar_url as string) ??
          (user.user_metadata?.picture as string) ??
          null,
        plan: null,
      };

      const { data, error: fetchError } = await supabase
        .from('profiles')
        .select('id, email, name, username, avatar_url, plan')
        .eq('id', user.id)
        .maybeSingle();

      if (fetchError) {
        setError(fetchError.message);
        setProfile(fromAuth);
        return;
      }

      if (!data) {
        const { error: insertError } = await supabase
          .from('profiles')
          .upsert(
            {
              id: user.id,
              email: fromAuth.email,
              name: fromAuth.name,
              avatar_url: fromAuth.avatar_url,
            },
            { onConflict: 'id', ignoreDuplicates: true }
          );
        if (insertError) setError(insertError.message);
        setProfile({ ...fromAuth, plan: 'Free' });
        return;
      }

      setProfile(data as Profile);
    } finally {
      if (inFlightUserIdRef.current === user.id) {
        inFlightUserIdRef.current = null;
      }
    }
  }, []);

  const fetchProfile = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    await loadForUser(session?.user ?? null);
  }, [loadForUser]);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        inFlightUserIdRef.current = null;
        setProfile(null);
        return;
      }
      // TOKEN_REFRESHED
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        void loadForUser(session?.user ?? null);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, [loadForUser]);

  const updateProfile = useCallback(
    async (updates: Partial<Pick<Profile, 'name' | 'username' | 'avatar_url'>>) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error('Not signed in');

      const { data, error: updateError } = await updateProfileFields(user.id, updates);
      if (updateError || !data) throw updateError ?? new Error('Could not save profile.');
      setProfile(data);
      return data;
    },
    []
  );

  const deleteAccount = useCallback(async () => {
    const res = await fetch('/api/account/delete', { method: 'POST' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.error || 'Failed to delete account');
    }
  }, []);

  return { profile, loading: profile === undefined, error, updateProfile, deleteAccount, refetch: fetchProfile };
}