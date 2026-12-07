'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  Info,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useSettings } from '@/hooks/useSettings';
import { useProfile } from '@/hooks/useProfile';
import { clearAllChats, exportChats, signOut } from '@/lib/db';
import { Avatar } from '@/components/dashboard/Shared';

const FONT_BODY = "'Inter', ui-sans-serif, system-ui, sans-serif";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: any;
  onLogout: () => void;
  onHistoryCleared?: () => void;
}

type TabId = 'general' | 'profile' | 'data' | 'about';

const TABS: {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'data', label: 'Data', icon: Database },
  { id: 'about', label: 'About', icon: Info },
];

const THEME_OPTIONS = [
  { id: 'light' as const, label: 'Light', Icon: Sun },
  { id: 'dark' as const, label: 'Dark', Icon: Moon },
  { id: 'system' as const, label: 'System', Icon: Monitor },
];

export function SettingsModal({
  open,
  onClose,
  user,
  onLogout,
  onHistoryCleared,
}: SettingsModalProps) {
  const { settings, updateSettings } = useSettings();
  const { profile } = useProfile();

  const [tab, setTab] = useState<TabId>('general');
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState<'export' | 'clear' | null>(null);
  const [status, setStatus] = useState('');
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayName =
    profile?.name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'User';
  const email = profile?.email || user?.email || '';

  // Reset modal state only when opened
  useEffect(() => {
    if (!open) return;
    setTab('general');
    setConfirmClear(false);
    setStatus('');
  }, [open]);

  // Clear pending status timer on unmount
  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  // Close confirmation or modal on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmClear && busy !== 'clear') setConfirmClear(false);
      else if (!confirmClear) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, confirmClear, busy]);

  if (!open) return null;

  const flashStatus = (msg: string) => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatus(msg);
    statusTimerRef.current = setTimeout(() => setStatus(''), 2500);
  };

  const handleExportHistory = async () => {
    if (!user?.id) return;
    setBusy('export');
    try {
      const { data, error } = await exportChats(user.id);
      if (error) throw error;

      const blob = new Blob([JSON.stringify(data ?? [], null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zaplo-chat-history.json';
      a.click();
      URL.revokeObjectURL(url);

      flashStatus('Chat history exported');
    } catch (err: any) {
      flashStatus(err?.message || 'Export failed');
    } finally {
      setBusy(null);
    }
  };

  const handleClearHistory = async () => {
    if (!user?.id) return;
    setBusy('clear');
    try {
      const { error } = await clearAllChats(user.id);
      if (error) throw error;
      setConfirmClear(false);
      flashStatus('Chat history cleared');
      onHistoryCleared?.();
    } catch (err: any) {
      flashStatus(err?.message || 'Could not clear history');
    } finally {
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    onClose();
    onLogout();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-0 sm:p-4"
      style={{ fontFamily: FONT_BODY }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      {/* Backdrop (visible on desktop) */}
      <div
        className="hidden sm:block fixed inset-0 bg-stone-900/30 backdrop-blur-[2px]"
        onClick={onClose}
      />

      {/* Full-screen sheet on mobile, centered card on desktop */}
      <div className="relative flex flex-col w-full h-[100dvh] sm:h-auto sm:max-h-[85vh] sm:max-w-[660px] bg-white rounded-none sm:rounded-3xl border-0 sm:border sm:border-stone-100 shadow-none sm:shadow-2xl overflow-hidden animate-[scyraFadeIn_0.16s_ease-out]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-5 pb-3.5 sm:pb-4 border-b border-stone-100 sm:border-b-0 flex-shrink-0">
          <h2 className="text-[18px] font-semibold text-stone-900">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 -mr-2 rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Mobile top tabs + scrollable panel; Desktop left nav + right panel */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row sm:min-h-[340px] px-4 sm:px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 gap-4 sm:gap-7">
          {/* Navigation Tabs */}
          <nav className="flex sm:flex-col gap-1 sm:w-[165px] flex-shrink-0 overflow-x-auto pt-3 sm:pt-0 pb-1 sm:pb-0">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-[13.5px] whitespace-nowrap transition-colors text-left ${
                    active
                      ? 'bg-stone-100 text-stone-900 font-medium'
                      : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900'
                  }`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Tab Panel */}
          <div className="flex-1 min-w-0 overflow-y-auto px-1 sm:px-0">
            {tab === 'general' && (
              <div>
                <p className="text-[13.5px] font-medium text-stone-800 mb-3">
                  Theme
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  {THEME_OPTIONS.map(({ id, label, Icon }) => {
                    const selected = settings.theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => updateSettings({ theme: id })}
                        className={`rounded-2xl border py-3.5 px-2 flex flex-col items-center justify-center gap-1.5 transition-all ${
                          selected
                            ? 'bg-stone-100/90 border-stone-300 text-stone-900 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.03)]'
                            : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px]" strokeWidth={1.7} />
                        <span className="text-[13px] font-medium">{label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="h-px bg-stone-100 my-5" />

                <div className="flex items-center justify-between gap-3 py-1">
                  <span className="text-[13.5px] font-medium text-stone-800">
                    Language
                  </span>
                  <select
                    value={settings.language}
                    onChange={(e) => updateSettings({ language: e.target.value })}
                    className="text-[13px] font-medium text-stone-700 px-3.5 py-1.5 rounded-full border border-stone-200 bg-white outline-none hover:bg-stone-50 focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    <option value="system">System</option>
                    <option value="en">English</option>
                    <option value="ur">اردو</option>
                    <option value="hi">हिन्दी</option>
                    <option value="ar">العربية</option>
                  </select>
                </div>
              </div>
            )}

            {!user && (tab === 'profile' || tab === 'data') && (
              <p className="text-[13.5px] text-stone-500">
                Log in to manage your profile and saved chats.
              </p>
            )}

            {user && tab === 'profile' && (
              <div className="space-y-5">
                <div className="flex items-center gap-3.5 p-3.5 rounded-2xl border border-stone-100 bg-stone-50/60">
                  <Avatar name={displayName} src={profile?.avatar_url} size="md" />
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-stone-900 truncate">
                      {displayName}
                    </p>
                    <p className="text-[13px] text-stone-500 truncate">
                      {email}
                    </p>
                  </div>
                </div>

                <div className="h-px bg-stone-100" />

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-medium text-stone-800">
                      Account session
                    </p>
                    <p className="text-[12.5px] text-stone-500">
                      Sign out of your current Zaplo session.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-medium border border-stone-200 text-stone-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors flex-shrink-0"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign out
                  </button>
                </div>
              </div>
            )}

            {user && tab === 'data' && (
              <div className="divide-y divide-stone-100">
                <div className="flex items-center justify-between gap-4 pb-4">
                  <div>
                    <p className="text-[13.5px] font-medium text-stone-800">
                      Export chat history
                    </p>
                    <p className="text-[12.5px] text-stone-500">
                      Download your saved conversations as JSON.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportHistory()}
                    disabled={busy !== null}
                    className="px-4 py-1.5 rounded-full text-[13px] font-medium border border-stone-200 text-stone-700 hover:bg-stone-50 disabled:opacity-50 transition-colors flex-shrink-0"
                  >
                    {busy === 'export' ? 'Exporting…' : 'Export'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4 pt-4">
                  <div>
                    <p className="text-[13.5px] font-medium text-stone-800">
                      Clear all chats
                    </p>
                    <p className="text-[12.5px] text-stone-500">
                      Permanently delete your saved conversations.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    disabled={busy !== null}
                    className="px-4 py-1.5 rounded-full text-[13px] font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors flex-shrink-0"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {tab === 'about' && (
              <div className="space-y-4">
                <div>
                  <p className="text-[14.5px] font-semibold text-stone-900">
                    Zaplo AI Assistant
                  </p>
                  <p className="text-[13px] text-stone-500 mt-0.5">
                    Your personal AI assistant for writing, coding, planning, and
                    everyday tasks.
                  </p>
                </div>
                <div className="h-px bg-stone-100" />
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-stone-600">Version</span>
                  <span className="text-stone-900 font-medium">1.0.0</span>
                </div>
                <div className="flex items-center gap-4 pt-1 text-[13px]">
                  <a
                    href="/terms"
                    className="text-stone-600 hover:text-stone-900 underline underline-offset-2"
                  >
                    Terms of Service
                  </a>
                  <a
                    href="/privacy"
                    className="text-stone-600 hover:text-stone-900 underline underline-offset-2"
                  >
                    Privacy Policy
                  </a>
                </div>
              </div>
            )}

            {status && (
              <p className="mt-4 text-[12.5px] text-stone-500">{status}</p>
            )}
          </div>
        </div>
      </div>

      {/* Clear History Confirmation Dialog */}
      {confirmClear && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-stone-900/30"
            onClick={() => !busy && setConfirmClear(false)}
          />
          <div className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl border border-stone-100">
            <h3 className="text-[16px] font-semibold text-stone-900 mb-1">
              Clear all chat history?
            </h3>
            <p className="text-[13.5px] text-stone-500 mb-5">
              Every saved chat will be permanently deleted. This can’t be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                disabled={busy === 'clear'}
                className="px-4 py-2 rounded-xl text-[13px] font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                disabled={busy === 'clear'}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                {busy === 'clear' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Clear history
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SettingsModal;