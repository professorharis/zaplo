'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Mail, User as UserIcon, X } from 'lucide-react';
import { Avatar } from '@/components/dashboard/Shared';
import { useProfile } from '@/hooks/useProfile';
import { uploadAvatar } from '@/lib/db';

const FONT_BODY = "'Inter', ui-sans-serif, system-ui, sans-serif";
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: any;
}

export function ProfileModal({ open, onClose, user }: ProfileModalProps) {
  const { profile, updateProfile } = useProfile();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const savedName =
    profile?.name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'User';
  const email = profile?.email || user?.email || '';

  // Reset transient edit state whenever the modal opens
  useEffect(() => {
    if (!open) return;
    setEditing(false);
    setError('');
    setAvatarFile(null);
    setAvatarPreview(null);
  }, [open]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const startEditing = () => {
    setName(savedName);
    setError('');
    setEditing(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError('Image must be under 5 MB.');
      return;
    }

    setError('');
    setAvatarFile(file);

    const reader = new FileReader();
    reader.onload = () => setAvatarPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required.');
      return;
    }
    if (!user?.id) {
      setError('You must be signed in.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      let avatarUrl: string | undefined = profile?.avatar_url ?? undefined;
      let photoWarning = '';

      if (avatarFile) {
        const { data: url, error: uploadErr } = await uploadAvatar(
          user.id,
          avatarFile
        );
        if (uploadErr || !url) {
          photoWarning = uploadErr?.message || 'Photo upload failed.';
        } else {
          avatarUrl = url;
        }
      }

      // Always persist the updated name even if the avatar upload fails
      await updateProfile({ name: trimmed, avatar_url: avatarUrl });

      if (photoWarning) {
        setError(`Your name was saved, but the photo failed: ${photoWarning}`);
      } else {
        setAvatarFile(null);
        setAvatarPreview(null);
        setEditing(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const displayedAvatar = avatarPreview || profile?.avatar_url || undefined;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-0 sm:p-4"
      style={{ fontFamily: FONT_BODY }}
      role="dialog"
      aria-modal="true"
      aria-label="Profile"
    >
      {/* Backdrop (visible on desktop) */}
      <div
        className="hidden sm:block fixed inset-0 bg-stone-900/30 backdrop-blur-[2px]"
        onClick={() => !saving && onClose()}
      />

      {/* Full-screen sheet on mobile, centered card on desktop */}
      <div className="relative flex flex-col w-full h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-[500px] bg-white rounded-none sm:rounded-3xl border-0 sm:border sm:border-stone-100 shadow-none sm:shadow-2xl overflow-hidden animate-[scyraFadeIn_0.16s_ease-out]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-8 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-7 pb-4 border-b border-stone-100 sm:border-b-0 flex-shrink-0">
          <h2 className="text-[19px] font-semibold text-stone-900">
            {editing ? 'Edit profile' : 'Profile'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close profile"
            className="p-2 -mr-2 rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-800 disabled:opacity-40 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-5 sm:pt-1 sm:pb-8 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {!editing ? (
            <div className="space-y-6">
              {/* Summary Card */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 p-4 rounded-2xl bg-stone-50/80 border border-stone-100">
                <Avatar name={savedName} src={profile?.avatar_url} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-[18px] font-semibold text-stone-900 truncate">
                    {savedName}
                  </p>
                  <p className="text-[13.5px] text-stone-500 truncate mt-0.5">
                    {email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startEditing}
                  className="px-4 py-2 rounded-full text-[13px] font-medium border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 transition-colors flex-shrink-0"
                >
                  Edit profile
                </button>
              </div>

              {/* Account Details */}
              <div className="rounded-2xl border border-stone-100 divide-y divide-stone-100">
                <div className="flex items-center justify-between px-4 py-3.5 gap-4">
                  <div className="flex items-center gap-2.5 text-[13.5px] text-stone-500 flex-shrink-0">
                    <UserIcon className="w-4 h-4" />
                    <span>Display name</span>
                  </div>
                  <span className="text-[14px] font-medium text-stone-900 truncate">
                    {savedName}
                  </span>
                </div>

                <div className="flex items-center justify-between px-4 py-3.5 gap-4">
                  <div className="flex items-center gap-2.5 text-[13.5px] text-stone-500 flex-shrink-0">
                    <Mail className="w-4 h-4" />
                    <span>Email address</span>
                  </div>
                  <span className="text-[14px] font-medium text-stone-900 truncate">
                    {email}
                  </span>
                </div>
              </div>

              {error && <p className="text-[13px] text-red-600">{error}</p>}
            </div>
          ) : (
            <div className="flex flex-col min-h-full">
              {/* Avatar Picker */}
              <div className="flex flex-col items-center mb-6">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-full overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                    title="Change photo"
                  >
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="Avatar preview"
                        className="w-24 h-24 rounded-full object-cover"
                      />
                    ) : (
                      <div className="scale-125 origin-center my-3 mx-3">
                        <Avatar
                          name={name || savedName}
                          src={displayedAvatar}
                          size="lg"
                        />
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload photo"
                    aria-label="Upload photo"
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-white border border-stone-200 shadow-sm flex items-center justify-center hover:bg-stone-50"
                  >
                    <Camera className="w-4 h-4 text-stone-600" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>
                <p className="text-[12.5px] text-stone-400 mt-2">
                  Profile picture is optional
                </p>
              </div>

              {/* Form Fields */}
              <div className="space-y-4">
                <div>
                  <label className="block text-[12.5px] font-medium text-stone-600 mb-1.5">
                    Name
                  </label>
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
                    placeholder="Your name"
                    className="w-full text-[14.5px] text-stone-800 px-3.5 py-2.5 rounded-xl border border-stone-200 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-stone-600 mb-1.5">
                    Email
                  </label>
                  <p className="text-[14.5px] text-stone-500 px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-100 truncate">
                    {email}
                  </p>
                </div>
              </div>

              {error && <p className="mt-3 text-[13px] text-red-600">{error}</p>}

              {/* Actions */}
              <div className="mt-auto sm:mt-6 pt-6 sm:pt-0 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-full text-[13.5px] font-medium text-stone-600 border border-stone-200 hover:bg-stone-50 disabled:opacity-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving || !name.trim()}
                  className="px-5 py-2.5 rounded-full text-[13.5px] font-semibold text-white bg-stone-900 hover:bg-stone-700 disabled:opacity-40 flex items-center gap-1.5 transition-colors"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ProfileModal;