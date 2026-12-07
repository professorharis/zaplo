import type React from 'react';

// =========================================================================
// Typography & Script Detection
// =========================================================================

export const FONT_HEADING = 'var(--font-heading)';
export const FONT_BODY = 'var(--font-body)';

// Script-specific font stacks so Urdu/Arabic and Devanagari render cleanly
export const FONT_URDU = "'Noto Sans Urdu', 'Arial', sans-serif";
export const FONT_DEVANAGARI =
  "'Noto Sans Devanagari', 'Inter', ui-sans-serif, system-ui, sans-serif";

const ARABIC_URDU_SCRIPT_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_SCRIPT_REGEX = /[\u0900-\u097F]/;

/**
 * Picks an appropriate font family and text direction ('rtl' or 'ltr')
 * based on the Unicode script detected in the message.
 */
export function getMessageTypography(text: string): {
  fontFamily: string;
  dir: 'rtl' | 'ltr';
} {
  if (ARABIC_URDU_SCRIPT_REGEX.test(text)) {
    return { fontFamily: FONT_URDU, dir: 'rtl' };
  }
  if (DEVANAGARI_SCRIPT_REGEX.test(text)) {
    return { fontFamily: FONT_DEVANAGARI, dir: 'ltr' };
  }
  return { fontFamily: FONT_BODY, dir: 'ltr' };
}

// =========================================================================
// Shared Chat & Sidebar Types
// =========================================================================

export type InputType = 'text' | 'sms' | 'email' | 'url';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: string;
  pinned?: boolean;
  raw?: any;
}

/** A single user or assistant turn in a chat thread. */
export interface FollowUpMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Optional follow-up suggestion chips shown on assistant turns. */
  suggestions?: string[];
}

// =========================================================================
// Surface Color Tokens
// =========================================================================

export const SIDEBAR_BG = 'bg-[#FCFCFC]';
export const MAIN_AREA_BG = 'bg-[#F3F3F3]';
export const PAGE_BASE_BG = 'bg-[#FFFFFF]';