'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowUp,
  CalendarDays,
  Camera,
  Code2,
  FileSearch,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  PenLine,
  Pin,
  Plus,
  Square,
  Globe,
} from 'lucide-react';
import {
  compressImage,
  isDocxFile,
  isPdfFile,
  isTextLikeFile,
  readDocx,
  readPdf,
  readTextFile,
  type TextAttachment,
} from '@/lib/attachments';
import { supabase } from '@/lib/supabase';
import {
  createChat,
  deleteChat,
  getChatWithImages,
  listChats,
  renameChat,
  saveChatMessages,
  setChatPinned,
  type ChatRow,
} from '@/lib/db';
import { useProfile } from '@/hooks/useProfile';
import type { AvatarModalType } from '@/components/dashboard/AvatarMenu';
import { ProfileModal } from '@/components/dashboard/modals/ProfileModal';
import { SettingsModal } from '@/components/dashboard/modals/SettingsModal';
import { ErrorBanner } from '@/components/ErrorCard';

import { Sidebar } from './Sidebar';
import { AuthModal, type AuthMode } from './AuthModal';
import {
  ChatArea,
  DeleteConfirmModal,
  HamburgerIcon,
  HeaderMenu,
  IconTooltip,
  InputAttachmentChip,
  NewChatButton,
  type ChatError,
  type ChatSource,
  type ChatTurn,
  type HudStep,
  type InputAttachmentItem,
  type SuggestionStyle,
} from './ChatArea';
import { ZaploHeroIcon, ZaploLogo } from './Brand';
import { FONT_BODY, FONT_HEADING, getMessageTypography, type HistoryEntry } from './types';

type LiveMessage = ChatTurn;
type AuthSession = Parameters<Parameters<typeof supabase.auth.onAuthStateChange>[0]>[1];

export type InitialMessage = {
  prompt: string;
  image?: string;
  file?: TextAttachment;
  imageOnly?: boolean;
};

const ASK_ENDPOINT = '/api/ask-zaplo';
const EXTRACT_FILE_ENDPOINT = '/api/extract-file';
const TITLE_ENDPOINT = '/api/generate-title';

const AUTO_SCROLL_THRESHOLD_PX = 120;
const HISTORY_SWITCH_SKELETON_MS = 380;
const REQUEST_TIMEOUT_MS = 70000;
const HISTORY_LIMIT = 50;
const SIGNED_IN_HINT = 'zaplo:signed-in';
const HERO_FONT = "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif";

type Capability = {
  id: string;
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  prompt?: string;
  pick?: 'file' | 'image';
};

const CAPABILITIES: Capability[] = [
  { id: 'coding', title: 'Code', icon: Code2, prompt: 'Help me with this code:\n' },
  { id: 'writing', title: 'Write', icon: PenLine, prompt: 'Help me write ' },
  { id: 'docs', title: 'Documents', icon: FileSearch, pick: 'file' },
  { id: 'image', title: 'Images', icon: ImageIcon, pick: 'image' },
  { id: 'planning', title: 'Plan', icon: CalendarDays, prompt: 'Help me plan ' },
  { id: 'study', title: 'Study', icon: GraduationCap, prompt: 'Help me study ' },
];

const MOBILE_LABELS: Record<string, string> = {
  coding: 'Help me debug or write code',
  writing: 'Draft an email or an article',
  docs: 'Summarize a document I upload',
  image: 'Explain what is in an image',
  planning: 'Plan my day and priorities',
  study: 'Help me study a topic',
};

function buildGreeting(rawName: string): string {
  const h = new Date().getHours();
  const dayPart =
    h >= 5 && h < 12
      ? 'Good morning'
      : h >= 12 && h < 17
        ? 'Good afternoon'
        : h >= 17 && h < 22
          ? 'Good evening'
          : 'Hello';
  const withName = [
    `${dayPart}, ${rawName}`,
    `Hey ${rawName}`,
    `Welcome back, ${rawName}`,
    `Good to see you, ${rawName}`,
  ];
  const withoutName = [
    dayPart === 'Hello' ? 'Hello' : dayPart,
    'Welcome back',
    'Ready when you are',
  ];
  const pool = rawName ? withName : withoutName;
  return pool[Math.floor(Math.random() * pool.length)];
}

function deriveTitle(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return 'New chat';
  return t.length > 42 ? t.slice(0, 42).trimEnd() + '…' : t;
}

function ageLabel(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(mins) || mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function getFallbackSuggestions(question = ''): string[] {
  const q = question.toLowerCase();

  if (/code|bug|error|javascript|typescript|react|next\.js|python|program/.test(q)) {
    return ['Show me a simpler approach', 'Explain the code step by step', 'Add an example I can try'];
  }
  if (/email|write|essay|caption|post|letter|cv|resume|cover letter/.test(q)) {
    return ['Make it more professional', 'Give me a shorter version', 'Try a warmer, more natural tone'];
  }
  if (/plan|schedule|routine|goal|week|day|productivity/.test(q)) {
    return ['Break this into daily steps', 'Prioritize the most important tasks', 'Make the plan easier to follow'];
  }
  if (/learn|explain|study|understand|meaning|teach|research/.test(q)) {
    return ['Explain it with a simple example', 'Give me a quick summary', 'Quiz me on the key points'];
  }
  if (/idea|business|startup|marketing|content|design/.test(q)) {
    return ['Explore another direction', 'Turn this into an actionable plan', 'Give me three more ideas'];
  }
  return ['Give me a practical example', 'Explain this in simpler words', 'What should I do next?'];
}

async function fetchChatTitle(question: string): Promise<string | null> {
  try {
    const res = await fetch(TITLE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'chat', content: question.slice(0, 600) }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : null;
  } catch {
    return null;
  }
}

function mapSteps(raw: unknown, stage?: unknown): HudStep[] {
  if (!Array.isArray(raw)) return [];
  const isSearchStage = stage === 'searching';
  return raw
    .map((s) => String(s ?? '').trim())
    .filter(Boolean)
    .map((label): HudStep => ({
      label,
      kind: isSearchStage ? 'search' : 'think',
    }));
}

/** Drops failed, empty replies and the user turn that led to them. */
function cleanThread(thread: ChatTurn[]): ChatTurn[] {
  const failed = (t?: ChatTurn) => !!t && t.role === 'assistant' && !t.content.trim();
  return thread.filter((t, i) => !failed(t) && !(t.role === 'user' && failed(thread[i + 1])));
}

function detectAttachmentKind(file: File): InputAttachmentItem['kind'] {
  if (file.type.startsWith('image/')) return 'image';
  if (isPdfFile(file)) return 'pdf';
  if (isDocxFile(file)) return 'word';
  if (isTextLikeFile(file)) return 'text';
  return 'file';
}

function toTextAttachment(file: { name: string; text: string; truncated?: boolean }): TextAttachment {
  return {
    name: file.name,
    text: file.text,
    truncated: Boolean(file.truncated),
  };
}

async function extractViaServer(file: File): Promise<{ attachment?: TextAttachment; error?: string }> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(EXTRACT_FILE_ENDPOINT, { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (res.ok && typeof data?.text === 'string' && data.text.trim()) {
    return {
      attachment: {
        name: String(data.name || file.name),
        text: data.text.trim(),
        truncated: Boolean(data.truncated),
      },
    };
  }
  return { error: typeof data?.error === 'string' ? data.error : undefined };
}

function mapSources(rawList: unknown): ChatSource[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((x: any) => x && typeof x.url === 'string' && /^https?:\/\//.test(x.url))
    .slice(0, 8)
    .map((x: any) => ({
      title: String(x.title ?? x.url).slice(0, 140),
      url: String(x.url),
      ...(typeof x.siteName === 'string' ? { siteName: x.siteName } : {}),
      ...(typeof x.favicon === 'string' ? { favicon: x.favicon } : {}),
      ...(typeof x.domain === 'string' ? { domain: x.domain } : {}),
      ...(typeof x.snippet === 'string' ? { snippet: x.snippet } : {}),
    }));
}

export const MainArea: React.FC<{ initial?: InitialMessage }> = ({ initial }) => {
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const messagesRef = useRef<LiveMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [shake, setShake] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const webSearchRef = useRef(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [showOfflineBanner, setShowOfflineBanner] = useState(false);

  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<TextAttachment | null>(null);
  const [attachmentChip, setAttachmentChip] = useState<InputAttachmentItem | null>(null);
  const lastAttachmentFileRef = useRef<File | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const [user, setUser] = useState<any>(null);
  const [userLoading, setUserLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  const { profile } = useProfile();
  const [greeting, setGreeting] = useState('');
  const greetingKeyRef = useRef<string | null>(null);

  const [displayHistory, setDisplayHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [switchingHistory, setSwitchingHistory] = useState(false);
  const switchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeModal, setActiveModal] = useState<AvatarModalType | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [lastAuthMode, setLastAuthMode] = useState<AuthMode>('login');

  const openAuth = useCallback((m: AuthMode) => {
    setLastAuthMode(m);
    setAuthMode(m);
  }, []);

  const authPending = userLoading;
  const isGuest = !user && !authPending;

  useEffect(() => {
    setMounted(true);
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingContentRef = useRef('');
  const assistantIndexRef = useRef(-1);
  const initialSentRef = useRef(false);
  const chatSessionRef = useRef(0);
  const titleRef = useRef<Promise<string | null> | null>(null);
  const manualTitleRef = useRef<string | null>(null);

  const hasStartedConversation = messages.length > 0;
  const hasContent = message.trim().length > 0;
  const hasAttachment = !!attachedImage || !!attachedFile;
  const canSend = hasContent || hasAttachment;

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    const off = () => setShowOfflineBanner(true);
    const on = () => setShowOfflineBanner(false);
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    if (typeof navigator !== 'undefined' && !navigator.onLine) setShowOfflineBanner(true);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let resolved = false;

    const applySession = (_event: string, session: AuthSession) => {
      if (!active) return;
      resolved = true;

      try {
        if (session?.user) window.localStorage.setItem(SIGNED_IN_HINT, '1');
        else window.localStorage.removeItem(SIGNED_IN_HINT);
      } catch {
        /* storage blocked */
      }

      setUser(session?.user ?? null);
      setUserLoading(false);
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      applySession(event, session);
    });

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!resolved) applySession('GET_SESSION_FALLBACK', session);
      })
      .catch(() => {
        if (active && !resolved) setUserLoading(false);
      });

    return () => {
      active = false;
      sub?.subscription.unsubscribe();
    };
  }, []);

  const refreshHistory = useCallback(async () => {
    if (!user?.id) {
      setDisplayHistory([]);
      return;
    }
    setHistoryLoading(true);
    try {
      const { data, error } = await listChats(user.id, HISTORY_LIMIT);
      if (error) throw error;
      const mapped: HistoryEntry[] = (data ?? []).map((row) => ({
        id: row.id,
        label: row.title || deriveTitle(String(row.preview ?? '')),
        timestamp: ageLabel(row.updated_at),
        pinned: !!row.pinned,
        raw: row,
      }));
      setDisplayHistory(mapped);
    } catch (err) {
      console.error('Failed to load history:', err);
    } finally {
      setHistoryLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const handleHistoryPinToggle = useCallback(
    async (id: string) => {
      const current = displayHistory.find((h) => h.id === id);
      if (!current) return;
      const nextPinned = !current.pinned;
      setDisplayHistory((prev) =>
        prev.map((h) => (h.id === id ? { ...h, pinned: nextPinned, raw: { ...h.raw, pinned: nextPinned } } : h))
      );
      const { error } = await setChatPinned(id, nextPinned);
      if (error) {
        console.error('Failed to pin chat:', error);
        void refreshHistory();
      }
    },
    [displayHistory, refreshHistory]
  );

  const handleHistoryRename = useCallback(
    async (id: string, label: string) => {
      setDisplayHistory((prev) =>
        prev.map((h) => (h.id === id ? { ...h, label, raw: { ...h.raw, title: label } } : h))
      );
      const { error } = await renameChat(id, label);
      if (error) {
        console.error('Failed to rename chat:', error);
        void refreshHistory();
      }
    },
    [refreshHistory]
  );

  const handleHistoryDeleteRaw = useCallback(
    async (id: string) => {
      setDisplayHistory((prev) => prev.filter((h) => h.id !== id));
      const { error } = await deleteChat(id);
      if (error) {
        console.error('Failed to delete chat:', error);
        void refreshHistory();
      }
    },
    [refreshHistory]
  );

  useEffect(() => {
    if (userLoading) return;
    const rawName = String(
      profile?.name ?? user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? ''
    ).trim();
    const key = `${user?.id ?? 'guest'}:${rawName}`;
    if (greetingKeyRef.current === key) return;
    greetingKeyRef.current = key;
    setGreeting(buildGreeting(rawName));
  }, [userLoading, user, profile?.name]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 180) + 'px';
  }, [message]);

  useEffect(() => {
    if (messages.length === 0) return;
    requestAnimationFrame(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (switchTimeoutRef.current) clearTimeout(switchTimeoutRef.current);
    };
  }, []);

  const isNearBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < AUTO_SCROLL_THRESHOLD_PX;
  }, []);

  const showInputError = useCallback((msg: string) => {
    setInputError(msg);
    setShake(true);
    setTimeout(() => setShake(false), 600);
    setTimeout(() => setInputError((cur) => (cur === msg ? null : cur)), 3500);
  }, []);

  const clearAttachment = useCallback(() => {
    setAttachedImage(null);
    setAttachedFile(null);
    setAttachmentChip(null);
    lastAttachmentFileRef.current = null;
  }, []);

  const attachAnyFile = useCallback(
    async (file: File) => {
      setAttachMenuOpen(false);
      setAttachBusy(true);
      lastAttachmentFileRef.current = file;
      const kind = detectAttachmentKind(file);
      const id = `${file.name}-${file.lastModified}`;

      setAttachmentChip({ id, name: file.name, kind, status: 'uploading' });

      const failAttachment = (errMsg: string) => {
        setAttachedImage(null);
        setAttachedFile(null);
        setAttachmentChip({
          id,
          name: file.name,
          kind,
          status: 'error',
          errorMessage: errMsg,
        });
      };

      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          failAttachment('No internet — tap retry');
          return;
        }

        if (file.type.startsWith('image/')) {
          if (file.size > 20 * 1024 * 1024) {
            clearAttachment();
            return showInputError('That image is too large (max 20 MB).');
          }
          const dataUrl = await compressImage(file);
          setAttachedImage(dataUrl);
          setAttachedFile(null);
          setAttachmentChip({
            id,
            name: file.name,
            kind: 'image',
            previewUrl: dataUrl,
            status: 'ready',
          });
          setInputError(null);
          return;
        }

        if (isPdfFile(file)) {
          if (file.size > 10 * 1024 * 1024) {
            clearAttachment();
            return showInputError('That PDF is too large (max 10 MB).');
          }

          const serverRes = await extractViaServer(file).catch(() => ({
            attachment: undefined,
            error: undefined,
          }));

          if (serverRes.attachment) {
            setAttachedFile(serverRes.attachment);
            setAttachedImage(null);
            setAttachmentChip({ id, name: file.name, kind: 'pdf', status: 'ready' });
            setInputError(null);
            return;
          }

          try {
            const { attachment, pageImage } = await readPdf(file);
            if (attachment) {
              setAttachedFile(attachment);
              setAttachedImage(null);
              setAttachmentChip({ id, name: file.name, kind: 'pdf', status: 'ready' });
              setInputError(null);
              return;
            }
            if (pageImage) {
              setAttachedImage(pageImage);
              setAttachedFile(null);
              setAttachmentChip({
                id,
                name: file.name,
                kind: 'image',
                previewUrl: pageImage,
                status: 'ready',
              });
              setInputError(null);
              return;
            }
          } catch (clientErr) {
            console.warn('Client readPdf fallback failed:', clientErr);
          }

          failAttachment(serverRes.error || "Couldn't read PDF — tap retry");
          return;
        }

        if (isDocxFile(file)) {
          if (file.size > 10 * 1024 * 1024) {
            clearAttachment();
            return showInputError('That document is too large (max 10 MB).');
          }

          const serverRes = await extractViaServer(file).catch(() => ({
            attachment: undefined,
            error: undefined,
          }));

          if (serverRes.attachment) {
            setAttachedFile(serverRes.attachment);
            setAttachedImage(null);
            setAttachmentChip({ id, name: file.name, kind: 'word', status: 'ready' });
            setInputError(null);
            return;
          }

          try {
            const att = await readDocx(file);
            if (att.text) {
              setAttachedFile(att);
              setAttachedImage(null);
              setAttachmentChip({ id, name: file.name, kind: 'word', status: 'ready' });
              setInputError(null);
              return;
            }
          } catch (clientErr) {
            console.warn('Client readDocx fallback failed:', clientErr);
          }

          failAttachment(serverRes.error || 'Could not read document — tap retry');
          return;
        }

        if (isTextLikeFile(file)) {
          if (file.size > 2 * 1024 * 1024) {
            clearAttachment();
            return showInputError('That file is too large (max 2 MB).');
          }
          let att: TextAttachment | null = null;
          try {
            att = await readTextFile(file);
          } catch {
            const txt = (await file.text()).replace(/\u0000/g, '').trim();
            if (txt) att = { name: file.name, text: txt, truncated: false };
          }
          if (!att?.text) {
            failAttachment('File looks empty');
            return;
          }
          setAttachedFile(att);
          setAttachedImage(null);
          setAttachmentChip({ id, name: file.name, kind: 'text', status: 'ready' });
          setInputError(null);
          return;
        }

        clearAttachment();
        showInputError('Supported: images, photos, PDF, Word (.docx) and text files (.txt, .csv, .json, code…).');
      } catch (err: any) {
        console.error('attachAnyFile error:', err);
        failAttachment(err?.message || 'Failed to load — tap retry');
      } finally {
        setAttachBusy(false);
      }
    },
    [clearAttachment, showInputError]
  );

  // Save full turn payload (including image/imagePath/imageOnly/file) so history reloads intact
  const persistChat = useCallback(
    async (thread: LiveMessage[], firstQuestion: string) => {
      try {
        const {
          data: { user: u },
        } = await supabase.auth.getUser();
        if (!u) return;

        const session = chatSessionRef.current;
        const pendingTitle = titleRef.current;
        const messagesToSave = cleanThread(thread).map((m) => ({
          role: m.role,
          content: m.content ?? '',
          suggestions: m.suggestions,
          sources: m.sources,
          ...(m.image ? { image: m.image } : {}),
          ...(m.imagePath ? { imagePath: m.imagePath } : {}),
          ...(m.imageOnly ? { imageOnly: true } : {}),
          ...(m.file ? { file: m.file } : {}),
        }));

        if (activeChatIdRef.current) {
          const { error } = await saveChatMessages(activeChatIdRef.current, messagesToSave);
          if (error) console.error('Failed to update chat:', error);
          else void refreshHistory();
          return;
        }

        const aiTitle = await pendingTitle;
        const title = manualTitleRef.current || aiTitle || deriveTitle(firstQuestion);
        const { data: row, error } = await createChat(u.id, {
          title,
          preview: firstQuestion,
          messages: messagesToSave,
        });
        if (error) throw error;

        if (row && session === chatSessionRef.current) {
          activeChatIdRef.current = row.id;
          setActiveChatId(row.id);
          setCustomTitle(title);

          // Sync generated Storage imagePath back onto live turns
          if (Array.isArray(row.messages)) {
            setMessages((prev) =>
              prev.map((m, i) =>
                row.messages[i]?.imagePath && !m.imagePath
                  ? { ...m, imagePath: row.messages[i].imagePath }
                  : m
              )
            );
          }
        }
        void refreshHistory();
      } catch (e) {
        console.error('Failed to save chat:', e);
      }
    },
    [refreshHistory]
  );

  const handleSend = useCallback(
    async (
      question: string,
      opts?: { image?: string; file?: TextAttachment; imageOnly?: boolean; fileOnly?: boolean }
    ) => {
      const trimmed = question.trim();
      if (!trimmed && !opts?.image && !opts?.file) return;

      const base = messagesRef.current;
      const history = cleanThread(base).map((m) => ({
        role: m.role,
        content: m.content || (m.file ? `📎 ${m.file.name}` : m.image ? '[Image]' : ''),
      }));

      if (base.length === 0) {
        const session = chatSessionRef.current;
        manualTitleRef.current = null;
        titleRef.current = fetchChatTitle(opts?.file ? `${opts.file.name}: ${trimmed}` : trimmed);
        void titleRef.current.then((title) => {
          if (title && session === chatSessionRef.current && !manualTitleRef.current) setCustomTitle(title);
        });
      }

      const hideBubbleText = Boolean(opts?.imageOnly || opts?.fileOnly);
      const userTurn: LiveMessage = {
        role: 'user',
        content: hideBubbleText ? '' : trimmed,
        image: opts?.image,
        imageOnly: hideBubbleText,
        prompt: trimmed,
        file: opts?.file,
      };

      const assistantIndex = base.length + 1;
      assistantIndexRef.current = assistantIndex;
      pendingContentRef.current = '';
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const initialSteps: HudStep[] | undefined = opts?.image
        ? [{ label: 'Analyzing image', kind: 'think' }]
        : opts?.file
          ? [{ label: `Analyzing ${opts.file.name}`, kind: 'think' }]
          : undefined;

      setMessages([...base, userTurn, { role: 'assistant', content: '', streaming: true, steps: initialSteps }]);
      setBusy(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort('timeout'), REQUEST_TIMEOUT_MS);

      const patchAssistant = (patch: Partial<LiveMessage>) =>
        setMessages((prev) => prev.map((m, i) => (i === assistantIndex ? { ...m, ...patch } : m)));

      const flush = () => {
        patchAssistant({ content: pendingContentRef.current, streaming: true });
        if (isNearBottom()) chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        rafRef.current = null;
      };

      let accumulated = '';
      let finalSuggestions: string[] | undefined;
      let finalSuggestionStyle: SuggestionStyle | undefined;
      let finalSources: ChatSource[] | undefined;
      let failed = false;
      let completed = false;

      const fail = (error: ChatError) => {
        failed = true;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        patchAssistant({ content: pendingContentRef.current || accumulated, streaming: false, error });
      };

      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          fail({ code: 'offline' });
          return;
        }

        const res = await fetch(ASK_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: trimmed,
            webSearch: webSearchRef.current,
            image: opts?.image,
            file: opts?.file ? { name: opts.file.name, text: opts.file.text } : undefined,
            history,
          }),
          signal: controller.signal,
        });

        const reader = res.ok ? res.body?.getReader() : null;
        if (!reader) {
          fail(
            res.status === 429
              ? { code: 'rate_limit', retryAfter: Number(res.headers.get('retry-after')) || undefined }
              : { code: 'server' }
          );
          return;
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith('data: ')) continue;
            const payload = t.slice(6);
            if (payload === '[DONE]') continue;
            try {
              const data = JSON.parse(payload);
              if (data.type === 'chunk') {
                accumulated += data.content;
                pendingContentRef.current = accumulated;
                if (rafRef.current === null) rafRef.current = requestAnimationFrame(flush);
              } else if (data.type === 'thinking') {
                patchAssistant({
                  thinking: typeof data.text === 'string' ? data.text : undefined,
                  thinkingLabel: typeof data.label === 'string' ? data.label : undefined,
                  thinkingDurationMs: typeof data.elapsedMs === 'number' ? data.elapsedMs : undefined,
                  thinkingDone: false,
                });
              } else if (data.type === 'thinking_done') {
                patchAssistant({
                  thinkingDone: true,
                  thinkingDurationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined,
                  ...(typeof data.text === 'string' ? { thinking: data.text } : {}),
                });
              } else if (data.type === 'status') {
                const steps = mapSteps(data.steps, data.stage);
                if (steps.length > 0) patchAssistant({ steps });
              } else if (data.type === 'search_hud') {
                const mapped = mapSources(data.sources);
                if (mapped.length > 0) {
                  finalSources = mapped;
                  patchAssistant({ sources: mapped });
                }
              } else if (data.type === 'sources') {
                const mapped = mapSources(data.items ?? data.sources);
                if (mapped.length > 0) {
                  finalSources = mapped;
                  patchAssistant({ sources: mapped });
                }
              } else if (
                data.type === 'suggestions' &&
                Array.isArray(data.suggestions) &&
                data.suggestions.length > 0
              ) {
                finalSuggestions = data.suggestions.slice(0, 3);
                if (
                  data.style === 'cards' ||
                  data.style === 'list' ||
                  data.style === 'plain' ||
                  data.style === 'chips'
                ) {
                  finalSuggestionStyle = data.style;
                }
                patchAssistant({ suggestions: finalSuggestions, suggestionStyle: finalSuggestionStyle });
              } else if (data.type === 'done') {
                completed = true;
                if (rafRef.current !== null) {
                  cancelAnimationFrame(rafRef.current);
                  rafRef.current = null;
                }
                patchAssistant({ content: accumulated, streaming: false });
                const mapped = mapSources(data.sources);
                if (mapped.length > 0) {
                  finalSources = mapped;
                  patchAssistant({ sources: mapped });
                }
              } else if (data.type === 'stream_error') {
                fail(
                  data.code === 'rate_limit'
                    ? { code: 'rate_limit', retryAfter: Number(data.retryAfter) || undefined }
                    : { code: 'server' }
                );
              }
            } catch {
              /* ignore parse errors */
            }
          }
        }

        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (!failed && !completed) {
          if (controller.signal.aborted) patchAssistant({ content: accumulated, streaming: false });
          else fail({ code: 'network' });
        }
      } catch (err) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (!completed) {
          if (controller.signal.reason === 'timeout') {
            fail({ code: 'timeout' });
          } else if (controller.signal.aborted) {
            failed = true;
            patchAssistant({ content: pendingContentRef.current || accumulated, streaming: false });
          } else {
            console.error('Chat failed:', err);
            fail({ code: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'network' });
          }
        }
      } finally {
        clearTimeout(timeoutId);
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }

      if (!failed && accumulated.trim() && user) {
        const stored: LiveMessage[] = [
          ...base,
          userTurn,
          {
            role: 'assistant',
            content: accumulated,
            suggestions: finalSuggestions,
            suggestionStyle: finalSuggestionStyle,
            sources: finalSources,
          },
        ];
        const firstUser = stored.find((m) => m.role === 'user');
        const firstPreview =
          firstUser?.file?.name ??
          (firstUser?.content || (firstUser?.image ? 'Image' : trimmed));
        void persistChat(stored, firstPreview);
      }
    },
    [isNearBottom, persistChat, user]
  );

  const handleRetryTurn = useCallback(
    (index: number) => {
      if (busy) return;
      const thread = messagesRef.current;
      const reply = thread[index];
      const question = thread[index - 1];
      if (!reply || !question || question.role !== 'user') return;
      if (reply.error && index === thread.length - 1) messagesRef.current = thread.slice(0, index - 1);
      void handleSend(question.prompt ?? question.content, {
        image: question.image,
        file: question.file ? toTextAttachment(question.file) : undefined,
        imageOnly: !!question.image && !!question.imageOnly,
        fileOnly: !!question.file && !!question.imageOnly,
      });
    },
    [busy, handleSend]
  );

  useEffect(() => {
    if (!initial || initialSentRef.current || userLoading) return;
    initialSentRef.current = true;
    void handleSend(initial.prompt, {
      image: initial.image,
      file: initial.file,
      imageOnly: initial.imageOnly,
      fileOnly: !!initial.file && !initial.prompt.trim(),
    });
  }, [initial, userLoading, handleSend]);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const idx = assistantIndexRef.current;
    setMessages((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, content: pendingContentRef.current || m.content, streaming: false } : m))
    );
    setBusy(false);
  }, []);

  const handleSuggestionClick = useCallback(
    (text: string) => {
      if (busy) return;
      void handleSend(text);
    },
    [busy, handleSend]
  );

  const handleCapability = useCallback((c: Capability) => {
    if (c.pick === 'file') return docInputRef.current?.click();
    if (c.pick === 'image') return imageInputRef.current?.click();
    if (c.prompt) setMessage(c.prompt);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, []);

  const handleSubmit = useCallback(() => {
    if (busy || attachBusy) return;
    const trimmed = message.trim();
    const image = attachedImage;
    const file = attachedFile;
    if (!trimmed && !image && !file) {
      showInputError('Please type a message first.');
      textareaRef.current?.focus();
      return;
    }
    setMessage('');
    clearAttachment();
    const fallbackQ = image
      ? 'What is in this image?'
      : 'Please analyze this file and summarize its key points.';
    void handleSend(trimmed || fallbackQ, {
      image: image ?? undefined,
      file: file ?? undefined,
      imageOnly: !!image && !trimmed,
      fileOnly: !!file && !trimmed,
    });
  }, [busy, attachBusy, message, attachedImage, attachedFile, clearAttachment, handleSend, showInputError]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    chatSessionRef.current += 1;
    titleRef.current = null;
    manualTitleRef.current = null;
    setMessages([]);
    messagesRef.current = [];
    setBusy(false);
    setMessage('');
    setCustomTitle(null);
    setPinned(false);
    setActiveChatId(null);
    activeChatIdRef.current = null;
    setInputError(null);
    clearAttachment();
    textareaRef.current?.focus();
  }, [clearAttachment]);

  // Load saved chat and resolve signed URLs for any stored imagePath entries
  const handleSelectHistory = useCallback(
    async (id: string) => {
      const entry = displayHistory.find((h) => h.id === id);
      if (!entry) return;

      abortRef.current?.abort();
      chatSessionRef.current += 1;
      const session = chatSessionRef.current;
      titleRef.current = null;
      manualTitleRef.current = null;
      clearAttachment();
      if (switchTimeoutRef.current) clearTimeout(switchTimeoutRef.current);
      setSwitchingHistory(true);

      const row = entry.raw as ChatRow;
      const saved: LiveMessage[] = ((row.messages ?? []) as LiveMessage[]).map((m) => ({
        ...m,
        streaming: false,
      }));

      const thread: LiveMessage[] =
        saved.length > 0 ? saved : row.preview ? [{ role: 'user', content: String(row.preview) }] : [];

      setMessages(thread);
      messagesRef.current = thread;
      setBusy(false);
      setCustomTitle(row.title || deriveTitle(String(row.preview ?? '')));
      setPinned(!!row.pinned);
      setActiveChatId(row.id);
      activeChatIdRef.current = row.id;

      if (saved.some((m) => Boolean(m.imagePath) && !m.image)) {
        const { data: hydrated } = await getChatWithImages(id);
        if (session === chatSessionRef.current && hydrated?.messages) {
          const resolved = hydrated.messages.map((m) => ({
            ...m,
            streaming: false,
          })) as LiveMessage[];
          setMessages(resolved);
          messagesRef.current = resolved;
        }
      }

      if (session === chatSessionRef.current) {
        switchTimeoutRef.current = setTimeout(
          () => setSwitchingHistory(false),
          HISTORY_SWITCH_SKELETON_MS
        );
      }
    },
    [displayHistory, clearAttachment]
  );

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setUser(null);
    handleNewChat();
  };

  const topHeaderLabel = customTitle ?? 'New chat';

  const handleRenameStart = useCallback(() => {
    setRenameValue(topHeaderLabel);
    setRenaming(true);
  }, [topHeaderLabel]);

  const handleRenameCommit = useCallback(() => {
    const t = renameValue.trim();
    if (t) {
      manualTitleRef.current = t;
      setCustomTitle(t);
      if (activeChatId) void handleHistoryRename(activeChatId, t);
    }
    setRenaming(false);
  }, [renameValue, activeChatId, handleHistoryRename]);

  const handlePinToggle = useCallback(() => {
    setPinned((p) => !p);
    if (activeChatId) void handleHistoryPinToggle(activeChatId);
  }, [activeChatId, handleHistoryPinToggle]);

  const shareText = useCallback(async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Zaplo', text });
      } catch {
        /* cancelled */
      }
    } else {
      try {
        await navigator.clipboard.writeText(text);
      } catch (err) {
        console.error('Share failed:', err);
      }
    }
  }, []);

  const handleHeaderShare = useCallback(() => {
    const lastAi = [...messagesRef.current].reverse().find((m) => m.role === 'assistant' && m.content.trim());
    void shareText(lastAi ? lastAi.content.slice(0, 1500) : `Zaplo — ${topHeaderLabel}`);
  }, [shareText, topHeaderLabel]);

  const handleHistoryShare = useCallback(
    (id: string) => {
      const entry = displayHistory.find((h) => h.id === id);
      void shareText(entry ? `Zaplo — ${entry.label}` : 'Zaplo chat');
    },
    [displayHistory, shareText]
  );

  const handleHeaderDelete = useCallback(() => {
    if (activeChatId) setConfirmDeleteId(activeChatId);
    else handleNewChat();
  }, [activeChatId, handleNewChat]);

  const handleConfirmDelete = useCallback(() => {
    if (!confirmDeleteId) return;
    void handleHistoryDeleteRaw(confirmDeleteId);
    if (confirmDeleteId === activeChatId) handleNewChat();
    setConfirmDeleteId(null);
  }, [confirmDeleteId, activeChatId, handleHistoryDeleteRaw, handleNewChat]);

  const handleEditUser = useCallback((content: string) => {
    setMessage(content);
    textareaRef.current?.focus();
  }, []);

  const renderInputBox = () => {
    const typed = getMessageTypography(message);

    const textareaNode = (
      <textarea
        ref={textareaRef}
        value={message}
        dir={typed.dir}
        onChange={(e) => setMessage(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.files?.[0];
          if (pasted) {
            e.preventDefault();
            void attachAnyFile(pasted);
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={isGuest ? 'How can I help you today?' : 'Ask anything'}
        rows={1}
        className="w-full min-w-0 bg-transparent px-4 pt-3.5 pb-1.5 border-none outline-none resize-none text-stone-900 placeholder:text-stone-400 leading-[1.55] text-[15.5px]"
        style={{
          fontFamily: typed.fontFamily,
          minHeight: 48,
          maxHeight: 180,
          overflowY: 'auto',
        }}
      />
    );

    const sendButton = (
      <IconTooltip label={busy ? 'Stop' : 'Send'} align="right">
        <button
          type="button"
          onClick={() => (busy ? handleStop() : handleSubmit())}
          disabled={!busy && !canSend}
          aria-label={busy ? 'Stop' : 'Send'}
          className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-colors duration-150 ${
            busy || canSend
              ? 'bg-[#3B6BF5] hover:bg-[#2F5BE0] cursor-pointer'
              : 'bg-stone-200 cursor-not-allowed'
          }`}
        >
          {busy ? (
            <Square className="w-3.5 h-3.5 text-white" fill="currentColor" strokeWidth={0} />
          ) : (
            <ArrowUp className={`w-4 h-4 ${canSend ? 'text-white' : 'text-stone-400'}`} strokeWidth={2.5} />
          )}
        </button>
      </IconTooltip>
    );

    const plusButton = (
      <div className="relative flex-shrink-0">
        <IconTooltip label="Attach file" align="left">
          <button
            type="button"
            onClick={() => setAttachMenuOpen((o) => !o)}
            aria-label="Attach"
            aria-expanded={attachMenuOpen}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors"
          >
            <Plus className="w-[18px] h-[18px]" strokeWidth={1.7} />
          </button>
        </IconTooltip>
        {attachMenuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setAttachMenuOpen(false)} />
            <div className="absolute bottom-full left-0 mb-2 z-50 w-[205px] rounded-xl bg-white border border-stone-200 shadow-[0_8px_24px_rgba(11,18,32,0.1)] p-1.5 animate-[scyraFadeIn_0.15s_ease-out]">
              {[
                { label: 'Take a photo', Icon: Camera, run: () => cameraInputRef.current?.click() },
                { label: 'Upload image', Icon: ImageIcon, run: () => imageInputRef.current?.click() },
                { label: 'Upload file', Icon: FileText, run: () => docInputRef.current?.click() },
              ].map(({ label, Icon, run }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    run();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] text-stone-800 hover:bg-stone-100 transition-colors text-left"
                >
                  <Icon className="w-[16px] h-[16px] text-stone-500" strokeWidth={1.6} />
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );

    const fileInput = (ref: React.RefObject<HTMLInputElement | null>, accept: string, capture?: boolean) => (
      <input
        ref={ref as React.RefObject<HTMLInputElement>}
        type="file"
        accept={accept}
        {...(capture ? { capture: 'environment' as const } : {})}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void attachAnyFile(f);
        }}
      />
    );

    return (
      <div
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer?.files?.[0];
          if (dropped) void attachAnyFile(dropped);
        }}
        className={`${shake ? 'scyra-shake' : ''} bg-white rounded-[24px] border relative transition-all duration-200 ${
          shake
            ? 'border-red-300 shadow-[0_2px_12px_rgba(239,68,68,0.1)]'
            : 'border-stone-200/90 shadow-[0_2px_14px_rgba(15,23,42,0.05)] focus-within:border-stone-300 focus-within:shadow-[0_4px_22px_rgba(15,23,42,0.08)]'
        }`}
      >
        {fileInput(imageInputRef, 'image/*')}
        {fileInput(cameraInputRef, 'image/*', true)}
        {fileInput(
          docInputRef,
          '.pdf,.docx,.txt,.md,.csv,.tsv,.json,.xml,.html,.htm,.eml,.log,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.cs,.go,.rb,.php,.sh,.sql,.yml,.yaml,.css,text/*'
        )}

        {attachmentChip && (
          <div className="px-3.5 pt-3 flex flex-wrap gap-2">
            <InputAttachmentChip
              item={attachmentChip}
              onRetry={() => {
                if (lastAttachmentFileRef.current) void attachAnyFile(lastAttachmentFileRef.current);
              }}
              onRemove={clearAttachment}
            />
          </div>
        )}

        {textareaNode}

        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1.5">{plusButton}</div>
          <div className="flex items-center gap-1.5">
            <IconTooltip label={webSearch ? 'Web search on' : 'Search the web'}>
              <button
                type="button"
                onClick={() => {
                  webSearchRef.current = !webSearch;
                  setWebSearch(!webSearch);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors ${
                  webSearch
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800'
                }`}
              >
                <Globe className="w-4 h-4" />
                Search
              </button>
            </IconTooltip>
            {sendButton}
          </div>
        </div>
      </div>
    );
  };

  const lastTurn = messages[messages.length - 1];
  const replyComplete =
    !busy &&
    !messages.some((m) => m.streaming) &&
    (!lastTurn || (lastTurn.role === 'assistant' && lastTurn.content.trim().length > 0));
  const showDisclaimer = replyComplete && messages.length > 0;

  const headerBar = (
    <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2 min-h-[56px] sm:min-h-[60px] flex-shrink-0 bg-transparent">
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <IconTooltip label="Open menu" side="bottom" align="left">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open menu"
            className="md:hidden w-10 h-10 -ml-1 rounded-lg text-slate-800 hover:bg-slate-200/50 transition-colors flex-shrink-0 flex items-center justify-center"
          >
            <HamburgerIcon />
          </button>
        </IconTooltip>
        {!hasStartedConversation && (
          <div className="md:hidden flex items-center gap-2 min-w-0">
            <ZaploLogo className="w-7 h-7" />
            <span
              className="text-[18px] font-semibold tracking-tight truncate text-slate-900"
              style={{ fontFamily: FONT_HEADING }}
            >
              Zaplo
            </span>
          </div>
        )}
        {hasStartedConversation && (
          <span
            key={topHeaderLabel}
            className="text-[14.5px] font-medium text-stone-800 truncate animate-[scyraFadeIn_0.35s_ease-out]"
            style={{ fontFamily: FONT_BODY }}
          >
            {topHeaderLabel}
            {pinned && <Pin className="inline-block ml-1.5 w-3 h-3 text-stone-600 fill-stone-600" />}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {isGuest && (
          <div className="hidden md:flex items-center gap-2">
            <button
              onClick={() => openAuth('login')}
              className="h-9 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-medium text-slate-800 hover:bg-slate-50 transition-colors"
            >
              Log in
            </button>
            <button
              onClick={() => openAuth('signup')}
              className="h-9 px-4 rounded-xl bg-[#3B6BF5] hover:bg-[#2F5BE0] text-[13.5px] font-medium text-white transition-colors"
            >
              Sign up
            </button>
          </div>
        )}
        {hasStartedConversation && isGuest && <NewChatButton onClick={handleNewChat} />}
        {hasStartedConversation && !isGuest && (
          <HeaderMenu
            pinned={pinned}
            onShare={handleHeaderShare}
            onNewChat={handleNewChat}
            onRename={handleRenameStart}
            onPin={handlePinToggle}
            onDelete={handleHeaderDelete}
          />
        )}
      </div>
    </div>
  );

  if (!mounted || authPending) return <div className="h-[100dvh] w-full bg-white" />;

  return (
    <div className="flex flex-col h-[100dvh] w-full">
      {showOfflineBanner && (
        <ErrorBanner
          code="offline"
          onDismiss={() => setShowOfflineBanner(false)}
          onRetry={() => window.location.reload()}
        />
      )}

      <div className="flex flex-1 min-h-0 w-full overflow-hidden" style={{ fontFamily: FONT_BODY }}>
        <style jsx global>{`
          @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Noto+Sans+Urdu:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;500;600&display=swap');

          @keyframes scyraFadeIn {
            from { opacity: 0; transform: translateY(4px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes scyraSlideIn {
            from { transform: translateX(-100%); }
            to { transform: translateX(0); }
          }
          @keyframes scyra-shake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-4px); }
            40% { transform: translateX(4px); }
            60% { transform: translateX(-3px); }
            80% { transform: translateX(3px); }
          }
          .scyra-shake { animation: scyra-shake 0.4s ease-in-out; }

          .zaplo-sky-soft {
            background:
              radial-gradient(62% 48% at 50% 48%, rgba(162, 211, 255, 0.72) 0%, rgba(206, 232, 255, 0.45) 45%, rgba(255, 255, 255, 0) 80%),
              radial-gradient(50% 40% at 15% 10%, rgba(205, 234, 255, 0.65) 0%, rgba(255, 255, 255, 0) 70%),
              radial-gradient(45% 38% at 88% 12%, rgba(212, 237, 255, 0.55) 0%, rgba(255, 255, 255, 0) 70%),
              #ffffff;
          }

          .scyra-scroll { scrollbar-width: thin; scrollbar-color: #d6d3d1 transparent; }
          .scyra-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
          .scyra-scroll::-webkit-scrollbar-track { background: transparent; }
          .scyra-scroll::-webkit-scrollbar-thumb { background-color: #d6d3d1; border-radius: 9999px; }
          .scyra-scroll:hover::-webkit-scrollbar-thumb { background-color: #78716c; }
          .scyra-scroll:hover { scrollbar-color: #78716c transparent; }
          .scyra-scroll::-webkit-scrollbar-button { display: none; height: 0; width: 0; }

          @media (prefers-reduced-motion: reduce) {
            * { animation: none !important; transition: none !important; }
          }
        `}</style>

        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed((c) => !c)}
          onNewScan={handleNewChat}
          onSelectType={() => handleNewChat()}
          user={user}
          userLoading={authPending}
          onLogout={handleLogout}
          onOpenModal={setActiveModal}
          onOpenAuth={openAuth}
          history={displayHistory}
          historyLoading={historyLoading}
          activeId={activeChatId}
          onSelectHistory={(id) => void handleSelectHistory(id)}
          onHistoryShare={handleHistoryShare}
          onHistoryPin={(id) => void handleHistoryPinToggle(id)}
          onHistoryRename={(id, label) => void handleHistoryRename(id, label)}
          onHistoryDelete={(id: string) => setConfirmDeleteId(id)}
          onHistoryViewDocument={() => {}}
          onHistoryViewPresentation={() => {}}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onOpenPanelFullScreen={() => {}}
        />

        <div
          className={`flex flex-col min-w-0 min-h-0 flex-1 overflow-hidden transition-colors duration-300 ${
            hasStartedConversation ? 'bg-[#FCFCFC]' : 'zaplo-sky-soft'
          }`}
        >
          {!hasStartedConversation && headerBar}

          {!hasStartedConversation ? (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-between sm:justify-center px-3 sm:px-6 pt-2 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
              <div className="flex-1 sm:flex-initial flex flex-col items-center justify-center w-full max-w-[680px] text-center">
                <ZaploHeroIcon className="w-12 h-12 sm:w-14 sm:h-14 mb-4" />

                <h1
                  className="text-[28px] sm:text-[40px] leading-[1.18] tracking-[-0.028em] font-normal text-slate-900 break-words px-2"
                  style={{ fontFamily: HERO_FONT }}
                >
                  {isGuest ? (
                    <>
                      Meet Zaplo,
                      <span className="block text-slate-500">your personal AI assistant.</span>
                    </>
                  ) : (
                    <>
                      {greeting || 'Welcome back'}
                      <span className="block text-slate-500">What can I help with?</span>
                    </>
                  )}
                </h1>
              </div>

              <div className="w-full max-w-[680px] mt-auto sm:mt-7 flex-shrink-0">
                <div className="sm:hidden mb-2 px-1">
                  {CAPABILITIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleCapability(c)}
                      className="w-full flex items-center gap-3 py-2.5 text-left text-[15px] text-slate-800 [&:nth-child(n+4)]:hidden"
                    >
                      <c.icon className="w-[18px] h-[18px] flex-shrink-0 text-slate-700" strokeWidth={1.6} />
                      <span className="truncate">{MOBILE_LABELS[c.id] ?? c.title}</span>
                    </button>
                  ))}
                </div>

                {renderInputBox()}

                {inputError && (
                  <p role="alert" className="text-[13px] text-red-500 mt-2 ml-3 font-medium">
                    {inputError}
                  </p>
                )}

                <div className="hidden sm:flex flex-wrap items-center justify-center gap-2 mt-3.5">
                  {CAPABILITIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleCapability(c)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/85 hover:bg-white hover:border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors"
                    >
                      <c.icon className="w-[14px] h-[14px] text-[#3B6BF5]" strokeWidth={1.8} />
                      <span>{c.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <ChatArea
              header={headerBar}
              messages={messages}
              switchingHistory={switchingHistory}
              scrollContainerRef={scrollContainerRef}
              chatEndRef={chatEndRef}
              inputError={inputError}
              showDisclaimer={showDisclaimer}
              isMobile={isMobile}
              isGuest={isGuest}
              onEditUser={handleEditUser}
              onSend={(q, opts) =>
                void handleSend(q, {
                  image: opts?.image,
                  file: opts?.file ? toTextAttachment(opts.file) : undefined,
                })
              }
              onSuggestionClick={handleSuggestionClick}
              onRetryTurn={handleRetryTurn}
              getFallbackSuggestions={getFallbackSuggestions}
              chatInput={{
                value: message,
                onChange: setMessage,
                onSubmit: handleSubmit,
                onStop: handleStop,
                onKeyDown: handleKeyDown,
                busy,
                canSend,
                shake,
                textareaRef,
                attachmentChip,
                onRetryAttachment: () => {
                  if (lastAttachmentFileRef.current) void attachAnyFile(lastAttachmentFileRef.current);
                },
                onRemoveAttachment: clearAttachment,
                onAttachFile: (f) => void attachAnyFile(f),
                webSearch,
                onToggleWebSearch: () => {
                  webSearchRef.current = !webSearch;
                  setWebSearch(!webSearch);
                },
              }}
            />
          )}
        </div>

        {renaming && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-5">
            <div className="bg-white rounded-3xl shadow-xl w-full max-w-[400px] p-6" style={{ fontFamily: FONT_BODY }}>
              <h4 className="text-[22px] font-medium text-stone-900 mb-5">Rename</h4>
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && renameValue.trim() && renameValue.trim() !== topHeaderLabel) {
                    handleRenameCommit();
                  }
                  if (e.key === 'Escape') setRenaming(false);
                }}
                className="w-full text-[16px] text-stone-900 bg-white rounded-2xl px-4 py-3.5 outline-none border-2 border-blue-500"
              />
              <div className="grid grid-cols-2 gap-3 mt-5">
                <button
                  onClick={() => setRenaming(false)}
                  className="py-3 rounded-full text-[16px] font-medium text-stone-900 border border-stone-200 hover:bg-stone-50 active:bg-stone-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleRenameCommit}
                  disabled={!renameValue.trim() || renameValue.trim() === topHeaderLabel}
                  className="py-3 rounded-full text-[16px] font-medium text-white bg-stone-900 hover:bg-black disabled:bg-stone-300 disabled:text-white/80 disabled:cursor-not-allowed transition-colors"
                >
                  Rename
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDeleteId && (
          <DeleteConfirmModal
            title="Delete this chat?"
            description="This chat and all its messages will be permanently deleted. This action cannot be undone."
            onCancel={() => setConfirmDeleteId(null)}
            onConfirm={handleConfirmDelete}
          />
        )}

        <ProfileModal open={activeModal === 'profile'} onClose={() => setActiveModal(null)} user={user} />
        <SettingsModal
          open={activeModal === 'settings'}
          onClose={() => setActiveModal(null)}
          user={user}
          onLogout={handleLogout}
          onHistoryCleared={() => {
            void refreshHistory();
            handleNewChat();
          }}
        />

        <AuthModal
          open={authMode !== null}
          mode={authMode ?? lastAuthMode}
          onModeChange={(m) => {
            setLastAuthMode(m);
            setAuthMode(m);
          }}
          onClose={() => setAuthMode(null)}
        />
      </div>
    </div>
  );
};

export default MainArea;