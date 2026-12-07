// lib/askSafety.ts (server only)
// 1) neutralizeUntrusted(): cleans text that comes from files / web pages before it goes to the model
// 2) CitationGuard: streaming filter that removes citations pointing to sources that do not exist
import { randomUUID } from "crypto";

// control chars, zero-width space, word joiner, BOM, bidi overrides (hidden-text tricks).
// ZWNJ/ZWJ (\u200C \u200D) are kept on purpose: Urdu / Persian text needs them.
const HIDDEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u2060\uFEFF\u202A-\u202E]/g;

// anything that looks like one of OUR markers or a chat role marker
const MARKER_RE =
  /\[\s*\/?\s*(?:ATTACHED[\s_-]*FILE|WEB[\s_-]*RESULTS|DIRECT[\s_-]*ANSWER[\s_-]*BOX|WEB[\s_-]*SEARCH[\s_-]*NOTE|SYSTEM|ASSISTANT|DEVELOPER|INST|END[\s_-]*OF)[^\]]*\]/gi;
const ROLE_TAG_RE = /<\/?\s*(?:system|assistant|developer|instructions?)\s*>/gi;
const ROLE_LINE_RE = /^[ \t]*(system|assistant|developer)[ \t]*:/gim;

export function neutralizeUntrusted(text: string): string {
  return String(text ?? "")
    .replace(HIDDEN_RE, "")
    .replace(MARKER_RE, "(marker removed)")
    .replace(ROLE_TAG_RE, "")
    .replace(ROLE_LINE_RE, "$1 -");
}

/** Page text often has footnote marks like [12]. Remove them so they are never mistaken for our source numbers. */
export function stripFootnoteMarks(text: string): string {
  return text.replace(/\[\s*\d{1,3}\s*\]/g, "");
}

export function newNonce(): string {
  return randomUUID().replace(/-/g, "").slice(0, 10);
}

export function safeLabel(text: string, max = 100): string {
  return neutralizeUntrusted(text).replace(/[\[\]"\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Streaming citation filter.
 *  - single [n]  : kept only if 1 <= n <= max, otherwise removed
 *  - [1, 2]      : expanded to [1] [2] when max > 0 and every number is valid (max 4), otherwise left alone
 *  - 【n】        : normalised to [n] (or removed when invalid)
 *  - "[ 1 ]"     : normalised to [1]
 *  - code fences and inline code are never touched (arr[1] stays arr[1])
 */
export class CitationGuard {
  private pending = "";
  private inFence = false;
  private inInline = false;
  private afterCitation = false;

  constructor(private readonly max: number) {}

  push(text: string): string {
    return this.run(this.pending + text, false);
  }

  flush(): string {
    return this.run(this.pending, true);
  }

  private run(b: string, final: boolean): string {
    this.pending = "";
    let out = "";
    let i = 0;

    while (i < b.length) {
      const ch = b[i];

      if (ch === "`") {
        if (b.startsWith("```", i)) {
          this.inFence = !this.inFence;
          this.inInline = false;
          out += "```";
          i += 3;
          this.afterCitation = false;
          continue;
        }
        if (!final && /^`{1,2}$/.test(b.slice(i))) {
          this.pending = b.slice(i);
          break;
        }
        if (!this.inFence) this.inInline = !this.inInline;
        out += ch;
        i++;
        continue;
      }

      if (ch === "\n") {
        this.inInline = false;
        this.afterCitation = false;
        out += ch;
        i++;
        continue;
      }

      if (this.inFence || this.inInline) {
        out += ch;
        i++;
        continue;
      }

      if (ch === "[" || ch === "【") {
        const close = ch === "[" ? "]" : "】";
        const win = b.slice(i, i + 24);
        const ci = win.indexOf(close);

        if (ci === -1) {
          if (!final && b.length - i < 24 && /^[\[【][\s\d,;、，]*$/.test(win)) {
            this.pending = b.slice(i); // maybe a citation that is still arriving
            break;
          }
          out += ch;
          i++;
          this.afterCitation = false;
          continue;
        }

        const inner = win.slice(1, ci);
        if (/^\s*\d{1,3}(?:\s*[,;、，]\s*\d{1,3})*\s*$/.test(inner)) {
          const prev = out.slice(-1);
          const prevOk = prev === "" || /[\s.,;:!?)"'”’»—-]/.test(prev) || this.afterCitation;
          if (prevOk) {
            const nums = inner.split(/[,;、，]/).map((x) => parseInt(x.trim(), 10));
            const valid = (n: number) => n >= 1 && n <= this.max;

            let rep: string | null = null; // null = not a citation, leave the text alone
            if (nums.length === 1) rep = valid(nums[0]) ? `[${nums[0]}]` : "";
            else if (this.max > 0 && nums.length <= 4 && nums.every(valid)) rep = [...new Set(nums)].map((n) => `[${n}]`).join(" ");

            if (rep !== null) {
              i += ci + 1;
              if (rep) {
                out += rep;
                this.afterCitation = true;
              } else if (out.endsWith(" ") && /^[\s.,;:!?)]/.test(b.slice(i, i + 1))) {
                out = out.replace(/ +$/, ""); // tidy "claim [9]." -> "claim."
              }
              continue;
            }
          }
        }

        out += ch;
        i++;
        this.afterCitation = false;
        continue;
      }

      out += ch;
      i++;
      if (!/\s/.test(ch)) this.afterCitation = false;
    }

    // Hold back trailing spaces until the next chunk, so "claim [9]." can be tidied to "claim."
    if (!final) {
      const m = out.match(/ +$/);
      if (m) {
        out = out.slice(0, -m[0].length);
        this.pending = m[0] + this.pending;
      }
    }
    return out;
  }
}
