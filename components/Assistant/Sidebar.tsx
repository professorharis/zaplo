'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ChevronDown,
  Clock,
  LogIn,
  MoreVertical,
  PanelLeft,
  Pencil,
  Pin,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { AvatarMenu } from '@/components/dashboard/AvatarMenu';
import { ZaploLogo } from './Brand';
import type { AuthMode } from './AuthModal';
import type { AvatarModalType } from '@/components/dashboard/AvatarMenu';
import {
  FONT_BODY,
  FONT_HEADING,
  type HistoryEntry,
  type InputType,
} from './types';

const SIDEBAR_BG = 'bg-white';
const BLUE = 'bg-[#3B6BF5] hover:bg-[#2F5BE0]';
const PIN_ACTIVE_CLASS = 'text-stone-500 fill-stone-500';
const ROW_HOVER = 'hover:bg-slate-100/80';
const ROW_ACTIVE = 'bg-[#EAF0FE]';
const ROW_H = 'h-10 md:h-9';
const NAV_ICON_STROKE = 1.5;

// =========================================================================
// Tooltip (black background, white text)
// =========================================================================

type TipSide = 'right' | 'bottom' | 'bottom-end' | 'top';

const TIP_POS: Record<TipSide, string> = {
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  'bottom-end': 'top-full right-0 mt-2',
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
};

function Tooltip({
  label,
  side = 'right',
  disabled = false,
  className = '',
  children,
}: {
  label: string;
  side?: TipSide;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [show, setShow] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const on = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShow(true), 200);
  };
  const off = () => {
    if (timer.current) clearTimeout(timer.current);
    setShow(false);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  return (
    <span
      className={`relative inline-flex ${className}`}
      onMouseEnter={on}
      onMouseLeave={off}
      onFocus={on}
      onBlur={off}
      onMouseDown={off}
    >
      {children}
      {show && !disabled && (
        <span
          role="tooltip"
          className={`hidden md:block pointer-events-none absolute z-[80] whitespace-nowrap rounded-md bg-black px-2.5 py-1.5 text-[12px] font-medium leading-none text-white shadow-[0_4px_14px_rgba(0,0,0,0.25)] ${TIP_POS[side]}`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

// =========================================================================
// Loading Skeletons & Text Helpers
// =========================================================================

function HistorySkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-0.5 py-0.5" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`${ROW_H} px-3 flex items-center rounded-lg`}>
          <div
            className="h-3.5 rounded-md bg-stone-200/80 animate-pulse"
            style={{ width: `${55 + (i % 3) * 15}%` }}
          />
        </div>
      ))}
    </div>
  );
}

function AvatarSkeleton({ expanded = false }: { expanded?: boolean }) {
  if (!expanded) {
    return <div className="w-9 h-9 rounded-full bg-stone-200 animate-pulse" />;
  }
  return (
    <div className="flex items-center gap-2.5 px-1 py-1 w-full">
      <div className="w-9 h-9 rounded-full bg-stone-200 animate-pulse flex-shrink-0" />
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="h-2.5 w-24 rounded-md bg-stone-200 animate-pulse" />
        <div className="h-2 w-14 rounded-md bg-stone-200/70 animate-pulse" />
      </div>
    </div>
  );
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, 'ig'));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-medium text-stone-900">
            {p}
          </span>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  );
}

// =========================================================================
// Search Modal (Ctrl/Cmd + K)
// =========================================================================

function SearchModal({
  open,
  onClose,
  history,
  onSelectHistory,
}: {
  open: boolean;
  onClose: () => void;
  history: HistoryEntry[];
  onSelectHistory: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? history.filter((h) => h.label.toLowerCase().includes(q)) : history;
  }, [history, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open]);

  if (!open) return null;

  const choose = (id: string) => {
    onSelectHistory(id);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (c + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => (c - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[cursor];
      if (target) choose(target.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center pt-[10vh] sm:pt-[12vh] px-3 sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search conversations"
    >
      <div className="absolute inset-0 bg-stone-900/30 backdrop-blur-[1px]" onClick={onClose} />
      <div
        className="relative z-10 w-full max-w-xl bg-white rounded-2xl border border-black/5 shadow-[0_8px_40px_rgba(0,0,0,0.18)] overflow-hidden animate-[scyraFadeIn_0.15s_ease-out]"
        style={{ fontFamily: FONT_BODY }}
      >
        <div className="flex items-center gap-2.5 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-black/5">
          <Search className="w-4 h-4 text-stone-400 flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="flex-1 min-w-0 bg-transparent outline-none border-none text-[16px] sm:text-[14.5px] text-stone-800 placeholder:text-stone-400"
          />
          <Tooltip label="Close" side="bottom-end" className="flex-shrink-0">
            <button
              onClick={onClose}
              aria-label="Close search"
              className="p-1 rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>

        <div ref={listRef} className="max-h-[50vh] overflow-y-auto scyra-scroll py-1.5">
          {filtered.length === 0 ? (
            <p className="px-5 py-6 text-center text-[13px] text-stone-400">No results found</p>
          ) : (
            filtered.map((h, i) => (
              <button
                key={h.id}
                data-idx={i}
                onClick={() => choose(h.id)}
                onMouseMove={() => setCursor(i)}
                className={`w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 text-left transition-colors ${
                  i === cursor ? 'bg-stone-100' : ''
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 text-[14px] text-stone-700">
                  {h.pinned && <Pin className={`w-3 h-3 flex-shrink-0 ${PIN_ACTIVE_CLASS}`} />}
                  <span className="truncate">
                    <Highlight text={h.label} query={query} />
                  </span>
                </span>
                <span className="text-[11.5px] text-stone-400 flex-shrink-0">{h.timestamp}</span>
              </button>
            ))
          )}
        </div>

        <div className="hidden sm:flex items-center gap-4 px-5 py-2 border-t border-black/5 text-[11.5px] text-stone-400">
          <span>↑ ↓ to move</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// History Row Actions Menu
// =========================================================================

function HistoryItemMenu({
  onShare,
  onPin,
  onRename,
  onDelete,
  pinned,
}: {
  onShare: () => void;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
  pinned: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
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

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setOpenUp(rect.top > window.innerHeight / 2);
    }
    setOpen((o) => !o);
  };

  const itemCls =
    'w-full flex items-center gap-2.5 px-3.5 py-2.5 md:py-2 text-[13px] text-stone-700 hover:bg-stone-100 transition-colors';

  return (
    <div className="relative" ref={ref}>
      <Tooltip label="More options" side="bottom-end" disabled={open}>
        <button
          ref={btnRef}
          onClick={handleToggle}
          aria-label="More options"
          aria-haspopup="menu"
          aria-expanded={open}
          className={`p-1.5 rounded-md transition-all flex-shrink-0 focus-visible:opacity-100 ${
            open
              ? 'opacity-100 bg-stone-300/60 text-stone-800'
              : 'md:opacity-0 md:group-hover:opacity-100 text-stone-400 hover:bg-stone-300/50 hover:text-stone-700'
          }`}
        >
          <MoreVertical className="w-4 h-4" />
        </button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          className={`absolute right-0 w-44 bg-white rounded-xl shadow-[0_4px_24px_rgba(0,0,0,0.14)] border border-black/5 py-1.5 z-30 ${
            openUp ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              onShare();
              setOpen(false);
            }}
            className={itemCls}
          >
            <Share2 className="w-4 h-4 text-stone-500" strokeWidth={1.6} /> Share
          </button>
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              onPin();
              setOpen(false);
            }}
            className={itemCls}
          >
            <Pin
              className={`w-4 h-4 ${pinned ? PIN_ACTIVE_CLASS : 'text-stone-500'}`}
              strokeWidth={1.6}
            />
            {pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              onRename();
              setOpen(false);
            }}
            className={itemCls}
          >
            <Pencil className="w-4 h-4 text-stone-500" strokeWidth={1.6} /> Rename
          </button>
          <div className="my-1 h-px bg-black/5" />
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
              setOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 md:py-2 text-[13px] text-red-600 hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.6} /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Collapsed Icon Rail & Expanded Sidebar Contents
// =========================================================================

function RailButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={title} side="right">
      <button
        onClick={onClick}
        aria-label={title}
        className={`w-10 h-10 flex items-center justify-center rounded-lg text-stone-600 ${ROW_HOVER} hover:text-stone-900 transition-colors`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function IconRail({
  onExpand,
  onNewScan,
  onSearch,
  user,
  userLoading,
  onLogout,
  onOpenModal,
  onOpenAuth,
}: any) {
  const isGuest = !userLoading && !user;
  return (
    <div
      className={`w-[60px] xl:w-[64px] flex-shrink-0 ${SIDEBAR_BG} border-r border-slate-100 flex flex-col items-center py-3 xl:py-4 gap-1 transition-all duration-300 ease-in-out h-full`}
    >
      <Tooltip label="Expand sidebar" side="right">
        <button
          onClick={onExpand}
          aria-label="Expand sidebar"
          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-stone-200/60 transition-colors flex-shrink-0"
        >
          <ZaploLogo className="w-8 h-8" />
        </button>
      </Tooltip>
      <div className="h-2 xl:h-3" />
      <Tooltip label="New chat" side="right">
        <button
          onClick={onNewScan}
          aria-label="New chat"
          className={`w-10 h-10 flex items-center justify-center rounded-xl text-white transition-colors ${BLUE}`}
        >
          <Plus className="w-5 h-5" strokeWidth={1.8} />
        </button>
      </Tooltip>
      {!isGuest && (
        <RailButton title="Search chats" onClick={onSearch}>
          <Search className="w-5 h-5" strokeWidth={NAV_ICON_STROKE} />
        </RailButton>
      )}
      <div className="mt-auto flex flex-col items-center gap-1 pb-2">
        {userLoading ? (
          <AvatarSkeleton />
        ) : isGuest ? (
          <RailButton title="Log in" onClick={() => onOpenAuth('login')}>
            <LogIn className="w-5 h-5" strokeWidth={NAV_ICON_STROKE} />
          </RailButton>
        ) : (
          <AvatarMenu user={user} onLogout={onLogout} onOpenModal={onOpenModal} />
        )}
      </div>
    </div>
  );
}

function SidebarContents({
  onToggle,
  onNewScan,
  onSearch,
  user,
  userLoading,
  onLogout,
  onOpenModal,
  history,
  historyLoading,
  activeId,
  onSelectHistory,
  onHistoryShare,
  onHistoryPin,
  onHistoryRename,
  onHistoryDelete,
  onOpenAuth,
  showCollapse = true,
  showSignup = false,
}: any) {
  const isGuest = !userLoading && !user;
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const editingOriginalRef = useRef('');
  const [historyOpen, setHistoryOpen] = useState(true);

  const commitRename = () => {
    const trimmed = editingValue.trim();
    if (editingHistoryId && trimmed && trimmed !== editingOriginalRef.current) {
      onHistoryRename(editingHistoryId, trimmed);
    }
    setEditingHistoryId(null);
  };

  const pinnedItems = (history as HistoryEntry[]).filter((h) => h.pinned);
  const recentItems = (history as HistoryEntry[]).filter((h) => !h.pinned);
  const showSkeleton = historyLoading && (history as HistoryEntry[]).length === 0;

  const renderRow = (h: HistoryEntry) => {
    const isActive = activeId === h.id;
    return (
      <div
        key={h.id}
        className={`group w-full flex items-center gap-1 pl-3 pr-1.5 ${ROW_H} rounded-lg transition-colors ${
          isActive ? ROW_ACTIVE : ROW_HOVER
        }`}
      >
        {editingHistoryId === h.id ? (
          <input
            autoFocus
            value={editingValue}
            onChange={(e) => setEditingValue(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') setEditingHistoryId(null);
            }}
            aria-label="Rename conversation"
            className="flex-1 min-w-0 text-[16px] text-stone-800 bg-white rounded-lg px-2.5 py-1 outline-none border border-stone-200 focus:border-stone-400"
          />
        ) : (
          <button
            onClick={() => onSelectHistory(h.id)}
            aria-current={isActive ? 'page' : undefined}
            className="flex-1 min-w-0 text-left h-full flex items-center"
          >
            <span
              className={`w-full text-[14px] leading-none min-w-0 flex items-center gap-1.5 ${
                isActive ? 'text-stone-900 font-medium' : 'text-stone-700'
              }`}
            >
              {h.pinned && <Pin className={`w-3 h-3 flex-shrink-0 ${PIN_ACTIVE_CLASS}`} />}
              <span
                className="block flex-1 min-w-0 overflow-hidden whitespace-nowrap"
                style={{
                  WebkitMaskImage: 'linear-gradient(to right, #000 calc(100% - 26px), transparent)',
                  maskImage: 'linear-gradient(to right, #000 calc(100% - 26px), transparent)',
                }}
              >
                {h.label}
              </span>
            </span>
          </button>
        )}
        {editingHistoryId !== h.id && (
          <HistoryItemMenu
            pinned={!!h.pinned}
            onShare={() => onHistoryShare(h.id)}
            onPin={() => onHistoryPin(h.id)}
            onRename={() => {
              editingOriginalRef.current = h.label;
              setEditingHistoryId(h.id);
              setEditingValue(h.label);
            }}
            onDelete={() => onHistoryDelete(h.id)}
          />
        )}
      </div>
    );
  };

  const sectionLabel = 'px-3 pt-2.5 pb-1 text-[12px] font-medium text-slate-400';

  return (
    <aside
      className={`w-full md:w-[272px] flex-shrink-0 ${SIDEBAR_BG} border-r border-slate-100 flex flex-col h-full transition-all duration-300 ease-in-out`}
      style={{ fontFamily: FONT_BODY }}
    >
      {/* Brand Header */}
      <div className="pl-4 pr-3 pt-[max(1rem,env(safe-area-inset-top))] pb-3.5 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <ZaploLogo className="w-7 h-7" />
          <span
            className="font-semibold text-slate-900 text-[17px] tracking-tight truncate"
            style={{ fontFamily: FONT_HEADING }}
          >
            Zaplo
          </span>
        </div>
        <Tooltip label={showCollapse ? 'Close sidebar' : 'Close menu'} side="bottom-end" className="flex-shrink-0">
          <button
            onClick={onToggle}
            aria-label={showCollapse ? 'Close sidebar' : 'Close menu'}
            className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
          >
            {showCollapse ? <PanelLeft className="w-[18px] h-[18px]" strokeWidth={1.6} /> : <X className="w-5 h-5" strokeWidth={1.6} />}
          </button>
        </Tooltip>
      </div>

      {/* Primary Actions */}
      <div className="px-3 pb-3 space-y-2 flex-shrink-0">
        <button
          onClick={onNewScan}
          className={`w-full h-10 rounded-xl text-white text-[14px] font-medium flex items-center justify-center gap-2 shadow-[0_1px_2px_rgba(59,107,245,0.3)] transition-colors ${BLUE}`}
        >
          <span className="w-[18px] h-[18px] rounded-full border border-white/80 flex items-center justify-center">
            <Plus className="w-3 h-3" strokeWidth={2.2} />
          </span>
          New chat
        </button>
        {!isGuest && (
          <button
            onClick={onSearch}
            className="w-full h-10 rounded-xl bg-slate-100/80 hover:bg-slate-100 px-3 flex items-center gap-2.5 text-[13.5px] text-slate-500 transition-colors"
          >
            <Search className="w-4 h-4" strokeWidth={1.7} />
            <span className="flex-1 text-left">Search chats</span>
            <kbd className="hidden md:inline text-[11px] text-slate-400 font-sans">Ctrl K</kbd>
          </button>
        )}
      </div>

      {/* Chat History List */}
      <div className="flex-1 min-h-0 overflow-y-auto scyra-scroll px-3 pb-3">
        {isGuest ? null : (
          <>
            <button
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              className="w-full flex items-center gap-2.5 px-2 h-9 rounded-lg text-[14px] font-medium text-slate-800 hover:bg-slate-100/70 transition-colors"
            >
              <Clock className="w-[18px] h-[18px] text-slate-600" strokeWidth={1.6} />
              <span className="flex-1 text-left">History</span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${historyOpen ? '' : '-rotate-90'}`}
              />
            </button>

            {historyOpen && (
              <div className="ml-[18px] pl-1.5 border-l border-slate-200/80 mt-0.5">
                {showSkeleton ? (
                  <HistorySkeletonRows />
                ) : history.length === 0 ? (
                  <p className="px-3 py-2 text-[13.5px] text-slate-400">No conversations yet</p>
                ) : (
                  <>
                    {pinnedItems.length > 0 && (
                      <>
                        <p className={sectionLabel}>Pinned</p>
                        <div className="space-y-0.5">{pinnedItems.map(renderRow)}</div>
                      </>
                    )}
                    {recentItems.length > 0 && (
                      <>
                        <p className={sectionLabel}>Recents</p>
                        <div className="space-y-0.5">{recentItems.map(renderRow)}</div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* User Footer */}
      <div className="px-3 py-3 flex-shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-100">
        {userLoading ? (
          <AvatarSkeleton expanded />
        ) : isGuest ? (
          <div className="flex flex-col gap-2.5 px-0.5">
            <p className="text-[12.5px] leading-snug text-slate-500">
              Log in to save your chat history and continue your conversations on any device.
            </p>
            {showSignup && (
              <button
                onClick={() => onOpenAuth('signup')}
                className={`w-full h-10 rounded-xl text-[14px] font-medium text-white transition-colors ${BLUE}`}
              >
                Sign up
              </button>
            )}
            <button
              onClick={() => onOpenAuth('login')}
              className="w-full h-10 rounded-xl border border-slate-200 bg-white text-[14px] font-medium text-slate-800 hover:bg-slate-50 hover:shadow-sm transition-all"
            >
              Log in
            </button>
            <div className="flex items-center justify-center gap-3 pt-0.5 text-[12px] text-slate-400">
              <a
                href="/terms"
                className="hover:text-slate-600 transition-colors"
              >
                Terms
              </a>
              <span aria-hidden>·</span>
              <a
                href="/privacy"
                className="hover:text-slate-600 transition-colors"
              >
                Privacy
              </a>
            </div>
          </div>
        ) : (
          <AvatarMenu user={user} onLogout={onLogout} onOpenModal={onOpenModal} expanded />
        )}
      </div>
    </aside>
  );
}

// =========================================================================
// Main Sidebar Export (Desktop Rail/Drawer + Mobile Drawer)
// =========================================================================

export interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  onNewScan: () => void;
  onSelectType: (type: InputType) => void;
  user: any;
  userLoading?: boolean;
  onLogout: () => void;
  onOpenModal: (type: AvatarModalType) => void;
  onOpenAuth: (mode: AuthMode) => void;
  history: HistoryEntry[];
  historyLoading?: boolean;
  activeId?: string | null;
  onSelectHistory: (id: string) => void;
  onHistoryShare: (id: string) => void;
  onHistoryPin: (id: string) => void;
  onHistoryRename: (id: string, label: string) => void;
  onHistoryDelete: (id: string) => void;
  onHistoryViewDocument: (id: string) => void;
  onHistoryViewPresentation: (id: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenPanelFullScreen: () => void;
}

export function Sidebar({
  collapsed,
  onToggle,
  onNewScan,
  user,
  userLoading = false,
  onLogout,
  onOpenModal,
  onOpenAuth,
  history,
  historyLoading = false,
  activeId = null,
  onSelectHistory,
  onHistoryShare,
  onHistoryPin,
  onHistoryRename,
  onHistoryDelete,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);

  // Open search modal on Ctrl/Cmd + K
  useEffect(() => {
    if (!user) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [user]);

  // Lock background scroll while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !searchOpen) onCloseMobile();
    };
    window.addEventListener('keydown', handler);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handler);
    };
  }, [mobileOpen, searchOpen, onCloseMobile]);

  return (
    <>
      <div className="hidden md:block h-full">
        {collapsed ? (
          <IconRail
            onExpand={onToggle}
            onNewScan={onNewScan}
            onSearch={() => setSearchOpen(true)}
            user={user}
            userLoading={userLoading}
            onLogout={onLogout}
            onOpenModal={onOpenModal}
            onOpenAuth={onOpenAuth}
          />
        ) : (
          <SidebarContents
            onToggle={onToggle}
            onNewScan={onNewScan}
            onSearch={() => setSearchOpen(true)}
            user={user}
            userLoading={userLoading}
            onLogout={onLogout}
            onOpenModal={onOpenModal}
            history={history}
            historyLoading={historyLoading}
            activeId={activeId}
            onSelectHistory={onSelectHistory}
            onHistoryShare={onHistoryShare}
            onHistoryPin={onHistoryPin}
            onHistoryRename={onHistoryRename}
            onHistoryDelete={onHistoryDelete}
            onOpenAuth={onOpenAuth}
            showCollapse
          />
        )}
      </div>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-stone-900/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden
          />
          <div className="relative z-10 h-[100dvh] w-[78vw] max-w-[300px] shadow-2xl animate-[scyraSlideIn_0.2s_ease-out]">
            <SidebarContents
              onToggle={onCloseMobile}
              onNewScan={() => {
                onNewScan();
                onCloseMobile();
              }}
              onSearch={() => setSearchOpen(true)}
              user={user}
              userLoading={userLoading}
              onLogout={onLogout}
              onOpenModal={(type: AvatarModalType) => {
                onOpenModal(type);
                onCloseMobile();
              }}
              history={history}
              historyLoading={historyLoading}
              activeId={activeId}
              onSelectHistory={(id: string) => {
                onSelectHistory(id);
                onCloseMobile();
              }}
              onHistoryShare={onHistoryShare}
              onHistoryPin={onHistoryPin}
              onHistoryRename={onHistoryRename}
              onHistoryDelete={onHistoryDelete}
              onOpenAuth={(m: AuthMode) => {
                onOpenAuth(m);
                onCloseMobile();
              }}
              showCollapse={false}
              showSignup
            />
          </div>
        </div>
      )}

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        history={history}
        onSelectHistory={(id) => {
          onSelectHistory(id);
          onCloseMobile();
        }}
      />
    </>
  );
}

export default Sidebar;