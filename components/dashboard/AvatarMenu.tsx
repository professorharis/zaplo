'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown, LogOut, Settings, User } from 'lucide-react';
import { Avatar } from '@/components/dashboard/Shared';
import { useProfile } from '@/hooks/useProfile';

const FONT_BODY = "'Inter', ui-sans-serif, system-ui, sans-serif";

export type AvatarModalType = 'profile' | 'settings';

interface AvatarMenuProps {
  user: any;
  onLogout: () => void;
  onOpenModal: (type: AvatarModalType) => void;
  /** Full sidebar footer row (name + email) instead of only the circular avatar. */
  expanded?: boolean;
}

function AvatarMenuSkeleton({ expanded }: { expanded: boolean }) {
  if (!expanded) {
    return (
      <div
        className="w-8 h-8 rounded-full bg-stone-200 animate-pulse flex-shrink-0"
        aria-hidden
      />
    );
  }

  return (
    <div
      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-100"
      aria-hidden
    >
      <div className="w-8 h-8 rounded-full bg-stone-200 animate-pulse flex-shrink-0" />
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="h-3 w-24 rounded-md bg-stone-200 animate-pulse" />
        <div className="h-2.5 w-32 rounded-md bg-stone-200/70 animate-pulse" />
      </div>
    </div>
  );
}

export function AvatarMenu({
  user,
  onLogout,
  onOpenModal,
  expanded = false,
}: AvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const profileState = useProfile() as {
    profile: any;
    loading?: boolean;
    isLoading?: boolean;
  };
  const profile = profileState.profile;
  const profileLoading = Boolean(
    profileState.loading ?? profileState.isLoading
  );

  // Close menu on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Show skeleton while Supabase profile is loading so fallback initials never flash first
  if (profileLoading) {
    return <AvatarMenuSkeleton expanded={expanded} />;
  }

  const displayName =
    profile?.name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'User';
  const email = profile?.email || user?.email || '';

  const openModal = (type: AvatarModalType) => {
    onOpenModal(type);
    setOpen(false);
  };

  const rowClass =
    'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium text-stone-700 hover:bg-stone-50 transition-colors';

  return (
    <div className={`relative ${expanded ? 'w-full' : ''}`} ref={ref}>
      {expanded ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-100 hover:bg-slate-100/70 transition-colors outline-none"
        >
          <Avatar name={displayName} src={profile?.avatar_url} size="sm" />
          <div className="flex-1 min-w-0 text-left">
            <p className="text-sm font-semibold text-stone-800 truncate">
              {displayName}
            </p>
            <p className="text-xs text-stone-400 truncate">{email}</p>
          </div>
          <ChevronsUpDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={displayName}
          aria-expanded={open}
          className="rounded-full outline-none"
        >
          <Avatar name={displayName} src={profile?.avatar_url} size="sm" />
        </button>
      )}

      {open && (
        <div
          className="absolute left-0 bottom-full mb-2 w-60 bg-white rounded-2xl z-50 border border-stone-100 shadow-[0_20px_60px_-15px_rgba(20,20,20,0.18)]"
          style={{ fontFamily: FONT_BODY }}
        >
          <div className="px-4 py-3 border-b border-stone-100">
            <p className="text-[12px] text-stone-500 truncate">{email}</p>
          </div>

          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              className={rowClass}
              onClick={() => openModal('profile')}
            >
              <User className="w-4 h-4 text-stone-400" /> Profile
            </button>
            <button
              type="button"
              className={rowClass}
              onClick={() => openModal('settings')}
            >
              <Settings className="w-4 h-4 text-stone-400" /> Settings
            </button>
          </div>

          <div className="h-px bg-stone-100 mx-1.5" />

          <div className="p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className={`${rowClass} text-red-600 hover:bg-red-50`}
            >
              <LogOut className="w-4 h-4" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AvatarMenu;