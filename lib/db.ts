/**
 * lib/db.ts
 * ─────────────────────────────────────────────────────────────
 * Zaplo AI: all Supabase database helpers (chats, profile, settings, avatar).
 * Table structure: supabase/schema.sql

 */

import { supabase } from '@/lib/supabase';

export type DbResult<T> = { data: T | null; error: Error | null };

const ok = <T,>(data: T): DbResult<T> => ({ data, error: null });
const fail = <T,>(err: unknown): DbResult<T> => ({
  data: null,
  error: err instanceof Error ? err : new Error((err as any)?.message ?? 'Database error'),
});

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Profile {
  id: string;
  email: string | null;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  plan: string | null;
}

export type ThemeSetting = 'light' | 'dark' | 'system';

export interface UserSettings {
  theme: ThemeSetting;
  language: string;
}

export const DEFAULT_SETTINGS: UserSettings = { theme: 'system', language: 'system' };

/** One message as stored in the chat's `messages` jsonb column. */
export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  suggestions?: string[];
  sources?: { title: string; url: string }[];
  /** Storage path of an attached image (never base64). */
  imagePath?: string;
  imageOnly?: boolean;
  /** Attached document: name for the chip, text so Retry still works after reload. */
  file?: { name: string; text?: string; truncated?: boolean };
}

/** StoredMessage plus a short-lived signed URL, created at load time only. */
export type LoadedMessage = StoredMessage & { image?: string };

export interface ChatRow {
  id: string;
  user_id: string;
  title: string;
  preview: string | null;
  messages: StoredMessage[];
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

const CHAT_COLUMNS = 'id, user_id, title, preview, messages, pinned, created_at, updated_at';

const MAX_STORED_MESSAGES = 200;
const MAX_CONTENT_CHARS = 20000;
const MAX_FILE_TEXT_CHARS = 24000;

// ─── Chat images (private Storage bucket) ────────────────────────────────────

const IMAGE_BUCKET = 'chat-images';
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 6 * 60 * 60;

// Same data URL is never uploaded twice during one session.
const uploadedImageCache = new Map<string, string>();

const imageCacheKey = (dataUrl: string) =>
  `${dataUrl.length}:${dataUrl.slice(0, 64)}:${dataUrl.slice(-48)}`;

/** Uploads a base64 data URL to Storage. Returns the path, or null on failure. */
async function uploadChatImage(userId: string, dataUrl: string): Promise<string | null> {
  const key = imageCacheKey(dataUrl);
  const cached = uploadedImageCache.get(key);
  if (cached) return cached;

  try {
    const blob = await (await fetch(dataUrl)).blob();
    if (!blob.type.startsWith('image/') || blob.size > IMAGE_MAX_BYTES) return null;

    const ext = (blob.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;

    const { error } = await supabase.storage
      .from(IMAGE_BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: '3600' });
    if (error) throw error;

    uploadedImageCache.set(key, path);
    return path;
  } catch (e) {
    console.warn('Chat image upload failed:', e);
    return null;
  }
}

/** Replaces base64 images on user messages with Storage paths (best effort). */
async function withUploadedImages(userId: string, input: unknown[]): Promise<unknown[]> {
  const recent = (input ?? []).slice(-MAX_STORED_MESSAGES);

  return Promise.all(
    recent.map(async (m: any) => {
      const needsUpload =
        m && m.role === 'user' && !m.imagePath && typeof m.image === 'string' && m.image.startsWith('data:');
      if (!needsUpload) return m;

      const imagePath = await uploadChatImage(userId, m.image);
      return imagePath ? { ...m, imagePath } : m;
    })
  );
}

/** Adds a signed `image` URL to every message that has an `imagePath`. */
export async function attachImageUrls(messages: StoredMessage[]): Promise<LoadedMessage[]> {
  const paths = [...new Set(messages.map((m) => m.imagePath).filter((p): p is string => Boolean(p)))];
  if (paths.length === 0) return messages;

  try {
    const { data, error } = await supabase.storage
      .from(IMAGE_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error) throw error;

    const urlByPath = new Map<string, string>();
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urlByPath.set(item.path, item.signedUrl);
    }

    return messages.map((m) => {
      const image = m.imagePath ? urlByPath.get(m.imagePath) : undefined;
      return image ? { ...m, image } : m;
    });
  } catch (e) {
    console.warn('Could not sign chat image URLs:', e);
    return messages;
  }
}

function collectImagePaths(rows: { messages: unknown }[]): string[] {
  const paths: string[] = [];
  for (const row of rows) {
    if (!Array.isArray(row.messages)) continue;
    for (const m of row.messages as any[]) {
      if (m && typeof m.imagePath === 'string' && m.imagePath) paths.push(m.imagePath);
    }
  }
  return paths;
}

/** Best-effort cleanup so deleted chats do not leave orphan files behind. */
async function removeChatImages(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await supabase.storage.from(IMAGE_BUCKET).remove(paths);
  } catch (e) {
    console.warn('Chat image cleanup failed:', e);
  }
}

// ─── Message sanitizing ──────────────────────────────────────────────────────

/** Keeps only the fields that should be saved (no base64, no streaming flags). */
function sanitizeMessages(input: unknown[]): StoredMessage[] {
  return (input ?? [])
    .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_STORED_MESSAGES)
    .map((m: any) => {
      const out: StoredMessage = { role: m.role, content: String(m.content).slice(0, MAX_CONTENT_CHARS) };

      if (Array.isArray(m.suggestions) && m.suggestions.length) {
        out.suggestions = m.suggestions.slice(0, 3).map(String);
      }

      if (Array.isArray(m.sources) && m.sources.length) {
        out.sources = m.sources
          .filter((s: any) => s && typeof s.url === 'string')
          .slice(0, 8)
          .map((s: any) => ({ title: String(s.title ?? s.url).slice(0, 140), url: String(s.url) }));
      }

      if (typeof m.imagePath === 'string' && m.imagePath) {
        out.imagePath = m.imagePath.slice(0, 300);
        if (m.imageOnly === true) out.imageOnly = true;
      }

      if (m.file && typeof m.file.name === 'string' && m.file.name) {
        out.file = { name: m.file.name.slice(0, 160) };
        if (typeof m.file.text === 'string' && m.file.text) {
          out.file.text = m.file.text.slice(0, MAX_FILE_TEXT_CHARS);
        }
        if (m.file.truncated === true) out.file.truncated = true;
      }

      return out;
    });
}

async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

// ─── AUTH ────────────────────────────────────────────────────────────────────

export async function getCurrentUser() {
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return user;
  } catch {
    return null;
  }
}

export async function signOut(): Promise<DbResult<null>> {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

// ─── CHATS ───────────────────────────────────────────────────────────────────

/** Latest chats first. The UI groups pinned ones (row.pinned). */
export async function listChats(userId: string, limit = 50): Promise<DbResult<ChatRow[]>> {
  try {
    const { data, error } = await supabase
      .from('chats')
      .select(CHAT_COLUMNS)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return ok((data ?? []) as ChatRow[]);
  } catch (e) {
    return fail(e);
  }
}

/** Opens one chat and resolves its image paths to signed URLs. Use this when a chat is opened from history. */
export async function getChatWithImages(
  chatId: string
): Promise<DbResult<Omit<ChatRow, 'messages'> & { messages: LoadedMessage[] }>> {
  try {
    const { data, error } = await supabase.from('chats').select(CHAT_COLUMNS).eq('id', chatId).maybeSingle();
    if (error) throw error;
    if (!data) return ok(null as any);

    const row = data as ChatRow;
    const messages = await attachImageUrls(Array.isArray(row.messages) ? row.messages : []);
    return ok({ ...row, messages });
  } catch (e) {
    return fail(e);
  }
}

export async function createChat(
  userId: string,
  input: { title: string; preview?: string; messages: unknown[] }
): Promise<DbResult<ChatRow>> {
  try {
    const prepared = await withUploadedImages(userId, input.messages);

    const { data, error } = await supabase
      .from('chats')
      .insert({
        user_id: userId,
        title: input.title.trim().slice(0, 120) || 'New chat',
        preview: (input.preview ?? '').slice(0, 200) || null,
        messages: sanitizeMessages(prepared),
      })
      .select(CHAT_COLUMNS)
      .single();
    if (error) throw error;
    return ok(data as ChatRow);
  } catch (e) {
    return fail(e);
  }
}

export async function saveChatMessages(chatId: string, messages: unknown[]): Promise<DbResult<null>> {
  try {
    const userId = await currentUserId();
    const prepared = userId ? await withUploadedImages(userId, messages) : messages;

    const { error } = await supabase.from('chats').update({ messages: sanitizeMessages(prepared) }).eq('id', chatId);
    if (error) throw error;
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

export async function renameChat(chatId: string, title: string): Promise<DbResult<null>> {
  try {
    const t = title.trim().slice(0, 120);
    if (!t) throw new Error('Title cannot be empty.');
    const { error } = await supabase.from('chats').update({ title: t }).eq('id', chatId);
    if (error) throw error;
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

export async function setChatPinned(chatId: string, pinned: boolean): Promise<DbResult<null>> {
  try {
    const { error } = await supabase.from('chats').update({ pinned }).eq('id', chatId);
    if (error) throw error;
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteChat(chatId: string): Promise<DbResult<null>> {
  try {
    const { data: row } = await supabase.from('chats').select('messages').eq('id', chatId).maybeSingle();

    const { error } = await supabase.from('chats').delete().eq('id', chatId);
    if (error) throw error;

    if (row) await removeChatImages(collectImagePaths([row as { messages: unknown }]));
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

export async function clearAllChats(userId: string): Promise<DbResult<null>> {
  try {
    const { data: rows } = await supabase.from('chats').select('messages').eq('user_id', userId);

    const { error } = await supabase.from('chats').delete().eq('user_id', userId);
    if (error) throw error;

    await removeChatImages(collectImagePaths((rows ?? []) as { messages: unknown }[]));
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}

/** All chats for export (up to 1000). */
export async function exportChats(userId: string): Promise<DbResult<Omit<ChatRow, 'user_id'>[]>> {
  try {
    const { data, error } = await supabase
      .from('chats')
      .select('id, title, preview, messages, pinned, created_at, updated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1000);
    if (error) throw error;
    return ok((data ?? []) as Omit<ChatRow, 'user_id'>[]);
  } catch (e) {
    return fail(e);
  }
}

// ─── PROFILE ─────────────────────────────────────────────────────────────────

export async function getProfile(userId: string): Promise<DbResult<Profile>> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, name, username, avatar_url, plan')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    return ok((data as Profile) ?? null);
  } catch (e) {
    return fail(e);
  }
}

/** `plan` is intentionally not editable here: only the server changes it (DB grants block it too). */
export async function updateProfileFields(
  userId: string,
  patch: Partial<Pick<Profile, 'name' | 'username' | 'avatar_url'>>
): Promise<DbResult<Profile>> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', userId)
      .select('id, email, name, username, avatar_url, plan')
      .single();
    if (error) {
      // Unique index violation: username already taken.
      if ((error as any).code === '23505') throw new Error('That username is already taken.');
      throw error;
    }
    return ok(data as Profile);
  } catch (e) {
    return fail(e);
  }
}

const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Uploads the photo to the `avatars` bucket and returns its public URL. */
export async function uploadAvatar(userId: string, file: File): Promise<DbResult<string>> {
  try {
    if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
    if (file.size > AVATAR_MAX_BYTES) throw new Error('Image must be under 5 MB.');

    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${userId}/avatar.${ext}`;

    const { error: upErr } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true, cacheControl: '3600', contentType: file.type });
    if (upErr) {
      if (/bucket not found/i.test(upErr.message)) {
        throw new Error('Photo upload is not set up yet (missing "avatars" bucket). Run supabase/schema.sql.');
      }
      if (/row-level security|policy/i.test(upErr.message)) {
        throw new Error('Photo upload was blocked by a storage policy. Run supabase/schema.sql.');
      }
      throw upErr;
    }
    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    // Cache-bust so the new photo shows everywhere immediately.
    return ok(`${data.publicUrl}?t=${Date.now()}`);
  } catch (e) {
    return fail(e);
  }
}

// ─── SETTINGS ────────────────────────────────────────────────────────────────

export async function getSettings(userId: string): Promise<DbResult<UserSettings>> {
  try {
    const { data, error } = await supabase
      .from('user_settings')
      .select('theme, language')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return { data: data ? ({ ...DEFAULT_SETTINGS, ...data } as UserSettings) : null, error: null };
  } catch (e) {
    return fail(e);
  }
}

export async function saveSettings(userId: string, patch: Partial<UserSettings>): Promise<DbResult<null>> {
  try {
    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' });
    if (error) throw error;
    return ok(null);
  } catch (e) {
    return fail(e);
  }
}