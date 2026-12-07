'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  AlertCircle, ArrowUp, Camera, Check, ChevronDown, ChevronRight, Copy, Code,
  Download, FileText, Globe, Image as ImageIcon, Maximize2, MoreVertical, Pencil,
  Pin, Plus, Presentation, RotateCcw, Share2, Square, ThumbsDown, ThumbsUp, Trash2, X,
} from 'lucide-react';
import { FONT_BODY, getMessageTypography, type FollowUpMessage } from './types';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ErrorCard } from '../ErrorCard';
import { classifyError, type ErrorCode, type ErrorAction } from '@/lib/errorTypes';

// =========================================================================
// Public Types & Attachment Helpers
// =========================================================================

export type ChatSource = {
  title: string;
  url: string;
  siteName?: string;
  favicon?: string;
  domain?: string;
  snippet?: string;
};
export type HudStep = { label: string; kind?: 'search' | 'think' };
export type ChatErrorCode = 'offline' | 'network' | 'timeout' | 'rate_limit' | 'server';
export type ChatError = { code: ChatErrorCode; retryAfter?: number };
export type SuggestionStyle = 'cards' | 'list' | 'plain' | 'chips';

export type ChatTurn = FollowUpMessage & {
  streaming?: boolean;
  image?: string;
  imagePath?: string;
  imageOnly?: boolean;
  steps?: HudStep[];
  error?: ChatError;
  prompt?: string;
  file?: { name: string; text: string; truncated?: boolean };
  thinking?: string;
  thinkingLabel?: string;
  thinkingDone?: boolean;
  thinkingDurationMs?: number;
  sources?: ChatSource[];
  suggestionStyle?: SuggestionStyle;
};

export type InputAttachmentItem = {
  id: string;
  name: string;
  kind: 'image' | 'text' | 'pdf' | 'word' | 'file';
  previewUrl?: string;
  status?: 'uploading' | 'ready' | 'error';
  errorMessage?: string;
};

export type ExtractedAttachment = {
  kind: InputAttachmentItem['kind'];
  name: string;
  text?: string;
  previewUrl?: string;
};

const TEXT_FILE_EXTS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm',
  'eml', 'log', 'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp',
  'cs', 'go', 'rb', 'php', 'sh', 'sql', 'yml', 'yaml', 'css',
]);

export function detectAttachmentKind(file: File): InputAttachmentItem['kind'] {
  const type = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (type.startsWith('image/')) return 'image';
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  if (ext === 'docx' || ext === 'doc' || type.includes('wordprocessingml')) return 'word';
  if (type.startsWith('text/') || TEXT_FILE_EXTS.has(ext)) return 'text';
  return 'file';
}

export async function extractAttachmentFile(file: File): Promise<ExtractedAttachment> {
  const kind = detectAttachmentKind(file);
  const name = file.name || 'file';

  if (kind === 'image') {
    const previewUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(file);
    });
    return { kind, name, previewUrl };
  }

  if (kind === 'text') {
    const text = (await file.text()).replace(/\u0000/g, '').trim().slice(0, 24_000);
    if (!text) throw new Error('This text file is empty.');
    return { kind, name, text };
  }

  if (kind === 'pdf' || kind === 'word') {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/extract-file', { method: 'POST', body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.text) {
      throw new Error(data?.error || 'Could not extract text from this file.');
    }
    return { kind, name: data.name || name, text: String(data.text) };
  }

  throw new Error('Unsupported file type. Please upload an image, PDF, DOCX, or text file.');
}

export type ChatInputProps = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  busy: boolean;
  canSend: boolean;
  shake: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  attachmentChip?: InputAttachmentItem | null;
  onRetryAttachment?: (id: string) => void;
  onRemoveAttachment?: (id: string) => void;
  onAttachFile: (f: File) => void;
  webSearch?: boolean;
  onToggleWebSearch?: () => void;
};

export type ChatAreaHeaderProps = {
  title?: string;
  pinned?: boolean;
  isMobile?: boolean;
  onToggleSidebar?: () => void;
  onShare?: () => void;
  onNewChat?: () => void;
  onRename?: () => void;
  onPin?: () => void;
  onDelete?: () => void;
  onOpenDocument?: () => void;
  onOpenPresentation?: () => void;
};

export function resolveChatTitle(
  messages: ChatTurn[],
  savedTitle?: string | null,
  fallback = 'New chat'
): string {
  const firstAi = messages.find((m) => m.role === 'assistant');
  if (!firstAi) return fallback;
  if (firstAi.streaming || firstAi.error || !firstAi.content?.trim()) return fallback;
  return savedTitle?.trim() || fallback;
}

// =========================================================================
// Tooltips, Text Helpers & Markdown
// =========================================================================

const BODY_TEXT = 'text-[15px] sm:text-[16px] leading-[1.65]';
const COLLAPSE_AT = 280;

const PROFESSIONAL_BOX_LANGS = new Set([
  'email', 'proposal', 'letter', 'coverletter', 'cover-letter', 'prompt', 'message', 'draft', 'writing',
]);
const PLAIN_TEXT_LANGS = new Set(['', 'text', 'txt', 'plaintext', 'plain', 'markdown', 'md']);
const VARIANT_RE = /^(.*)-(card|writing|hover|terminal|dark|light|black|white|grey|gray|chips|cards|list|plain|tags)$/;

export const SuggestionContext = React.createContext<((q: string) => void) | null>(null);

/** Hover tooltip with white text on a solid black pill background. */
export function IconTooltip({
  label,
  side = 'top',
  align = 'center',
  children,
}: {
  label: string;
  side?: 'top' | 'bottom';
  align?: 'center' | 'left' | 'right';
  children: React.ReactNode;
}) {
  const posY = side === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5';
  const posX = align === 'right' ? 'right-0' : align === 'left' ? 'left-0' : 'left-1/2 -translate-x-1/2';

  return (
    <span className="relative inline-flex items-center justify-center group/tip">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute ${posY} ${posX} z-50 px-2.5 py-1 rounded-lg bg-black text-white text-[11.5px] font-medium leading-none whitespace-nowrap shadow-md opacity-0 scale-95 group-hover/tip:opacity-100 group-hover/tip:scale-100 transition-all duration-150`}
      >
        {label}
      </span>
    </span>
  );
}

function nodeText(node: any): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  return nodeText(node.props?.children);
}

function stripHiddenPayload(text: string): string {
  return text
    .replace(/\[ATTACHED_FILE_[^\]]*\][\s\S]*?\[\/ATTACHED_FILE_[^\]]*\]/g, '')
    .replace(/\[IMAGE_TASK_NOTE\][\s\S]*?\[\/IMAGE_TASK_NOTE\]/g, '')
    .trim();
}

const lookCounters: Record<string, number> = { items: 2, table: 0 };
function useRotatingLook(kind: string, n: number): number {
  const [i] = useState(() => {
    const v = lookCounters[kind] ?? 0;
    lookCounters[kind] = v + 1;
    return v % n;
  });
  return i;
}

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* ignore */ }
  };
  return { copied, copy };
}

const KEYWORDS = new Set(
  (
    'def class return import from as if elif else for while in not and or is None True False try except finally with lambda pass break continue raise yield async await ' +
    'const let var function new this typeof instanceof export default extends implements interface type enum public private protected static void null undefined true false switch case throw catch do of ' +
    'struct package func go defer select chan fn mut use impl pub match loop self ' +
    'SELECT FROM WHERE INSERT INTO UPDATE DELETE CREATE TABLE JOIN ON GROUP BY ORDER LIMIT VALUES AND OR NOT NULL ' +
    'echo cd ls sudo npm npx pip git docker then fi done'
  ).split(' ')
);
const TYPE_WORDS = new Set('string number boolean bool any unknown never object int float double char long'.split(' '));
const HASH_COMMENT = new Set(['py', 'python', 'bash', 'sh', 'shell', 'zsh', 'yaml', 'yml', 'rb', 'ruby', 'toml', 'dockerfile', 'powershell', 'ps1']);

type Palette = { kw: string; str: string; num: string; fn: string; com: string; type: string; prop: string };
const CODE_PAL: Palette = { kw: '#9333ea', str: '#15803d', num: '#0d9488', fn: '#2563eb', com: '#6b7280', type: '#c2410c', prop: '#0369a1' };

function highlight(code: string, lang: string, pal: Palette): React.ReactNode[] {
  const comment = HASH_COMMENT.has(lang) ? '#[^\\n]*' : lang === 'sql' ? '--[^\\n]*' : '//[^\\n]*|/\\*[\\s\\S]*?\\*/';
  const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|(\\b[A-Za-z_]\\w*\\b)`, 'g');
  const isPy = lang === 'py' || lang === 'python';
  const out: React.ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null; let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [tok, com, str, num, word] = m;
    if (com) out.push(<span key={k++} style={{ color: pal.com, fontStyle: 'italic' }}>{tok}</span>);
    else if (str) out.push(<span key={k++} style={{ color: pal.str }}>{tok}</span>);
    else if (num) out.push(<span key={k++} style={{ color: pal.num }}>{tok}</span>);
    else if (word) {
      const after = code.slice(m.index + tok.length, m.index + tok.length + 4);
      let color: string | undefined;
      if (KEYWORDS.has(word)) color = pal.kw;
      else if (TYPE_WORDS.has(word)) color = pal.type;
      else if (after.startsWith('(')) color = pal.fn;
      else if (/^[A-Z]/.test(word)) color = pal.type;
      else if (!isPy && /^\??\s*:(?!:)/.test(after)) color = pal.prop;
      out.push(color ? <span key={k++} style={{ color }}>{tok}</span> : tok);
    } else out.push(tok);
    last = m.index + tok.length;
    if (tok.length === 0) re.lastIndex++;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

function CopyIconBtn({ copied, onClick, className = '' }: { copied: boolean; onClick: () => void; className?: string }) {
  return (
    <IconTooltip label={copied ? 'Copied' : 'Copy'}>
      <button type="button" onClick={onClick} aria-label="Copy" className={`p-1.5 rounded-lg transition-colors ${className}`}>
        {copied ? <Check className="w-[15px] h-[15px] text-stone-800" strokeWidth={2.2} /> : <Copy className="w-[15px] h-[15px]" strokeWidth={1.7} />}
      </button>
    </IconTooltip>
  );
}

function formatWritingLabel(lang: string): string {
  const l = lang.toLowerCase();
  if (l === 'coverletter' || l === 'cover-letter') return 'Cover Letter';
  if (!l || l === 'text' || l === 'txt' || l === 'plain' || l === 'plaintext' || l === 'md' || l === 'markdown') return 'Text';
  return l.charAt(0).toUpperCase() + l.slice(1);
}

function ProfessionalTextBox({ text, label }: { text: string; label: string }) {
  const { copied, copy } = useCopy(text);
  const [expanded, setExpanded] = useState(false);
  const typography = getMessageTypography(text);
  const subject = /^\s*subject\s*:\s*(.+)\n+/i.exec(text);
  const rest = subject ? text.slice(subject[0].length) : text;

  const header = (closable: boolean) => (
    <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2 border-b border-stone-100 bg-stone-50/70">
      <span className="inline-flex items-center gap-2 text-[13px] font-medium text-stone-600">
        <FileText className="w-[15px] h-[15px] text-stone-400" strokeWidth={1.7} />
        {label}
      </span>
      <span className="flex items-center gap-0.5">
        <CopyIconBtn copied={copied} onClick={copy} className="text-stone-500 hover:bg-stone-200/60" />
        <IconTooltip label={closable ? 'Close' : 'Expand'} align="right">
          <button type="button" onClick={() => setExpanded(!closable)} aria-label={closable ? 'Close' : 'Expand'} className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-200/60 transition-colors">
            {closable ? <X className="w-[15px] h-[15px]" /> : <Maximize2 className="w-[14px] h-[14px]" strokeWidth={1.7} />}
          </button>
        </IconTooltip>
      </span>
    </div>
  );

  const body = (
    <div dir={typography.dir} className="px-4 sm:px-5 py-4" style={{ fontFamily: typography.fontFamily }}>
      {subject && <div className="mb-3 pb-3 border-b border-stone-100 text-[15px] font-semibold text-stone-900 break-words">Subject: {subject[1]}</div>}
      <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.75] text-stone-800">{rest}</div>
    </div>
  );

  return (
    <>
      <div className="my-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_4px_rgba(15,23,42,0.05)]">{header(false)}{body}</div>
      {expanded && (
        <div className="fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-4" onClick={() => setExpanded(false)}>
          <div className="w-full max-w-[720px] max-h-[85vh] overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>{header(true)}{body}</div>
        </div>
      )}
    </>
  );
}

function PlainTextBox({ text }: { text: string }) {
  const { copied, copy } = useCopy(text);
  if (text.length < 120 && !text.includes('\n')) {
    return <p className="mb-4 last:mb-0 leading-[1.7] text-gray-800 whitespace-pre-wrap break-words">{text}</p>;
  }
  return (
    <div className="group relative my-4 rounded-2xl bg-[#f4f4f5] px-4 py-3.5 pr-11">
      <span className="absolute top-2.5 right-2.5">
        <CopyIconBtn copied={copied} onClick={copy} className="text-stone-500 hover:bg-black/5 opacity-75 group-hover:opacity-100" />
      </span>
      <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-stone-800">{text}</div>
    </div>
  );
}

const LANG_EXT: Record<string, string> = {
  ts: 'ts', typescript: 'ts', tsx: 'tsx', js: 'js', javascript: 'js', jsx: 'jsx',
  py: 'py', python: 'py', sh: 'sh', bash: 'sh', shell: 'sh', sql: 'sql', json: 'json',
  html: 'html', css: 'css', yaml: 'yml', yml: 'yml', go: 'go', rust: 'rs', rs: 'rs',
  java: 'java', cpp: 'cpp', c: 'c',
};

function formatCodeLangTitle(lang: string): string {
  const l = (lang || 'code').toLowerCase();
  if (l === 'typescript') return 'Ts';
  if (l === 'javascript') return 'Js';
  return l.charAt(0).toUpperCase() + l.slice(1);
}

function CodeBox({ text, lang }: { text: string; lang: string }) {
  const { copied, copy } = useCopy(text);
  const title = formatCodeLangTitle(lang);
  const ext = LANG_EXT[lang.toLowerCase()] || lang.toLowerCase() || 'txt';

  const handleDownload = () => {
    try {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `zaplo-snippet.${ext}`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  };

  return (
    <div className="my-4 rounded-2xl bg-[#f4f4f5] px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <span className="inline-flex items-center gap-2 text-[13.5px] font-medium text-stone-600"><Code className="w-[15px] h-[15px] text-stone-500" strokeWidth={1.7} /><span>{title}</span></span>
        <div className="flex items-center gap-0.5">
          <IconTooltip label="Download"><button type="button" onClick={handleDownload} aria-label="Download code" className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-black/5 transition-colors"><Download className="w-[15px] h-[15px]" strokeWidth={1.7} /></button></IconTooltip>
          <CopyIconBtn copied={copied} onClick={copy} className="text-stone-500 hover:text-stone-800 hover:bg-black/5" />
        </div>
      </div>
      <pre className="m-0 overflow-x-auto text-[13.5px] leading-[1.7] font-mono text-[#1f2328] whitespace-pre"><code>{highlight(text, lang, CODE_PAL)}</code></pre>
    </div>
  );
}

function SuggestBlock({ text, variant }: { text: string; variant: SuggestionStyle }) {
  const onPick = React.useContext(SuggestionContext);
  const items = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^["“]|["”]$/g, '').trim()).filter(Boolean).slice(0, 3);
  if (items.length === 0) return null;
  if (variant === 'chips') return <div className="my-2 flex flex-wrap gap-2">{items.map((s) => <button key={s} type="button" onClick={() => onPick?.(s)} className="text-left text-[13.5px] leading-snug text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-100 rounded-full px-3.5 py-1.5 transition-colors">{s}</button>)}</div>;
  if (variant === 'cards') return <div className="my-2 flex flex-col gap-2">{items.map((s) => <button key={s} type="button" onClick={() => onPick?.(s)} className="flex items-center justify-between gap-3 text-left text-[14.5px] leading-snug text-stone-800 bg-white rounded-xl px-4 py-3 shadow-[0_2px_10px_rgba(0,0,0,0.07)] hover:shadow-[0_4px_16px_rgba(0,0,0,0.12)] transition-shadow"><span>{s}</span><ChevronRight className="w-4 h-4 text-stone-400 flex-shrink-0" /></button>)}</div>;
  if (variant === 'list') return <div className="my-2 flex flex-col items-start gap-1">{items.map((s) => <button key={s} type="button" onClick={() => onPick?.(s)} className="group inline-flex items-center gap-2 text-left text-[14.5px] leading-snug text-stone-700 hover:text-stone-900 font-medium rounded-lg px-2 py-1 -ml-2 hover:bg-stone-100/80 transition-colors"><span className="text-stone-400 group-hover:text-stone-800 transition-transform group-hover:translate-x-0.5">→</span><span>{s}</span></button>)}</div>;
  return <div className="my-2 flex flex-col items-start gap-1">{items.map((s) => <button key={s} type="button" onClick={() => onPick?.(s)} className="text-left text-[14.5px] leading-snug text-stone-600 hover:text-blue-600 hover:underline underline-offset-2 transition-colors py-0.5">{s}</button>)}</div>;
}

const ITEM_BASES = new Set(['items', 'usernames', 'username', 'handles', 'hashtags', 'titles', 'names', 'tags', 'slogans']);

function CopyItems({ text, variant }: { text: string; variant: 'chips' | 'cards' | 'list' | 'tags' }) {
  const items = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 40);
  const [done, setDone] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const copyOne = async (it: string) => { try { await navigator.clipboard.writeText(it); setDone(it); setTimeout(() => setDone((d) => (d === it ? null : d)), 1400); } catch { /* ignore */ } };
  const copyAll = async () => { try { await navigator.clipboard.writeText(items.join('\n')); setAll(true); setTimeout(() => setAll(false), 1400); } catch { /* ignore */ } };
  const header = (
    <div className="flex items-center justify-between mb-2">
      <span className="text-[12.5px] text-stone-400">Tap to copy</span>
      <button type="button" onClick={copyAll} className="inline-flex items-center gap-1.5 text-[12.5px] text-stone-500 hover:text-stone-900 px-2 py-1 -mr-2 rounded-md hover:bg-stone-100 transition-colors">{all ? <Check className="w-[13px] h-[13px]" strokeWidth={2.4} /> : <Copy className="w-[13px] h-[13px]" />}{all ? 'Copied' : 'Copy all'}</button>
    </div>
  );
  if (variant === 'cards') return <div className="my-4">{header}<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{items.map((it) => <button key={it} type="button" onClick={() => copyOne(it)} className="group flex items-center justify-between gap-3 text-left rounded-xl bg-white px-3.5 py-2.5 shadow-[0_1px_6px_rgba(0,0,0,0.08)] hover:shadow-[0_3px_12px_rgba(0,0,0,0.12)] transition-shadow"><span className="font-mono text-[14px] text-stone-900 truncate">{it}</span>{done === it ? <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" strokeWidth={2.4} /> : <Copy className="w-4 h-4 text-stone-300 group-hover:text-stone-600 flex-shrink-0" />}</button>)}</div></div>;
  if (variant === 'list') return <div className="my-4 rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100 overflow-hidden">{items.map((it, i) => <button key={it} type="button" onClick={() => copyOne(it)} className="group w-full flex items-center gap-3 text-left px-4 py-2.5 hover:bg-stone-50 transition-colors"><span className="w-5 text-[12.5px] text-stone-300 tabular-nums">{i + 1}</span><span className="flex-1 min-w-0 truncate text-[15px] text-stone-900 font-medium">{it}</span><span className="text-[12px] text-stone-400 opacity-0 group-hover:opacity-100 max-sm:opacity-100 transition-opacity">{done === it ? 'Copied' : 'Copy'}</span></button>)}</div>;
  if (variant === 'tags') return <div className="my-4">{header}<div className="flex flex-wrap gap-1.5">{items.map((it) => <button key={it} type="button" onClick={() => copyOne(it)} className="rounded-md bg-stone-900 text-stone-50 hover:bg-black px-2.5 py-1 text-[13.5px] font-mono transition-colors">{done === it ? 'copied ✓' : it}</button>)}</div></div>;
  return <div className="my-4">{header}<div className="flex flex-wrap gap-2">{items.map((it) => <button key={it} type="button" onClick={() => copyOne(it)} className="rounded-full border border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50 px-3.5 py-1.5 text-[14.5px] text-stone-800 transition-colors">{done === it ? 'Copied ✓' : it}</button>)}</div></div>;
}

function RotatingItems({ text, variant }: { text: string; variant?: string }) {
  const i = useRotatingLook('items', 4);
  const v = (['chips', 'cards', 'list', 'tags'] as const).find((x) => x === variant) ?? (['cards', 'chips', 'list', 'tags'] as const)[i];
  return <CopyItems text={text} variant={v} />;
}

function CodeBlock({ children }: { children: any }) {
  const codeEl: any = Array.isArray(children) ? children[0] : children;
  const className: string = codeEl?.props?.className ?? '';
  const raw = (/language-([\w+#-]+)/.exec(className)?.[1] ?? '').toLowerCase();
  const text = nodeText(codeEl).replace(/\n$/, '');
  const vm = raw !== 'plain' ? VARIANT_RE.exec(raw) : null;
  const base = vm ? vm[1] : raw;
  const variant = vm ? vm[2] : '';

  if (base === 'suggest' || base === 'suggestions') {
    const v: SuggestionStyle = variant === 'cards' || variant === 'list' || variant === 'plain' || variant === 'chips' ? variant : 'plain';
    return <SuggestBlock text={text} variant={v} />;
  }
  if (ITEM_BASES.has(base)) return <RotatingItems text={text} variant={variant} />;
  if (PROFESSIONAL_BOX_LANGS.has(base)) return <ProfessionalTextBox text={text} label={formatWritingLabel(base)} />;
  if (PLAIN_TEXT_LANGS.has(base)) {
    if (/^\s*subject\s*:/i.test(text)) return <ProfessionalTextBox text={text} label="Email" />;
    return <PlainTextBox text={text} />;
  }
  return <CodeBox text={text} lang={base} />;
}

function MdTable({ children }: { children: any }) {
  const i = useRotatingLook('table', TABLE_LOOKS.length);
  const v = TABLE_LOOKS[i];
  return <div className={`my-5 overflow-x-auto ${v.wrap}`}><table className={`w-full border-collapse text-[14px] leading-snug text-left text-gray-700 ${v.table}`}>{children}</table></div>;
}

const TABLE_LOOKS: { wrap: string; table: string }[] = [
  { wrap: '', table: '[&_th]:px-2 [&_td]:px-2 [&_th]:py-2 [&_td]:py-1.5 [&_thead]:border-b [&_thead]:border-gray-300 [&_th]:text-gray-900 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-100' },
  { wrap: 'border-y border-gray-300', table: '[&_th]:px-2 [&_td]:px-2 [&_th]:py-2 [&_td]:py-1.5 [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-[11.5px] [&_th]:text-gray-500 [&_thead]:border-b [&_thead]:border-gray-200 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-100 [&_tbody_tr:last-child]:border-b-0' },
  { wrap: 'rounded-lg overflow-hidden', table: '[&_th]:py-2 [&_td]:py-1.5 [&_thead]:bg-gray-100 [&_th]:text-gray-900 [&_tbody_tr:nth-child(even)]:bg-gray-50' },
  { wrap: '', table: 'border border-gray-300 [&_th]:py-2 [&_td]:py-1.5 [&_th]:border [&_th]:border-gray-300 [&_td]:border [&_td]:border-gray-200 [&_thead]:bg-gray-50 [&_th]:text-gray-900' },
  { wrap: 'rounded-md overflow-hidden', table: '[&_th]:py-2 [&_td]:py-1.5 [&_thead]:bg-slate-800 [&_th]:text-slate-50 [&_th]:font-[560] [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-200' },
  { wrap: '', table: '[&_th]:px-2 [&_td]:px-2 [&_th]:py-2 [&_td]:py-1.5 [&_thead]:border-b-2 [&_thead]:border-gray-800 [&_th]:text-gray-900 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-200 [&_td:first-child]:font-[560] [&_td:first-child]:text-gray-900' },
];

export const markdownComponents = {
  strong: ({ children }: any) => <strong className="font-[600] text-gray-900">{children}</strong>,
  em: ({ children }: any) => <em className="italic text-gray-800">{children}</em>,
  p: ({ children }: any) => <p className="mb-4 last:mb-0 leading-[1.7] text-gray-800">{children}</p>,
  ul: ({ children }: any) => <ul className="list-disc pl-6 mb-4 space-y-2 marker:text-gray-400 text-gray-800">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal pl-6 mb-4 space-y-2 marker:text-gray-500 text-gray-800">{children}</ol>,
  li: ({ children }: any) => <li className="leading-[1.7] pl-1 [&>p]:m-0 [&>p]:block [&>ul]:mt-2 [&>ol]:mt-2">{children}</li>,
  blockquote: ({ children }: any) => <blockquote className="border-l-[3px] border-gray-200 pl-4 my-4 text-gray-600 [&>p]:mb-1.5 [&>p:last-child]:mb-0">{children}</blockquote>,
  a: ({ href, children }: any) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-words">{children}</a>,
  h1: ({ children }: any) => <h2 className="text-[19px] font-[600] text-gray-900 mt-7 mb-2.5 first:mt-0 tracking-tight">{children}</h2>,
  h2: ({ children }: any) => <h3 className="text-[17.5px] font-[600] text-gray-900 mt-6 mb-2 first:mt-0 tracking-tight">{children}</h3>,
  h3: ({ children }: any) => <h4 className="text-[16px] font-[600] text-gray-900 mt-5 mb-1.5 first:mt-0">{children}</h4>,
  table: ({ children }: any) => <MdTable>{children}</MdTable>,
  thead: ({ children }: any) => <thead>{children}</thead>,
  tr: ({ children }: any) => <tr>{children}</tr>,
  th: ({ children }: any) => <th className="px-3 py-2 font-[600] text-left align-top whitespace-nowrap">{children}</th>,
  td: ({ children }: any) => <td className="px-3 py-1.5 align-top [&>p]:m-0">{children}</td>,
  code: ({ children }: any) => <code className="bg-gray-100 text-gray-900 px-1.5 py-0.5 rounded-md text-[13.5px] font-mono border border-gray-200 break-words">{children}</code>,
  pre: ({ children }: any) => <CodeBlock>{children}</CodeBlock>,
  hr: () => <hr className="my-6 border-gray-200" />,
};

export function BoldText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) return <strong key={i} className="font-[580] text-stone-900">{part.slice(2, -2)}</strong>;
        const subParts = part.split(/(https?:\/\/[^\s]+)/g);
        return subParts.map((sub, j) => (/^https?:\/\/[^\s]+$/.test(sub) ? <a key={`${i}-${j}`} href={sub} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline hover:text-blue-800 break-all">{sub}</a> : <React.Fragment key={`${i}-${j}`}>{sub}</React.Fragment>));
      })}
    </>
  );
}

function ExpandableText({ text, max = COLLAPSE_AT, className = '' }: { text: string; max?: number; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const typography = getMessageTypography(text);
  const isLong = text.length > max;
  const shown = expanded || !isLong ? text : text.slice(0, max).trimEnd() + '…';
  return (
    <div dir={typography.dir} className={className} style={{ fontFamily: typography.fontFamily }}>
      {shown}
      {isLong && <button onClick={() => setExpanded((e) => !e)} className="ml-1.5 text-stone-500 font-medium text-[13.5px] underline underline-offset-2 hover:text-stone-800 focus:outline-none" style={{ fontFamily: FONT_BODY }}>{expanded ? 'See less' : 'See more'}</button>}
    </div>
  );
}

function TextBubble({ content }: { content: string }) {
  const typography = getMessageTypography(content);
  return (
    <div dir={typography.dir} className="bg-white border border-black/[0.08] rounded-2xl px-4 py-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)]" style={{ fontFamily: typography.fontFamily }}>
      <ExpandableText text={content} max={COLLAPSE_AT} className={`${BODY_TEXT} text-stone-800 whitespace-pre-wrap break-words`} />
    </div>
  );
}

// =========================================================================
// Attachments & Message Bubbles
// =========================================================================

export function InputAttachmentChip({ item, onRetry, onRemove }: { item: InputAttachmentItem; onRetry?: (id: string) => void; onRemove?: (id: string) => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  const isError = item.status === 'error' || imgFailed;
  const isUploading = item.status === 'uploading';

  const removeBtn = onRemove && (
    <span className="absolute -top-1.5 -right-1.5 z-10">
      <IconTooltip label="Remove" align="right">
        <button type="button" onClick={(e) => { e.stopPropagation(); onRemove(item.id); }} aria-label="Remove attachment" className="w-5 h-5 rounded-full bg-stone-900 hover:bg-black text-white shadow-sm ring-2 ring-white flex items-center justify-center transition-transform hover:scale-105">
          <X className="w-3 h-3" strokeWidth={2.5} />
        </button>
      </IconTooltip>
    </span>
  );

  if (item.kind === 'image') {
    return (
      <div className="relative group inline-block flex-shrink-0">
        <div className={`relative w-14 h-14 rounded-2xl overflow-hidden border bg-stone-100 shadow-[0_1px_4px_rgba(15,23,42,0.08)] ${isError ? 'border-red-300' : 'border-black/10'}`}>
          {item.previewUrl && !imgFailed ? <img src={item.previewUrl} alt={item.name} onError={() => setImgFailed(true)} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-stone-400">{isError ? <AlertCircle className="w-5 h-5 text-red-500" /> : <ImageIcon className="w-5 h-5" />}</div>}
          {isUploading && <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px] flex items-center justify-center"><span className="w-6 h-6 rounded-full border-[2.5px] border-white/35 border-t-white animate-spin" /></div>}
          {isError && <button type="button" onClick={() => { setImgFailed(false); onRetry?.(item.id); }} aria-label="Retry upload" className="absolute inset-0 bg-red-950/60 hover:bg-red-950/70 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors"><RotateCcw className="w-3.5 h-3.5" /><span>Retry</span></button>}
        </div>
        {removeBtn}
      </div>
    );
  }

  const docMeta =
    item.kind === 'pdf'
      ? { label: 'PDF', badgeCls: 'bg-red-500/12 text-red-600' }
      : item.kind === 'word'
        ? { label: 'Word', badgeCls: 'bg-blue-500/12 text-blue-600' }
        : item.kind === 'text'
          ? { label: 'Text', badgeCls: 'bg-stone-200/80 text-stone-700' }
          : { label: 'File', badgeCls: 'bg-stone-200/80 text-stone-700' };

  return (
    <div className={`relative group inline-flex items-center gap-2.5 h-14 max-w-[220px] pl-2 pr-3 rounded-2xl border transition-colors shadow-[0_1px_4px_rgba(15,23,42,0.05)] ${isError ? 'border-red-200 bg-red-50/90 text-red-700' : 'border-stone-200/90 bg-stone-50/90 text-stone-800'}`}>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${isError ? 'bg-red-100 text-red-600' : docMeta.badgeCls}`}>
        {isUploading ? <span className="w-4 h-4 rounded-full border-2 border-stone-300 border-t-stone-700 animate-spin" /> : isError ? <AlertCircle className="w-[18px] h-[18px]" /> : <FileText className="w-[18px] h-[18px]" strokeWidth={1.8} />}
      </div>
      <div className="min-w-0 flex-1 pr-1">
        <p className="truncate text-[13px] font-medium leading-tight">{item.name}</p>
        <p className={`text-[11px] leading-tight mt-0.5 truncate ${isError ? 'text-red-600' : 'text-stone-400'}`}>{isUploading ? 'Preparing…' : isError ? item.errorMessage || 'Failed' : docMeta.label}</p>
      </div>
      {isError && <button type="button" onClick={() => onRetry?.(item.id)} className="px-2 py-1 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-[11px] font-medium flex-shrink-0 transition-colors">Retry</button>}
      {removeBtn}
    </div>
  );
}

export function AttachmentPreview({ image, alt = 'Attached image' }: { image: string; alt?: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => { setFailed(false); }, [image]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const resolvedSrc = useMemo(() => {
    if (!retryCount || image.startsWith('data:')) return image;
    const sep = image.includes('?') ? '&' : '?';
    return `${image}${sep}_r=${retryCount}`;
  }, [image, retryCount]);

  if (failed) {
    return (
      <div className="inline-flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-[13px] text-red-700">
        <AlertCircle className="w-4 h-4 flex-shrink-0" />
        <span>Image failed to load</span>
        <button type="button" onClick={() => { setFailed(false); setRetryCount((c) => c + 1); }} className="inline-flex items-center gap-1 rounded-lg bg-white border border-red-200 px-2 py-1 text-[12px] font-medium text-red-700 hover:bg-red-100 transition-colors">
          <RotateCcw className="w-3 h-3" />Retry
        </button>
      </div>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="View image" className="block max-w-full rounded-2xl overflow-hidden border border-black/10 shadow-[0_2px_10px_rgba(0,0,0,0.08)] bg-white cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
        <img src={resolvedSrc} alt={alt} onError={() => setFailed(true)} className="block max-h-[260px] sm:max-h-[300px] w-auto max-w-full object-contain" />
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4 cursor-zoom-out" onClick={() => setOpen(false)}>
          <img src={resolvedSrc} alt={alt} className="max-h-full max-w-full rounded-xl object-contain" />
        </div>
      )}
    </>
  );
}

function AttachmentFileChip({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const badge = ext === 'pdf' ? 'bg-red-500/12 text-red-600' : ext === 'docx' || ext === 'doc' ? 'bg-blue-500/12 text-blue-600' : 'bg-[#F5F4EF] text-stone-600';
  return (
    <div className="inline-flex items-center gap-2.5 max-w-full rounded-2xl border border-black/10 bg-white px-3.5 py-2.5 shadow-[0_1px_4px_rgba(0,0,0,0.05)]">
      <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${badge}`}><FileText className="w-[17px] h-[17px]" strokeWidth={1.6} /></span>
      <span className="text-[14px] text-stone-800 truncate">{name}</span>
    </div>
  );
}

export function UserMessage({ content, image, fileName, onEdit, onRetry }: { content: string; image?: string; fileName?: string; label?: string; onEdit: () => void; onRetry: () => void }) {
  const [copied, setCopied] = useState(false);
  const visibleText = stripHiddenPayload(content);
  const handleCopy = async () => { try { await navigator.clipboard.writeText(visibleText || fileName || ''); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } };
  const btn = 'p-1.5 rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition-colors';

  return (
    <div className="w-full space-y-2">
      {image && <div className="flex justify-end"><AttachmentPreview image={image} /></div>}
      {fileName && <div className="flex justify-end"><AttachmentFileChip name={fileName} /></div>}
      {visibleText.length > 0 && <TextBubble content={visibleText} />}
      <div className="flex items-center gap-1 mt-1.5 justify-end">
        <IconTooltip label={copied ? 'Copied' : 'Copy'}><button type="button" onClick={handleCopy} aria-label="Copy" className={btn}>{copied ? <Check className="w-[15px] h-[15px] text-stone-900" strokeWidth={2.5} /> : <Copy className="w-[15px] h-[15px]" />}</button></IconTooltip>
        <IconTooltip label="Edit"><button type="button" onClick={onEdit} aria-label="Edit" className={btn}><Pencil className="w-[15px] h-[15px]" /></button></IconTooltip>
        <IconTooltip label="Retry" align="right"><button type="button" onClick={onRetry} aria-label="Retry" className={btn}><RotateCcw className="w-[15px] h-[15px]" /></button></IconTooltip>
      </div>
    </div>
  );
}

export function ResponseActions({ getCopyText, onRetry, onFeedback }: { getCopyText: () => string; onRetry: () => void; onFeedback?: (type: 'up' | 'down') => void }) {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const handleCopy = useCallback(async () => { try { await navigator.clipboard.writeText(getCopyText()); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (err) { console.error('Copy failed:', err); } }, [getCopyText]);
  const handleFeedback = (type: 'up' | 'down') => { const next = feedback === type ? null : type; setFeedback(next); onFeedback?.(next as 'up' | 'down'); };
  const base = 'p-1.5 rounded-md transition-colors';
  const idle = 'text-stone-400 hover:bg-stone-100 hover:text-stone-700';
  const on = 'text-stone-900 bg-stone-100';

  return (
    <div className="flex items-center gap-0.5 pt-1 -ml-1.5 animate-[scyraFadeIn_0.2s_ease-out]">
      <IconTooltip label={copied ? 'Copied' : 'Copy'} align="left"><button type="button" onClick={handleCopy} aria-label="Copy" className={`relative ${base} ${idle}`}>{copied ? <Check className="w-[15px] h-[15px] text-stone-900" strokeWidth={2.5} /> : <Copy className="w-[15px] h-[15px]" />}</button></IconTooltip>
      <IconTooltip label="Retry"><button type="button" onClick={onRetry} aria-label="Retry" className={`${base} ${idle}`}><RotateCcw className="w-[15px] h-[15px]" /></button></IconTooltip>
      <IconTooltip label="Good response"><button type="button" onClick={() => handleFeedback('up')} aria-label="Good response" className={`${base} ${feedback === 'up' ? on : idle}`}><ThumbsUp className="w-[15px] h-[15px]" /></button></IconTooltip>
      <IconTooltip label="Bad response"><button type="button" onClick={() => handleFeedback('down')} aria-label="Bad response" className={`${base} ${feedback === 'down' ? on : idle}`}><ThumbsDown className="w-[15px] h-[15px]" /></button></IconTooltip>
    </div>
  );
}

// =========================================================================
// Header Navigation & Menus
// =========================================================================

export function ChatHeaderMenu({ onRename, onPin, onDelete, onOpenDocument, onOpenPresentation, pinned }: { onRename: () => void; onPin: () => void; onDelete: () => void; onOpenDocument: () => void; onOpenPresentation: () => void; pinned: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <IconTooltip label="More options" side="bottom" align="left">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-label="More options" className={`p-1 rounded-md transition-colors flex items-center justify-center ${open ? 'bg-stone-200/70 text-stone-800' : 'text-stone-400 hover:bg-stone-200/60 hover:text-stone-700'}`}>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
      </IconTooltip>
      {open && (
        <div className="absolute left-0 top-full mt-1 w-48 bg-white border border-black/10 rounded-lg shadow-lg py-1 z-20">
          <button onClick={() => { onOpenDocument(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-stone-700 hover:bg-stone-100 transition-colors"><span className="w-3.5 text-center">📄</span> View Document</button>
          <button onClick={() => { onOpenPresentation(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-stone-700 hover:bg-stone-100 transition-colors"><span className="w-3.5 text-center">📊</span> View Presentation</button>
          <div className="my-1 h-px bg-black/10" />
          <button onClick={() => { onPin(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-stone-700 hover:bg-stone-100 transition-colors"><Pin className={`w-3.5 h-3.5 ${pinned ? 'text-stone-800 fill-stone-800' : 'text-stone-500'}`} />{pinned ? 'Unpin' : 'Pin'}</button>
          <button onClick={() => { onRename(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-stone-700 hover:bg-stone-100 transition-colors"><Pencil className="w-3.5 h-3.5 text-stone-500" /> Rename</button>
          <div className="my-1 h-px bg-black/10" />
          <button onClick={() => { onDelete(); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-red-600 hover:bg-red-50 transition-colors"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
        </div>
      )}
    </div>
  );
}

export function HamburgerIcon({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden>
      <path d="M4 7h16" /><path d="M4 12h11" /><path d="M4 17h16" />
    </svg>
  );
}

export function ShareButton({ onClick }: { onClick: () => void }) {
  return (
    <IconTooltip label="Share" side="bottom">
      <button type="button" onClick={onClick} aria-label="Share" className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-stone-700 hover:text-stone-950 hover:bg-stone-200/60 active:bg-stone-200/60 transition-colors">
        <Share2 className="w-[18px] h-[18px]" strokeWidth={1.6} />
      </button>
    </IconTooltip>
  );
}

export function NewChatButton({ onClick }: { onClick: () => void }) {
  return (
    <IconTooltip label="New chat" side="bottom">
      <button type="button" onClick={onClick} aria-label="New chat" className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-stone-700 hover:text-stone-950 hover:bg-stone-200/60 active:bg-stone-200/60 transition-colors">
        <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="9" /><path d="M12 8.5v7M8.5 12h7" />
        </svg>
      </button>
    </IconTooltip>
  );
}

export function HeaderMenu({ pinned, onShare, onNewChat, onRename, onPin, onDelete, showShareButton = true }: { pinned: boolean; onShare: () => void; onNewChat?: () => void; onRename: () => void; onPin: () => void; onDelete: () => void; showShareButton?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, [open]);

  const item = 'w-full flex items-center gap-2.5 px-3.5 py-2 text-[14px] text-stone-800 hover:bg-stone-50 active:bg-stone-100 transition-colors text-left';
  const icon = 'w-[16px] h-[16px] text-stone-500 flex-shrink-0';
  const run = (fn: () => void) => () => { fn(); setOpen(false); };

  return (
    <div className="flex items-center gap-0.5 flex-shrink-0">
      {showShareButton && <ShareButton onClick={onShare} />}
      {onNewChat && <NewChatButton onClick={onNewChat} />}
      <div className="relative flex-shrink-0" ref={ref}>
        <IconTooltip label="More options" side="bottom" align="right">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-label="More options" aria-expanded={open} className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${open ? 'bg-stone-200/70 text-stone-950' : 'text-stone-700 hover:text-stone-950 hover:bg-stone-200/60'}`}>
            <MoreVertical className="w-[19px] h-[19px]" strokeWidth={1.65} />
          </button>
        </IconTooltip>
        {open && (
          <div className="absolute right-0 top-full mt-2 w-[180px] bg-white border border-black/[0.07] rounded-xl shadow-[0_6px_20px_rgba(0,0,0,0.12)] py-1 z-40 animate-[scyraFadeIn_0.15s_ease-out]">
            <button onClick={run(onShare)} className={item}><Share2 className={icon} strokeWidth={1.65} /> Share</button>
            <button onClick={run(onRename)} className={item}><Pencil className={icon} strokeWidth={1.65} /> Rename</button>
            <button onClick={run(onPin)} className={item}><Pin className={`${icon} ${pinned ? 'fill-stone-700 text-stone-700' : ''}`} strokeWidth={1.65} />{pinned ? 'Unpin' : 'Pin'}</button>
            <div className="my-0.5 h-px bg-stone-100" />
            <button onClick={run(onDelete)} className={`${item} !text-red-600 hover:!bg-red-50`}><Trash2 className="w-[16px] h-[16px] text-red-500 flex-shrink-0" strokeWidth={1.65} /> Delete</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MobileChatHeaderMenu({ title, onShare, onNewChat, onRename, onPin, onDelete, onOpenDocument, onOpenPresentation, pinned, showShareButton = true }: { title: string; onShare: () => void; onNewChat?: () => void; onRename: () => void; onPin: () => void; onDelete: () => void; onOpenDocument: () => void; onOpenPresentation: () => void; pinned: boolean; showShareButton?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler); document.addEventListener('touchstart', handler);
    return () => { document.removeEventListener('mousedown', handler); document.removeEventListener('touchstart', handler); };
  }, [open]);

  const item = 'w-full flex items-center gap-2.5 px-3.5 py-2 text-[14px] text-stone-800 active:bg-stone-100 hover:bg-stone-50 transition-colors text-left';
  const icon = 'w-[16px] h-[16px] text-stone-500 flex-shrink-0';
  const run = (fn: () => void) => () => { fn(); setOpen(false); };

  return (
    <div className="flex items-center gap-0.5 flex-shrink-0">
      {showShareButton && <ShareButton onClick={onShare} />}
      {onNewChat && <NewChatButton onClick={onNewChat} />}
      <div className="relative flex-shrink-0" ref={ref}>
        <IconTooltip label="More options" side="bottom" align="right">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-label="More options" aria-expanded={open} className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${open ? 'bg-stone-200/70 text-stone-950' : 'text-stone-700 hover:text-stone-950 active:bg-stone-200/60'}`}>
            <MoreVertical className="w-[19px] h-[19px]" strokeWidth={1.65} />
          </button>
        </IconTooltip>
        {open && (
          <div className="absolute right-0 top-full mt-2 w-[188px] max-w-[calc(100vw-24px)] bg-white border border-black/[0.07] rounded-xl shadow-[0_6px_20px_rgba(0,0,0,0.12)] py-1 z-40 animate-[scyraFadeIn_0.15s_ease-out]">
            <div className="px-3.5 pt-1 pb-1.5 text-[12px] leading-snug text-stone-400 truncate border-b border-stone-100 mb-0.5">{title}</div>
            <button onClick={run(onShare)} className={item}><Share2 className={icon} strokeWidth={1.65} /> Share</button>
            <button onClick={run(onRename)} className={item}><Pencil className={icon} strokeWidth={1.65} /> Rename</button>
            <button onClick={run(onPin)} className={item}><Pin className={`${icon} ${pinned ? 'fill-stone-700 text-stone-700' : ''}`} strokeWidth={1.65} />{pinned ? 'Unpin' : 'Pin'}</button>
            <div className="my-0.5 h-px bg-stone-100" />
            <button onClick={run(onOpenDocument)} className={item}><FileText className={icon} strokeWidth={1.65} /> View document</button>
            <button onClick={run(onOpenPresentation)} className={item}><Presentation className={icon} strokeWidth={1.65} /> View presentation</button>
            <div className="my-0.5 h-px bg-stone-100" />
            <button onClick={run(onDelete)} className={`${item} !text-red-600 active:!bg-red-50 hover:!bg-red-50`}><Trash2 className="w-[16px] h-[16px] text-red-500 flex-shrink-0" strokeWidth={1.65} /> Delete</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatHeaderActions({ title = 'New chat', pinned = false, isMobile = false, onShare, onNewChat, onRename, onPin, onDelete, onOpenDocument, onOpenPresentation }: Omit<ChatAreaHeaderProps, 'onToggleSidebar'>) {
  if (isMobile && onOpenDocument && onOpenPresentation) {
    return <MobileChatHeaderMenu title={title} pinned={pinned} onShare={onShare ?? (() => {})} onNewChat={onNewChat} onRename={onRename ?? (() => {})} onPin={onPin ?? (() => {})} onDelete={onDelete ?? (() => {})} onOpenDocument={onOpenDocument} onOpenPresentation={onOpenPresentation} showShareButton={Boolean(onShare)} />;
  }
  return <HeaderMenu pinned={pinned} onShare={onShare ?? (() => {})} onNewChat={onNewChat} onRename={onRename ?? (() => {})} onPin={onPin ?? (() => {})} onDelete={onDelete ?? (() => {})} showShareButton={Boolean(onShare)} />;
}

export function ChatHeader({ title = 'New chat', pinned = false, isMobile = false, onToggleSidebar, onShare, onNewChat, onRename, onPin, onDelete, onOpenDocument, onOpenPresentation }: ChatAreaHeaderProps) {
  return (
    <header className="h-12 sm:h-13 px-2.5 sm:px-4 flex items-center justify-between gap-2 bg-[#FCFCFC]/90 backdrop-blur-sm border-b border-black/[0.04] flex-shrink-0 z-20">
      <div className="flex items-center gap-1.5 min-w-0">
        {onToggleSidebar && (
          <IconTooltip label="Open menu" side="bottom" align="left">
            <button type="button" onClick={onToggleSidebar} aria-label="Open menu" className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-stone-700 hover:text-stone-950 hover:bg-stone-200/60 transition-colors">
              <HamburgerIcon className="w-[21px] h-[21px]" />
            </button>
          </IconTooltip>
        )}
        <span className="text-[14.5px] font-medium text-stone-800 truncate px-1" style={{ fontFamily: FONT_BODY }}>{title}</span>
      </div>
      <ChatHeaderActions title={title} pinned={pinned} isMobile={isMobile} onShare={onShare} onNewChat={onNewChat} onRename={onRename} onPin={onPin} onDelete={onDelete} onOpenDocument={onOpenDocument} onOpenPresentation={onOpenPresentation} />
    </header>
  );
}

export function AiErrorMessage({ code, message, onAction }: { code?: ErrorCode; message?: string; onAction?: (action: ErrorAction['action']) => void }) {
  const resolvedCode: ErrorCode = code ?? classifyError({ rawMessage: message });
  return <div className="flex items-start"><div className="flex-1 min-w-0"><ErrorCard code={resolvedCode} onAction={onAction} variant="compact" /></div></div>;
}

export function FollowUpUserBubble({ content, image, fileName, hideText, onCopy, onEdit, onRetry }: { content: string; image?: string; fileName?: string; hideText?: boolean; onCopy?: () => void; onEdit?: () => void; onRetry?: () => void }) {
  const [copied, setCopied] = useState(false);
  const visibleContent = stripHiddenPayload(content);
  const showText = !hideText && visibleContent.length > 0;
  const handleCopy = async () => { try { await navigator.clipboard.writeText(visibleContent || fileName || ''); setCopied(true); setTimeout(() => setCopied(false), 1500); onCopy?.(); } catch { /* ignore */ } };
  const btn = 'p-1.5 rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition-colors';

  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] space-y-2">
        {image && <div className="flex justify-end"><AttachmentPreview image={image} /></div>}
        {fileName && <div className="flex justify-end"><AttachmentFileChip name={fileName} /></div>}
        {showText && <div className={`bg-[#F3F3F3] text-stone-900 rounded-[20px] px-4 py-2.5 ${BODY_TEXT}`}><ExpandableText text={visibleContent} max={COLLAPSE_AT} className="whitespace-pre-wrap break-words" /></div>}
        <div className="flex items-center justify-end gap-1 mt-1">
          <IconTooltip label={copied ? 'Copied' : 'Copy'}><button type="button" onClick={handleCopy} aria-label="Copy" className={btn}>{copied ? <Check className="w-[15px] h-[15px] text-stone-900" strokeWidth={2.5} /> : <Copy className="w-[15px] h-[15px]" />}</button></IconTooltip>
          {onEdit && <IconTooltip label="Edit"><button type="button" onClick={onEdit} aria-label="Edit" className={btn}><Pencil className="w-[15px] h-[15px]" /></button></IconTooltip>}
          {onRetry && <IconTooltip label="Retry" align="right"><button type="button" onClick={onRetry} aria-label="Retry" className={btn}><RotateCcw className="w-[15px] h-[15px]" /></button></IconTooltip>}
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// Live Status Line, Three-Dot Swap Loader & Thinking Block
// =========================================================================

const STATUS_CSS = `
  .zaplo-dots { position: relative; width: 36px; height: 16px; flex-shrink: 0; display: inline-block; }
  .zaplo-dots > i { position: absolute; left: 0; top: 4px; width: 8px; height: 8px; border-radius: 9999px; animation-duration: 1.8s; animation-iteration-count: infinite; animation-timing-function: cubic-bezier(0.45, 0, 0.25, 1); will-change: transform; }
  .zaplo-dots > i:nth-child(1) { background: #2F66F5; animation-name: zaploSwapA; }
  .zaplo-dots > i:nth-child(2) { background: #60A5FA; animation-name: zaploSwapB; }
  .zaplo-dots > i:nth-child(3) { background: #93C5FD; animation-name: zaploSwapC; }
  @keyframes zaploSwapA {
    0%   { transform: translate(0, 0); }
    30%  { transform: translate(14px, 0); }
    33%  { transform: translate(14px, 0); }
    63%  { transform: translate(28px, 0); }
    66%  { transform: translate(28px, 0); }
    83%  { transform: translate(14px, -7px); }
    100% { transform: translate(0, 0); }
  }
  @keyframes zaploSwapB {
    0%   { transform: translate(14px, 0); }
    30%  { transform: translate(28px, 0); }
    33%  { transform: translate(28px, 0); }
    48%  { transform: translate(14px, -7px); }
    63%  { transform: translate(0, 0); }
    66%  { transform: translate(0, 0); }
    96%  { transform: translate(14px, 0); }
    100% { transform: translate(14px, 0); }
  }
  @keyframes zaploSwapC {
    0%   { transform: translate(28px, 0); }
    15%  { transform: translate(14px, -7px); }
    30%  { transform: translate(0, 0); }
    33%  { transform: translate(0, 0); }
    63%  { transform: translate(14px, 0); }
    66%  { transform: translate(14px, 0); }
    96%  { transform: translate(28px, 0); }
    100% { transform: translate(28px, 0); }
  }
  @media (prefers-reduced-motion: reduce) { .zaplo-dots > i { animation: none; } .zaplo-dots > i:nth-child(2) { transform: translateX(14px); } .zaplo-dots > i:nth-child(3) { transform: translateX(28px); } }
  .zaplo-shimmer { background: linear-gradient(90deg, #78716c 40%, #d6d3d1 50%, #78716c 60%) 0 0 / 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: zaploShimmer 1.6s linear infinite; }
  @keyframes zaploShimmer { from { background-position: 150% 0; } to { background-position: -50% 0; } }
`;

/** Three blue dots that swap places in a smooth relay loop. */
export function ZaploDots() {
  return (
    <span className="zaplo-dots" aria-hidden>
      <i /><i /><i />
    </span>
  );
}

/** Removes trailing "…" / "..." from status labels (Analyzing…, Thinking…). */
const stripEllipsis = (s: string) => s.replace(/\s*(…|\.{2,})\s*$/, '');

const STEP_MIN_MS = 650;

export function StatusLine({ steps }: { steps: HudStep[] }) {
  const [current, setCurrent] = useState<HudStep | undefined>(steps[0]);
  const seen = useRef(new Set<string>(steps[0] ? [steps[0].label] : []));

  useEffect(() => {
    const next = steps.find((s) => !seen.current.has(s.label));
    if (!next) return;
    const id = setTimeout(() => { seen.current.add(next.label); setCurrent(next); }, current ? STEP_MIN_MS : 0);
    return () => clearTimeout(id);
  }, [steps, current]);

  if (!current) return <FollowUpThinking />;

  const label = stripEllipsis(current.label);
  const { fontFamily, dir } = getMessageTypography(label);
  const isSearchStep = current.kind === 'search';

  return (
    <div className="flex items-center gap-2 py-1" role="status">
      <style>{STATUS_CSS}</style>
      {isSearchStep && <Globe className="w-[15px] h-[15px] text-stone-500 flex-shrink-0" strokeWidth={1.8} />}
      <span key={label} dir={dir} className="zaplo-shimmer break-words text-[14px] sm:text-[15px] font-medium" style={{ fontFamily }}>{label}</span>
    </div>
  );
}

export function ThinkingBlock({ thinking, thinkingLabel, steps, hasSearch, active, durationMs }: { thinking?: string; thinkingLabel?: string; steps?: HudStep[] | string[]; hasSearch?: boolean; active: boolean; durationMs?: number }) {
  const [open, setOpen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!active) return;
    const start = Date.now();
    const id = setInterval(() => setElapsedSec(Math.max(1, Math.floor((Date.now() - start) / 1000))), 1000);
    return () => clearInterval(id);
  }, [active]);

  const normalizedSteps: HudStep[] = useMemo(() => (steps ?? []).map((s) => (typeof s === 'string' ? { label: s, kind: 'think' as const } : s)).filter((s) => Boolean(s.label?.trim())), [steps]);
  const finalSec = durationMs ? Math.max(1, Math.round(durationMs / 1000)) : elapsedSec;
  const latestStep = normalizedSteps.length > 0 ? normalizedSteps[normalizedSteps.length - 1].label : '';
  const hasThinking = Boolean(thinking?.trim() || thinkingLabel);
  const headline = active
    ? stripEllipsis(thinkingLabel || latestStep || 'Thinking')
    : hasThinking
      ? `Thought for ${finalSec > 0 ? `${finalSec}s` : 'a moment'}`
      : stripEllipsis(latestStep || '');
  const hasBody = Boolean(thinking?.trim() || normalizedSteps.length > 0);
  if (!headline && !hasBody) return null;

  return (
    <div className="my-0.5 max-w-full sm:max-w-[92%]">
      <style>{STATUS_CSS}</style>
      <button type="button" onClick={() => hasBody && setOpen((o) => !o)} className={`inline-flex items-center gap-2 text-left text-[13.5px] py-1 px-1.5 -ml-1.5 rounded-lg transition-colors ${hasBody ? 'hover:bg-stone-100/80 cursor-pointer' : 'cursor-default'}`}>
        {hasSearch && !hasThinking ? <Globe className="w-[14px] h-[14px] text-stone-500 flex-shrink-0" strokeWidth={1.8} /> : !active ? <span className="w-1.5 h-1.5 rounded-full bg-stone-400 flex-shrink-0" /> : null}
        {headline && <span className={`font-medium truncate max-w-[68vw] sm:max-w-[460px] ${active ? 'zaplo-shimmer' : 'text-stone-500'}`}>{headline}</span>}
        {active && elapsedSec > 0 && <span className="text-[12.5px] text-stone-400 tabular-nums flex-shrink-0">{elapsedSec}s</span>}
        {hasBody && <ChevronRight className={`w-3.5 h-3.5 text-stone-400 flex-shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />}
      </button>
      {open && hasBody && (
        <div className="mt-1.5 ml-1 pl-3 border-l border-stone-200 space-y-1.5 text-[13px] leading-relaxed text-stone-500 animate-[scyraFadeIn_0.15s_ease-out]">
          {normalizedSteps.length > 0 && <ul className="space-y-1">{normalizedSteps.map((s, idx) => <li key={idx} className="flex items-center gap-2 text-stone-500">{s.kind === 'search' && <Globe className="w-3.5 h-3.5 text-stone-400 flex-shrink-0" strokeWidth={1.7} />}<span>{s.label}</span></li>)}</ul>}
          {thinking?.trim() && <div className="whitespace-pre-wrap break-words text-stone-500">{thinking.trim()}</div>}
        </div>
      )}
    </div>
  );
}

const ERROR_COPY: Record<ChatErrorCode, { title: string; body: string }> = {
  offline: { title: "You're offline", body: 'Please connect to the internet and retry.' },
  network: { title: 'Could not connect', body: 'The connection was lost. Check your internet and retry.' },
  timeout: { title: 'This took too long', body: 'The response timed out. Please retry.' },
  rate_limit: { title: 'Too many requests', body: 'Please wait a moment, then retry.' },
  server: { title: 'Something went wrong', body: "We couldn't generate a response. Please retry." },
};

export function ChatErrorCard({ error, onRetry }: { error: ChatError; onRetry?: () => void }) {
  const copy = ERROR_COPY[error.code];
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50/60 px-4 py-3 max-w-md">
      <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" strokeWidth={1.8} />
      <div className="min-w-0 flex-1">
        <p className="text-[14.5px] font-semibold text-stone-900">{copy.title}</p>
        <p className="text-[13.5px] text-stone-600">{error.code === 'rate_limit' && error.retryAfter ? `Please wait about ${error.retryAfter} seconds, then retry.` : copy.body}</p>
      </div>
      {onRetry && <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-stone-200 text-[13.5px] font-medium text-stone-800 hover:bg-stone-50 transition-colors"><RotateCcw className="w-3.5 h-3.5" />Retry</button>}
    </div>
  );
}

function hostOf(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
function siteNameOf(host: string, provided?: string): string {
  if (provided) return provided;
  if (!host) return 'Source';
  const parts = host.split('.').filter(Boolean);
  const skip = new Set(['www', 'm', 'en', 'ur', 'pk', 'in', 'us', 'uk', 'blog', 'news', 'docs', 'shop', 'support', 'app']);
  const main = parts.find((p) => !skip.has(p)) ?? parts[0];
  if (main === 'youtube' || host === 'youtu.be') return 'YouTube';
  if (main === 'gsmarena') return 'GSMArena';
  if (main === 'whatmobile') return 'WhatMobile';
  if (main === 'propakistani') return 'ProPakistani';
  if (main === 'priceoye') return 'PriceOye';
  if (main === 'daraz') return 'Daraz';
  if (main === 'github') return 'GitHub';
  if (main === 'stackoverflow') return 'StackOverflow';
  return main.charAt(0).toUpperCase() + main.slice(1);
}

function Favicon({ host, src, size = 18 }: { host: string; src?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if ((!host && !src) || failed) return <span style={{ width: size, height: size }} className="rounded-full bg-stone-100 flex items-center justify-center flex-shrink-0"><Globe className="w-[60%] h-[60%] text-stone-400" /></span>;
  return <img src={src || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" width={size} height={size} onError={() => setFailed(true)} className="rounded-full bg-white flex-shrink-0 object-contain" style={{ width: size, height: size }} />;
}

function SourcesBar({ sources }: { sources: ChatSource[] }) {
  const [open, setOpen] = useState(false);
  const items = sources.map((s) => ({ ...s, host: s.domain || hostOf(s.url) }));
  const stack = [...new Set(items.map((i) => i.host))].filter(Boolean).slice(0, 4);
  return (
    <div className="mt-1 max-w-full sm:max-w-[92%]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-2.5 rounded-full border border-stone-200 bg-white pl-2 pr-3.5 py-1.5 text-[13.5px] text-stone-700 hover:bg-stone-50 transition-colors shadow-sm">
        <span className="flex -space-x-1.5">{stack.map((h) => <span key={h} className="rounded-full ring-2 ring-white"><Favicon host={h} size={20} /></span>)}</span>
        <span className="font-[540]">Sources</span><span className="text-stone-400">{items.length}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ol className="mt-2 rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100 overflow-hidden animate-[scyraFadeIn_0.15s_ease-out]">
          {items.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-stone-50 transition-colors"><Favicon host={s.host} src={s.favicon} size={20} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] text-stone-800">{s.title}</span><span className="block truncate text-[12.5px] text-stone-400">{siteNameOf(s.host, s.siteName)} · {s.host}</span></span></a></li>)}
        </ol>
      )}
    </div>
  );
}

function cleanMarkdown(md: string): string {
  if (!md) return md;
  return md.split(/(```[\s\S]*?```|`[^`\n]+`)/g).map((part) => (part.startsWith('`') ? part : part.split('\n').map((line) => (/^\s*\|/.test(line) ? line.replace(/<br\s*\/?>/gi, '; ') : line.replace(/<br\s*\/?>/gi, '\n'))).join('\n'))).join('');
}

function withCitations(md: string, count: number): string {
  if (!count) return md;
  return md.split(/(```[\s\S]*?```|`[^`\n]+`)/g).map((part) => {
    if (part.startsWith('`')) return part;
    // Supports [1], [1,2], 【1】, and 【1†L1-L2】 / 【1†L1-L2; 3†L4】 styles.
    return part.replace(/(?:\[\s*([\d,\s]+?)\s*\](?!\()|【([^】]*)】)/g, (full, ascii, fullwidth) => {
      const raw = String(ascii ?? fullwidth ?? '').trim();
      if (!raw) return full;
      const isFull = fullwidth !== undefined;
      const segments = raw.split(/[;,]/);
      const nums: number[] = [];
      for (const seg of segments) {
        const m = /^\s*(\d+)/.exec(seg);
        if (!m) continue;
        const n = Number(m[1]);
        if (Number.isInteger(n) && n >= 1 && n <= count && !nums.includes(n)) nums.push(n);
      }
      if (nums.length) return nums.map((n) => `[${n}](#cite-${n})`).join(' ');
      return isFull ? '' : full;
    });
  }).join('');
}

export function FollowUpAiBubble({ content, suggestions, suggestionStyle = 'plain', streaming = false, steps, thinking, thinkingLabel, thinkingDone, thinkingDurationMs, sources, error, onSuggestionClick, onRetry, onFeedback }: {
  error?: ChatError; content: string; suggestions?: string[]; suggestionStyle?: SuggestionStyle; streaming?: boolean;
  onSuggestionClick?: (text: string) => void; steps?: HudStep[]; thinking?: string; thinkingLabel?: string;
  thinkingDone?: boolean; thinkingDurationMs?: number; sources?: ChatSource[]; onRetry?: () => void; onFeedback?: (type: 'up' | 'down') => void;
}) {
  const { fontFamily, dir } = getMessageTypography(content);
  const getCopyText = useCallback(() => content, [content]);

  const mdComponents = useMemo(() => ({
    ...markdownComponents,
    a: ({ href, children }: any) => {
      const m = /^#cite-(\d+)$/.exec(href ?? '');
      if (m) {
        const src = sources?.[Number(m[1]) - 1];
        if (!src) return null;
        const host = src.domain || hostOf(src.url);
        const cleanName = siteNameOf(host, src.siteName);
        return <a href={src.url} target="_blank" rel="noopener noreferrer" title={src.title} className="inline-flex items-center gap-1.5 align-middle mx-0.5 px-2 py-0.5 rounded-full bg-stone-100 hover:bg-stone-200 border border-stone-200/70 text-[12px] font-medium text-stone-700 no-underline transition-colors whitespace-nowrap"><Favicon host={host} src={src.favicon} size={14} /><span>{cleanName}</span></a>;
      }
      return (markdownComponents as any).a({ href, children });
    },
  }), [sources]);

  const shown = useMemo(() => withCitations(cleanMarkdown(content), sources?.length ?? 0), [content, sources]);
  const hasVisibleText = content.trim().length > 0;
  const hasThinking = Boolean(thinking?.trim() || thinkingLabel);
  const cleanSteps = useMemo(() => (steps ?? []).filter((s) => Boolean(s.label?.trim())), [steps]);
  const hasSteps = cleanSteps.length > 0;
  const isWorking = streaming && !hasVisibleText;
  const hasSearch = Boolean(sources?.length) || cleanSteps.some((s) => s.kind === 'search');
  const showActivity = hasThinking || (!isWorking && (hasSteps || hasSearch));

  if (!hasVisibleText && !streaming && !error) return null;

  return (
    <div className="flex flex-col gap-3">
      {showActivity && !(error && !hasVisibleText) && <ThinkingBlock thinking={thinking} thinkingLabel={thinkingLabel} steps={cleanSteps} hasSearch={hasSearch} active={isWorking && !thinkingDone} durationMs={thinkingDurationMs} />}
      {isWorking && (!hasThinking || thinkingDone) && (hasSteps ? <StatusLine steps={cleanSteps} /> : <FollowUpThinking />)}
      {hasVisibleText && (
        <div className="flex">
          <div dir={dir} className={`w-full max-w-full sm:max-w-[92%] min-w-0 ${BODY_TEXT} text-stone-700 break-words`} style={{ fontFamily }}>
            <SuggestionContext.Provider value={streaming ? null : onSuggestionClick ?? null}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents as any}>{shown}</ReactMarkdown>
            </SuggestionContext.Provider>
          </div>
        </div>
      )}
      {error && <ChatErrorCard error={error} onRetry={onRetry} />}
      {!streaming && sources && sources.length > 0 && !error && <SourcesBar sources={sources} />}
      {!streaming && !error && suggestions && suggestions.length > 0 && <SuggestionContext.Provider value={onSuggestionClick ?? null}><SuggestBlock text={suggestions.join('\n')} variant={suggestionStyle} /></SuggestionContext.Provider>}
      {!streaming && !error && <ResponseActions getCopyText={getCopyText} onRetry={onRetry || (() => {})} onFeedback={onFeedback} />}
    </div>
  );
}

/** Three-dot swap loader shown only for direct simple replies (delayed 220ms). */
export function FollowUpThinking() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setVisible(true), 220);
    return () => clearTimeout(id);
  }, []);
  if (!visible) return <div className="h-7" aria-hidden />;
  return (
    <div className="flex items-center h-7 px-0.5 animate-[scyraFadeIn_0.2s_ease-out]" role="status" aria-label="Generating response">
      <style>{STATUS_CSS}</style>
      <ZaploDots />
    </div>
  );
}

// =========================================================================
// Modals, Skeleton & Chat Area Layout
// =========================================================================

export function DeleteConfirmModal({ title = 'Delete this conversation?', description = 'This conversation and its messages will be permanently deleted. This action cannot be undone.', onConfirm, onCancel }: { title?: string; description?: string; onConfirm: () => void; onCancel: () => void }) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] px-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 animate-[scyraFadeIn_0.2s_ease-out] border border-black/10" style={{ fontFamily: FONT_BODY }}>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-red-50 flex items-center justify-center flex-shrink-0"><Trash2 className="w-4 h-4 text-red-600" /></div>
          <div className="flex-1 min-w-0 pt-0.5"><h4 className="text-[16px] font-[560] text-stone-800 mb-1">{title}</h4><p className="text-[14px] text-stone-600 leading-relaxed">{description}</p></div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onCancel} className="px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-stone-600 hover:bg-stone-100 transition-colors">Cancel</button>
          <button onClick={onConfirm} className="px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 transition-colors shadow-sm">Delete</button>
        </div>
      </div>
    </div>
  );
}

export function ChatSwitchSkeleton() {
  return (
    <div className="px-4 sm:px-5 pt-6 pb-6 animate-pulse">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex justify-end"><div className="h-14 w-2/3 max-w-sm bg-stone-200/70 rounded-2xl rounded-tr-sm" /></div>
        <div className="space-y-3"><div className="h-5 w-1/3 bg-stone-200/70 rounded" /><div className="h-3.5 w-full bg-stone-200/60 rounded" /><div className="h-3.5 w-5/6 bg-stone-200/60 rounded" /><div className="h-3.5 w-2/3 bg-stone-200/60 rounded" /></div>
      </div>
    </div>
  );
}

function ChatAreaInputBox({ value, onChange, onSubmit, onStop, onKeyDown, busy, canSend, shake, textareaRef, attachmentChip, onRetryAttachment, onRemoveAttachment, onAttachFile, webSearch, onToggleWebSearch }: ChatInputProps) {
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const typed = getMessageTypography(value);

  const fileInput = (ref: React.RefObject<HTMLInputElement | null>, accept: string, capture?: boolean) => (
    <input ref={ref as React.RefObject<HTMLInputElement>} type="file" accept={accept} {...(capture ? { capture: 'environment' as const } : {})} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onAttachFile(f); }} />
  );

  return (
    <div
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const dropped = e.dataTransfer?.files?.[0]; if (dropped) onAttachFile(dropped); }}
      className={`${shake ? 'scyra-shake' : ''} bg-white rounded-[28px] border relative transition-all duration-200 ${shake ? 'border-red-300 shadow-[0_2px_12px_rgba(239,68,68,0.12)]' : dragging ? 'border-blue-400 ring-2 ring-blue-500/15 shadow-[0_4px_20px_rgba(47,102,245,0.12)]' : 'border-stone-200/75 shadow-[0_2px_16px_rgba(15,23,42,0.06)] focus-within:border-stone-300 focus-within:shadow-[0_4px_20px_rgba(15,23,42,0.09)]'}`}
    >
      {fileInput(imageInputRef, 'image/*')}
      {fileInput(cameraInputRef, 'image/*', true)}
      {fileInput(docInputRef, '.pdf,.docx,.txt,.md,.csv,.tsv,.json,.xml,.html,.htm,.eml,.log,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.cs,.go,.rb,.php,.sh,.sql,.yml,.yaml,.css,text/*')}

      {attachmentChip && (
        <div className="px-4 pt-3 flex flex-wrap gap-2">
          <InputAttachmentChip item={attachmentChip} onRetry={onRetryAttachment} onRemove={onRemoveAttachment} />
        </div>
      )}

      <div className="flex items-end gap-2.5 pl-2.5 pr-2 py-2">
        <div className="relative flex-shrink-0">
          <IconTooltip label="Attach file" align="left">
            <button type="button" onClick={() => setAttachMenuOpen((o) => !o)} aria-label="Attach" aria-expanded={attachMenuOpen} className="w-9 h-9 rounded-full flex items-center justify-center text-stone-700 hover:text-stone-950 hover:bg-stone-100 transition-colors">
              <Plus className="w-[20px] h-[20px]" strokeWidth={1.7} />
            </button>
          </IconTooltip>
          {attachMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setAttachMenuOpen(false)} />
              <div className="absolute bottom-full left-0 mb-2 z-50 w-[220px] rounded-xl bg-white border border-stone-200 shadow-[0_8px_24px_rgba(11,18,32,0.1)] p-1.5 animate-[scyraFadeIn_0.15s_ease-out]">
                {[
                  { label: 'Take a photo', Icon: Camera, run: () => cameraInputRef.current?.click() },
                  { label: 'Upload image', Icon: ImageIcon, run: () => imageInputRef.current?.click() },
                  { label: 'Upload file (PDF, DOCX, TXT)', Icon: FileText, run: () => docInputRef.current?.click() },
                ].map(({ label, Icon, run }) => (
                  <button key={label} type="button" onClick={() => { setAttachMenuOpen(false); run(); }} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] text-stone-800 hover:bg-stone-100 transition-colors text-left">
                    <Icon className="w-[16px] h-[16px] text-stone-500 flex-shrink-0" strokeWidth={1.6} />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <textarea
          ref={textareaRef} value={value} dir={typed.dir}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => { const pastedFile = e.clipboardData.files?.[0]; if (pastedFile) { e.preventDefault(); onAttachFile(pastedFile); } }}
          onKeyDown={onKeyDown} placeholder="Message Zaplo" rows={1}
          className="flex-1 min-w-0 bg-transparent px-0.5 py-1.5 border-none outline-none resize-none text-stone-900 placeholder:text-stone-400 leading-[1.5] text-[15.5px]"
          style={{ fontFamily: typed.fontFamily, minHeight: 36, maxHeight: 160, overflowY: 'auto' }}
        />

        <IconTooltip label={webSearch ? 'Web search on' : 'Search the web'}>
          <button type="button" onClick={onToggleWebSearch} aria-label="Search" aria-pressed={webSearch} className={`h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-full text-[13px] font-medium flex-shrink-0 transition-colors ${webSearch ? 'bg-blue-100 text-blue-700' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800'}`}>
            <Globe className="w-4 h-4" /><span className="hidden sm:inline">Search</span>
          </button>
        </IconTooltip>

        <IconTooltip label={busy ? 'Stop' : 'Send'} align="right">
          <button type="button" onClick={() => (busy ? onStop() : onSubmit())} disabled={!busy && !canSend} aria-label={busy ? 'Stop' : 'Send'} className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-colors duration-150 ${busy || canSend ? 'bg-[#2F66F5] hover:bg-[#2557DB] text-white cursor-pointer' : 'bg-[#2F66F5]/40 text-white cursor-not-allowed'}`}>
            {busy ? <Square className="w-3 h-3 text-white" fill="currentColor" strokeWidth={0} /> : <ArrowUp className="w-[18px] h-[18px] text-white" strokeWidth={2.1} />}
          </button>
        </IconTooltip>
      </div>
    </div>
  );
}

export function ChatArea({
  messages, switchingHistory, scrollContainerRef, chatEndRef, header, headerProps,
  inputBox, chatInput, inputError, showDisclaimer, isMobile, isGuest,
  onEditUser, onSend, onSuggestionClick, onRetryTurn,
}: {
  onRetryTurn: (index: number) => void;
  messages: ChatTurn[];
  switchingHistory: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  chatEndRef: React.RefObject<HTMLDivElement | null>;
  header?: React.ReactNode;
  headerProps?: ChatAreaHeaderProps;
  inputBox?: React.ReactNode;
  chatInput?: ChatInputProps;
  inputError: string | null;
  showDisclaimer: boolean;
  isMobile: boolean;
  isGuest: boolean;
  onEditUser: (content: string) => void;
  onSend: (question: string, opts?: { image?: string; file?: { name: string; text: string; truncated?: boolean } }) => void;
  onSuggestionClick: (text: string) => void;
  getFallbackSuggestions?: (question?: string) => string[];
}) {
  return (
    <div className="flex-1 min-h-0 flex flex-col relative overflow-hidden bg-[#FCFCFC]">
      {header ?? (headerProps ? <ChatHeader {...headerProps} isMobile={headerProps.isMobile ?? isMobile} /> : null)}
      <div className="flex-1 min-h-0 relative">
        <div ref={scrollContainerRef} className="absolute inset-0 overflow-y-auto scyra-scroll">
          {switchingHistory ? (
            <ChatSwitchSkeleton />
          ) : (
            <div className="px-3 sm:px-5 pt-2 pb-40 sm:pb-44">
              <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6">
                {messages.map((turn, i) =>
                  turn.role === 'user' ? (
                    <FollowUpUserBubble
                      key={i}
                      content={turn.content}
                      image={turn.image}
                      fileName={turn.file?.name}
                      hideText={turn.imageOnly}
                      onCopy={() => {}}
                      onEdit={() => onEditUser(stripHiddenPayload(turn.content))}
                      onRetry={() => (messages[i + 1] ? onRetryTurn(i + 1) : onSend(stripHiddenPayload(turn.content), { image: turn.image, file: turn.file }))}
                    />
                  ) : (
                    <FollowUpAiBubble
                      key={i}
                      content={turn.content}
                      suggestions={turn.suggestions}
                      suggestionStyle={turn.suggestionStyle}
                      streaming={turn.streaming || false}
                      steps={turn.steps}
                      thinking={turn.thinking}
                      thinkingLabel={turn.thinkingLabel}
                      thinkingDone={turn.thinkingDone}
                      thinkingDurationMs={turn.thinkingDurationMs}
                      sources={turn.sources}
                      error={turn.error}
                      onSuggestionClick={onSuggestionClick}
                      onRetry={() => onRetryTurn(i)}
                    />
                  )
                )}
                <div ref={chatEndRef} />
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
          <div aria-hidden className="absolute inset-0 backdrop-blur-md bg-gradient-to-t from-[#FCFCFC]/95 via-[#FCFCFC]/80 to-transparent" style={{ WebkitMaskImage: 'linear-gradient(to top, black 68%, transparent 100%)', maskImage: 'linear-gradient(to top, black 68%, transparent 100%)' }} />
          <div className="relative px-3 sm:px-5 md:px-6 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="pointer-events-auto w-full max-w-3xl mx-auto">
              {chatInput ? <ChatAreaInputBox {...chatInput} /> : inputBox}
              {inputError && <p className="text-[13px] text-red-500 mt-2 ml-3 font-medium">{inputError}</p>}
              {(showDisclaimer || !isMobile) && (
                <p className="text-center text-[12px] text-stone-400 mt-2" style={{ fontFamily: FONT_BODY }}>
                  {isGuest ? 'Log in to save this chat. ' : ''}AI can make mistakes. Double-check important information.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}