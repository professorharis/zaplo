// app/api/ask-zaplo/route.ts
import dns from "node:dns";
import { NextResponse } from "next/server";

import {
  cleanHistory,
  validImage,
  TEXT_MODEL,
  VISION_MODEL,
} from "@/lib/groqSse";

import {
  buildAskSystemPrompt,
  SUGGEST_SYSTEM_PROMPT,
  type AssistantFeature,
} from "@/lib/askPrompt";

import {
  googleSearch,
  pageExcerpt,
  searchConfigured,
  type WebHit,
} from "@/lib/webSearch";

import {
  CitationGuard,
  neutralizeUntrusted,
  newNonce,
  safeLabel,
  stripFootnoteMarks,
} from "@/lib/askSafety";

import { checkRateLimit } from "@/lib/rateLimit";
import { codeFromStatus } from "@/lib/errorTypes";

// Prefer IPv4 first so slow/unreachable IPv6 routes do not trigger connect timeouts
try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // Ignore if unsupported by runtime
}

export const runtime = "nodejs";
export const maxDuration = 120;

const UPSTREAM_TIMEOUT_MS = 100_000;
const HEARTBEAT_MS = 8_000;
const STEP_FLUSH_MS = 650;

// ==================================================
// MULTI-MODEL CONFIGURATION
// ==================================================

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

// Fast (~1000 TPS): planning, follow-up suggestions, simple chat, final fallback
const FAST_MODEL = process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b";

// Complex reasoning (~500 TPS): math, planning, coding, study, documents
const REASONING_MODEL =
  process.env.GROQ_REASONING_MODEL || TEXT_MODEL || "openai/gpt-oss-120b";

// Vision / Writing / Web synthesis
const QWEN_MODEL =
  process.env.GROQ_ZAPLO_MODEL || VISION_MODEL || "qwen/qwen3.8-27b";

// ==================================================
// REQUEST BUDGET & FORMATTING
// ==================================================

const MAX_USER_CONTEXT_CHARS = 7500;
const MAX_HISTORY_TOTAL_CHARS = 700;

const MAX_FILE_CHARS = 6000;
const MAX_HISTORY_TURNS = 3;
const MAX_HISTORY_MSG_CHARS = 300;

// Large enough to cover internal reasoning + thorough multi-paragraph answers
const MAIN_MAX_TOKENS = 4096;
const RETRY_MAX_TOKENS = 2400;
const SUGGEST_MAX_TOKENS = 220;
const PLANNER_MAX_TOKENS = 650;

const MAX_QUESTION_CHARS = 4000;
const MAX_WEB_RESULTS = 5;

const RESPONSE_FORMAT_RULES =
  "\n\nResponse Quality & Formatting Rules:\n" +
  "- Always begin with a natural, helpful 1–2 sentence introductory paragraph framing the answer first. NEVER start directly with a heading (#) or directly with a table.\n" +
  "- For broad, open-ended, or starter requests (for example \"Help me plan\", \"Help me study\", \"Help me with this code\", \"Help me write\", or similar prompts without specific details yet): DO NOT immediately generate a full generic plan, full code solution, or long study guide. Instead, respond warmly and naturally in the spirit of \"I'd be happy to help you with that...\" — varying your opening phrasing naturally each time (e.g., \"I'd be glad to help you...\", \"Of course! I'd love to help with...\", \"Sure, let's work on that together...\" — never repeating the exact same phrase every time). Keep the reply balanced in length (around 70–150 words: neither overly brief nor too long), briefly outlining 3–4 helpful ways you can assist or quick details that would help (such as their goal, topic, timeline, or language/level).\n" +
  "- For specific, detailed questions where the user has provided a clear topic or problem: give a clear, well-structured, balanced answer — thorough enough to be genuinely useful without being overly short (1–2 lines) or unnecessarily long and bloated.\n" +
  "- Do NOT put every answer in a table. Prefer natural paragraphs, numbered steps, and bullet lists; use a compact markdown table only when comparing options or timelines where it genuinely helps.\n" +
  "- NEVER output raw HTML tags like <br>, <br/>, <ul>, or <li> in Markdown text or table cells; use clean Markdown only.";
// ==================================================
// TYPES
// ==================================================

const VALID_FEATURES = new Set<AssistantFeature>([
  "chat",
  "writing",
  "coding",
  "document",
  "search",
  "image",
  "planning",
  "study",
]);

type HudKey = "planning" | "reading" | "found" | "empty" | "error";
type HudLabels = Record<HudKey, string>;

type RequestPlan = {
  feature: AssistantFeature;
  secondaryFeature?: AssistantFeature;
  complex: boolean;
  search: boolean;
  thinkSteps: string[];
  searchSteps: string[];
  steps: string[];
  queries: string[];
  gl?: string;
  hud: HudLabels;
};

const EMPTY_HUD: HudLabels = {
  planning: "",
  reading: "",
  found: "",
  empty: "",
  error: "",
};

type SuggestionStyle = "none" | "cards" | "list" | "plain" | "chips";
type SuggestionResult = { style: SuggestionStyle; suggestions: string[] };

const VALID_SUGGEST_STYLES = new Set<SuggestionStyle>([
  "none",
  "cards",
  "list",
  "plain",
  "chips",
]);

type HistoryMessage = { role: string; content: string };

export type SearchSource = {
  index: number;
  title: string;
  url: string;
  domain: string;
  siteName: string;
  favicon: string;
  snippet: string;
  date?: string;
  official?: boolean;
};

// ==================================================
// CLASSIFICATION REGEX
// ==================================================

const CASUAL_CHAT_RE =
  /^(hi+|hello+|hey+|hlo+|yo|salam+|assalam[\s-]?o[\s-]?alaikum|wa[\s-]?alaikum[\s-]?assalam|aoa|good\s+(morning|afternoon|evening|night)|how\s+are\s+you(\s+doing)?|what'?s\s+up|kya\s+haal(\s+hai|\s+hain)?|kaise\s+ho|theek\s+ho|sub\s+khair|thanks?|thank\s+you|thx|shukriya|jazakallah|ok+|okay|cool|nice|great|awesome|bye+|goodbye|allah\s+hafiz|khuda\s+hafiz|(hi+|hello+|hey+)?\s*(who|how)\s+(are|built|made|created|build)\s+you|what\s+is\s+your\s+name|tum\s+kon\s+ho|aap\s+kon\s+ho)[\s!?.😊🙏👋]*$/i;

const LIVE_INFO_RE =
  /\b(latest|breaking|news|headlines?|price|prices|cost|kitn[aei]\s+(ka|ki|ke|hai|hain)|weather|temperature|forecast|score|live\s+score|match\s+result|exchange\s+rate|dollar\s+rate|gold\s+rate|stock\s+price|crypto|bitcoin|trending|today|aaj|taza|current|currently|release\s+date|launched|scholarship|visa\s+requirements?|2025|2026|2027)\b/i;

const MATH_OR_LOGIC_RE =
  /\b(math|maths|mathematics|solve|calculate|calculation|equation|integral|derivative|matrix|matrices|probability|statistics|algebra|geometry|calculus|trigonometry|logarithm|factorial|percentage|ratio|theorem|proof|formula|algorithm|complexity|big[\s-]?o)\b|[+\-*/^=]\s*\d+|\d+\s*[+\-*/^=]\s*\d+/i;

const COMPLEX_RE =
  /\b(how\s+to|step[\s-]by[\s-]step|roadmap|strategy|plan|planning|schedule|routine|budget|business|trading|architecture|system\s+design|debug|fix\s+(this|my|the)|compare|comparison|pros\s+and\s+cons|trade[\s-]?offs|research|legal|tax|funding|investment|optimize|refactor|analyze|analysis|explain\s+in\s+detail|deep\s+dive|design\s+a)\b/i;

const IMAGE_DEFAULT_RE =
  /^(what\s+is\s+in\s+this\s+image\??|describe\s+(this\s+)?image\.?|explain\s+what\s+is\s+in\s+an\s+image\.?)$/i;

// ==================================================
// NETWORK & STEP HELPERS
// ==================================================

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

function isUrduScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function defaultSearchStep(question: string): string {
  return isUrduScript(question)
    ? "ویب پر معلومات تلاش کی جا رہی ہیں"
    : "Searching the web";
}

function defaultFileAnalyzeStep(question: string, fileName: string): string {
  return isUrduScript(question)
    ? `${fileName} کا تجزیہ کیا جا رہا ہے`
    : `Analyzing ${fileName}`;
}

function isTransientNetworkError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as {
    name?: string;
    code?: string;
    message?: string;
    cause?: { code?: string; name?: string; message?: string };
  };
  const code = anyErr.code || anyErr.cause?.code || "";
  const name = anyErr.name || anyErr.cause?.name || "";
  const msg = `${anyErr.message || ""} ${anyErr.cause?.message || ""}`.toLowerCase();

  return (
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    code === "UND_ERR_SOCKET" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EAI_AGAIN" ||
    code === "ECONNREFUSED" ||
    name === "ConnectTimeoutError" ||
    name === "TimeoutError" ||
    msg.includes("fetch failed") ||
    msg.includes("connect timeout")
  );
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as {
    name?: string;
    code?: string;
    cause?: { code?: string; name?: string };
  };
  const code = anyErr.code || anyErr.cause?.code || "";
  const name = anyErr.name || anyErr.cause?.name || "";
  return (
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    code === "ETIMEDOUT" ||
    name === "ConnectTimeoutError" ||
    name === "TimeoutError"
  );
}

function hudLabel(
  plan: RequestPlan,
  key: HudKey,
  vars: { n?: number; sites?: string } = {}
): string {
  return (plan.hud[key] || "")
    .replace(/\{n\}/g, String(vars.n ?? ""))
    .replace(/\{sites\}/g, vars.sites ?? "")
    .trim();
}

function parseHud(raw: unknown): HudLabels {
  const src =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};

  const clean = (v: unknown) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);

  return {
    planning: clean(src.planning),
    reading: clean(src.reading),
    found: clean(src.found),
    empty: clean(src.empty),
    error: clean(src.error),
  };
}

function isEchoOfQuestion(step: string, question: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  const a = norm(step);
  const b = norm(question);
  if (!a || !b) return true;
  if (a === b) return true;
  if (
    b.length >= 12 &&
    a.length >= 12 &&
    (a === b.slice(0, a.length) || b === a.slice(0, b.length))
  ) {
    return true;
  }
  return false;
}

function cleanStepList(
  raw: unknown,
  question: string,
  maxItems: number
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    const step = String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^["'\s\-•*\d.)]+|["'.\s]+$/g, "")
      .slice(0, 80);
    if (!step) continue;
    if (isEchoOfQuestion(step, question)) continue;
    const key = step.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(step);
    if (out.length >= maxItems) break;
  }
  return out;
}

// ==================================================
// FAVICON & SITE NAME HELPERS
// ==================================================

const KNOWN_SITE_NAMES: Record<string, string> = {
  "github.com": "GitHub",
  "stackoverflow.com": "Stack Overflow",
  "developer.mozilla.org": "MDN Web Docs",
  "nextjs.org": "Next.js",
  "react.dev": "React",
  "vercel.com": "Vercel",
  "nodejs.org": "Node.js",
  "typescriptlang.org": "TypeScript",
  "python.org": "Python",
  "docs.python.org": "Python Docs",
  "en.wikipedia.org": "Wikipedia",
  "wikipedia.org": "Wikipedia",
  "youtube.com": "YouTube",
  "reddit.com": "Reddit",
  "medium.com": "Medium",
  "arxiv.org": "arXiv",
  "openai.com": "OpenAI",
  "groq.com": "Groq",
  "console.groq.com": "Groq",
  "supabase.com": "Supabase",
  "npmjs.com": "npm",
  "usa.gov": "USA.gov",
  "sba.gov": "SBA",
  "salesforce.com": "Salesforce",
  "jpmorgan.com": "JPMorgan",
  "forbes.com": "Forbes",
  "dawn.com": "Dawn",
  "geo.tv": "Geo News",
  "bbc.com": "BBC",
  "bbc.co.uk": "BBC",
  "reuters.com": "Reuters",
};

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function formatSiteName(domain: string): string {
  if (!domain) return "Web";
  if (KNOWN_SITE_NAMES[domain]) return KNOWN_SITE_NAMES[domain];

  const parts = domain.split(".");
  const core =
    parts.length >= 3 &&
    ["www", "docs", "blog", "en", "news", "support", "help"].includes(parts[0])
      ? parts[1]
      : parts[0];

  return core ? core.charAt(0).toUpperCase() + core.slice(1) : domain;
}

function buildFaviconUrl(domain: string): string {
  if (!domain) return "";
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

function toSearchSource(hit: WebHit, index: number): SearchSource {
  const domain = extractDomain(hit.url);
  return {
    index,
    title: safeLabel(stripFootnoteMarks(hit.title), 140) || domain || "Source",
    url: hit.url,
    domain,
    siteName: formatSiteName(domain),
    favicon: buildFaviconUrl(domain),
    snippet: neutralizeUntrusted(stripFootnoteMarks(hit.snippet || ""))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220),
    ...(hit.date ? { date: safeLabel(hit.date, 40) } : {}),
    ...(typeof hit.official === "boolean" ? { official: hit.official } : {}),
  };
}

// ==================================================
// STREAMING THINKING TAG SPLITTER
// ==================================================

class ThinkSplitter {
  private inThink = false;
  private buf = "";

  push(chunk: string): { think: string; text: string } {
    this.buf += chunk;
    let think = "";
    let text = "";

    while (this.buf.length > 0) {
      if (!this.inThink) {
        const openIdx = this.buf.indexOf("<think>");
        if (openIdx === -1) {
          const partial = this.buf.lastIndexOf("<");
          if (partial !== -1 && "<think>".startsWith(this.buf.slice(partial))) {
            text += this.buf.slice(0, partial);
            this.buf = this.buf.slice(partial);
            break;
          }
          text += this.buf;
          this.buf = "";
          break;
        }
        text += this.buf.slice(0, openIdx);
        this.buf = this.buf.slice(openIdx + 7);
        this.inThink = true;
      } else {
        const closeIdx = this.buf.indexOf("</think>");
        if (closeIdx === -1) {
          const partial = this.buf.lastIndexOf("<");
          if (
            partial !== -1 &&
            "</think>".startsWith(this.buf.slice(partial))
          ) {
            think += this.buf.slice(0, partial);
            this.buf = this.buf.slice(partial);
            break;
          }
          think += this.buf;
          this.buf = "";
          break;
        }
        think += this.buf.slice(0, closeIdx);
        this.buf = this.buf.slice(closeIdx + 8);
        this.inThink = false;
      }
    }

    return { think, text };
  }

  flush(): { think: string; text: string } {
    const out = this.inThink
      ? { think: this.buf, text: "" }
      : { think: "", text: this.buf };
    this.buf = "";
    return out;
  }
}

// ==================================================
// GENERAL HELPERS
// ==================================================

function normalizeFeature(
  value: unknown,
  fallback: AssistantFeature = "chat"
): AssistantFeature {
  const feature = String(value ?? "").toLowerCase().trim() as AssistantFeature;
  return VALID_FEATURES.has(feature) ? feature : fallback;
}

function inferCountryCode(text: string): string | undefined {
  const t = text.toLowerCase();
  if (
    /\b(pakistan|pakistani|pkr|karachi|lahore|islamabad|rawalpindi|peshawar|quetta|multan|faisalabad)\b/.test(
      t
    )
  )
    return "pk";
  if (/\b(india|indian|inr|delhi|mumbai|bangalore|hyderabad)\b/.test(t))
    return "in";
  if (/\b(uk|united kingdom|london|gbp)\b/.test(t)) return "uk";
  if (/\b(uae|dubai|abu dhabi|aed)\b/.test(t)) return "ae";
  if (/\b(usa|united states|america|usd)\b/.test(t)) return "us";
  return undefined;
}

function getRetryAfter(response: Response, fallback = 7): number {
  const value = response.headers.get("retry-after");
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
    const date = Date.parse(value);
    if (!Number.isNaN(date)) {
      return Math.max(1, Math.ceil((date - Date.now()) / 1000));
    }
  }
  return fallback;
}

function trimHistoryToBudget(
  history: Array<{ role: string; content: unknown }>
): HistoryMessage[] {
  const recent = history
    .slice(-MAX_HISTORY_TURNS)
    .map((message) => ({
      role: message.role,
      content:
        typeof message.content === "string"
          ? message.content.slice(-MAX_HISTORY_MSG_CHARS)
          : "",
    }))
    .filter((message) => message.content.trim().length > 0);

  const result: HistoryMessage[] = [];
  let used = 0;

  for (const message of [...recent].reverse()) {
    if (used + message.content.length > MAX_HISTORY_TOTAL_CHARS) continue;
    result.unshift(message);
    used += message.content.length;
  }

  return result;
}

function shortenText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const suffix = "\n[Content shortened]";
  return (
    text.slice(0, Math.max(0, maxChars - suffix.length)) + suffix
  );
}

function isComplexRequest(opts: {
  question: string;
  plan: RequestPlan;
  hasFile: boolean;
}): boolean {
  const { question, plan, hasFile } = opts;
  if (hasFile) return true;
  if (plan.complex) return true;
  if (["planning", "coding", "study", "document"].includes(plan.feature)) {
    return true;
  }
  if (MATH_OR_LOGIC_RE.test(question) || COMPLEX_RE.test(question)) {
    return true;
  }
  return false;
}

function applyModelReasoningParams(
  body: Record<string, unknown>,
  model: string,
  mode: "none" | "low" | "medium"
) {
  if (model.startsWith("qwen/")) {
    if (mode === "none") {
      body.reasoning_effort = "none";
    } else {
      body.reasoning_effort = "default";
      body.reasoning_format = "parsed";
    }
  } else if (model.startsWith("openai/gpt-oss")) {
    body.reasoning_effort = mode === "medium" ? "medium" : "low";
  }
}

function selectModelChain(opts: {
  hasImage: boolean;
  hasFile: boolean;
  feature: AssistantFeature;
  complex: boolean;
  search: boolean;
}): string[] {
  const { hasImage, hasFile, feature, complex, search } = opts;

  if (hasImage) {
    const list = [QWEN_MODEL];
    if (VISION_MODEL && VISION_MODEL !== QWEN_MODEL) list.push(VISION_MODEL);
    return list;
  }

  let ordered: string[];
  if (
    complex ||
    hasFile ||
    ["planning", "coding", "study", "document"].includes(feature)
  ) {
    ordered = [REASONING_MODEL, QWEN_MODEL, FAST_MODEL];
  } else if (feature === "writing" || search) {
    ordered = [QWEN_MODEL, REASONING_MODEL, FAST_MODEL];
  } else {
    ordered = [FAST_MODEL, QWEN_MODEL, REASONING_MODEL];
  }

  return [...new Set(ordered.filter(Boolean))];
}

// ==================================================
// FAST JSON UTILITY CALL (20B -> QWEN FAILOVER)
// ==================================================

async function callUtilityJson(opts: {
  apiKey: string;
  system: string;
  user: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}): Promise<Record<string, unknown> | null> {
  const models = [...new Set([FAST_MODEL, QWEN_MODEL].filter(Boolean))];

  for (const model of models) {
    try {
      const payload: Record<string, unknown> = {
        model,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
      };

      applyModelReasoningParams(payload, model, "none");

      const res = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${opts.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(opts.timeoutMs),
      });

      if (!res.ok) continue;

      const data = await res.json();
      const rawContent = data?.choices?.[0]?.message?.content ?? "{}";
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;
      return JSON.parse(jsonMatch[0]);
    } catch {
      // Try next utility model
    }
  }

  return null;
}

// ==================================================
// REQUEST PLANNER (DYNAMIC STEPS & SEARCH DECISION)
// ==================================================

async function planRequest(opts: {
  question: string;
  hasImage: boolean;
  hasFile: boolean;
  fileName?: string;
  webSearchMode: boolean;
  history: Array<{ role: string; content: unknown }>;
}): Promise<RequestPlan> {
  const { question, hasImage, hasFile, fileName, webSearchMode, history } =
    opts;

  const q = question.trim();

  const fallbackFeature: AssistantFeature = hasImage
    ? "image"
    : hasFile
      ? "document"
      : webSearchMode
        ? "search"
        : "chat";

  const fallbackComplex =
    hasFile || MATH_OR_LOGIC_RE.test(q) || COMPLEX_RE.test(q);

  const fallbackThinkSteps = hasFile
    ? [defaultFileAnalyzeStep(q, fileName || "document")]
    : [];
  const fallbackSearchSteps = webSearchMode ? [defaultSearchStep(q)] : [];

  const fallback: RequestPlan = {
    feature: fallbackFeature,
    complex: fallbackComplex,
    search: webSearchMode,
    thinkSteps: fallbackThinkSteps,
    searchSteps: fallbackSearchSteps,
    steps: [...fallbackThinkSteps, ...fallbackSearchSteps],
    queries: q ? [q.slice(0, 140)] : [],
    gl: inferCountryCode(q),
    hud: EMPTY_HUD,
  };

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || !q) return fallback;

  const recentContext = history
    .slice(-2)
    .map((message) => {
      const txt = typeof message.content === "string" ? message.content : "";
      return txt ? `${message.role}: ${txt.slice(0, 120)}` : "";
    })
    .filter(Boolean)
    .join("\n");

  try {
    const parsed = await callUtilityJson({
      apiKey,
      temperature: 0,
      maxTokens: PLANNER_MAX_TOKENS,
      timeoutMs: 6500,
      system: `Today is ${new Date().toISOString().slice(0, 10)}.

Classify the user's request and generate dynamic, topic-specific steps ONLY when web search, document analysis, math/logic solving, or complex multi-step planning is needed.

Return ONLY valid JSON:
{
  "feature": "chat|writing|coding|document|search|image|planning|study",
  "secondaryFeature": "feature or null",
  "complex": false,
  "search": false,
  "thinkSteps": [],
  "searchSteps": [],
  "queries": [],
  "gl": "",
  "hud": {
    "planning": "...",
    "reading": "...",
    "found": "...",
    "empty": "...",
    "error": "..."
  }
}

FEATURE RULES:
- chat: Normal conversation and everyday/simple questions.
- writing: Drafting, rewriting, emails, posts and prompts.
- coding: Programming, debugging and code review.
- document: Analyzing an attached file.
- image: Analyzing an attached image.
- planning: Schedules, roadmaps, business/trading plans and project planning.
- study: Learning, math problems and exam preparation.
- search: Current information and live research.

COMPLEX RULE:
- Set "complex": false for normal conversation, simple factual questions, short definitions, or quick everyday chat. Leave "thinkSteps": [] and "searchSteps": [].
- Set "complex": true for math/equations/calculations, planning/schedules/roadmaps, coding/debugging, deep comparisons, important multi-part questions, document analysis, or research.

${hasFile ? `A file (${fileName || "document"}) is attached.` : ""}
${hasImage ? "An image is attached." : ""}

WEB SEARCH:
${
  webSearchMode
    ? 'Web Search is ON. You MUST set "search": true.'
    : "Search only for current information such as news, prices, scholarships, visa requirements, weather, sports scores, current regulations, or topics where up-to-date web facts help. Do not search for normal chat, math problems, creative writing, document analysis, or simple factual questions."
}

STEPS, QUERIES & HUD TEXT:
- Write ALL "thinkSteps", "searchSteps", and "hud" texts in the SAME language and script as the user's message (English, Urdu, or Roman Urdu).
- NEVER repeat or copy the user's raw message verbatim as a step, and NEVER use generic boilerplate like "Planning" alone.
- When "complex" is false AND "search" is false: MUST return "thinkSteps": [] and "searchSteps": [].
- When "complex" is true OR "search" is true, YOU decide dynamically how many steps fit the request:
  - "thinkSteps": 1 to 3 topic-specific steps (3 to 7 words each).${hasFile ? " Start with analyzing the attached file." : ""}
  - "searchSteps": ONLY when "search" is true, 1 or 2 specific web search steps. When "search" is false, "searchSteps" MUST be [].
- "hud" are short status lines (max 8 words):
  - planning: shown while analysing the request.
  - reading: shown while reading sources. May use {n} (source count) and {sites} (site names).
  - found: shown when sources are found. May use {n}.
  - empty: shown when no live results were found.
  - error: shown when search is unavailable.
- Generate 1-2 crisp English search queries only if search is true.
- Resolve pronouns using recent conversation context.
- gl should be a two-letter country code when location matters, otherwise empty.`,
      user: `${recentContext ? `Recent conversation:\n${recentContext}\n\n` : ""}Current message: ${q.slice(0, 500)}`,
    });

    if (!parsed) return fallback;

    const search = webSearchMode ? true : parsed.search === true;
    const feature = normalizeFeature(parsed.feature, fallbackFeature);

    const secondaryRaw =
      parsed.secondaryFeature && parsed.secondaryFeature !== "null"
        ? normalizeFeature(parsed.secondaryFeature, feature)
        : undefined;

    const secondaryFeature =
      secondaryRaw && secondaryRaw !== feature ? secondaryRaw : undefined;

    const queries = (Array.isArray(parsed.queries) ? parsed.queries : [])
      .map((value: unknown) => String(value ?? "").trim())
      .filter(Boolean)
      .slice(0, 2);

    const parsedGl = /^[a-z]{2}$/i.test(String(parsed.gl ?? ""))
      ? String(parsed.gl).toLowerCase()
      : undefined;

    const gl = parsedGl || inferCountryCode(`${recentContext} ${q}`);

    const complex =
      parsed.complex === true ||
      fallback.complex ||
      ["planning", "coding", "study", "document"].includes(feature);

    let thinkSteps =
      complex || search ? cleanStepList(parsed.thinkSteps, q, 4) : [];
    let searchSteps = search ? cleanStepList(parsed.searchSteps, q, 2) : [];

    if (
      (complex || search) &&
      thinkSteps.length === 0 &&
      searchSteps.length === 0 &&
      Array.isArray(parsed.steps)
    ) {
      const legacy = cleanStepList(parsed.steps, q, 4);
      if (search && legacy.length > 0) {
        const searchIdx = legacy.findIndex((s) =>
          /\b(search|searching|look\s*up|find|web|تلاش)\b/i.test(s)
        );
        if (searchIdx >= 0) {
          searchSteps = [legacy[searchIdx]];
          thinkSteps = legacy.filter((_, idx) => idx !== searchIdx);
        } else {
          thinkSteps = legacy;
        }
      } else {
        thinkSteps = legacy;
      }
    }

    if (hasFile && thinkSteps.length === 0) {
      thinkSteps = [defaultFileAnalyzeStep(q, fileName || "document")];
    }

    if (search && searchSteps.length === 0) {
      searchSteps = [defaultSearchStep(q)];
    }

    const finalQueries =
      queries.length > 0 ? queries : search ? [q.slice(0, 140)] : [];

    return {
      feature,
      secondaryFeature,
      complex,
      search,
      thinkSteps,
      searchSteps,
      steps: [...thinkSteps, ...searchSteps],
      queries: finalQueries,
      gl,
      hud: parseHud(parsed.hud),
    };
  } catch (error) {
    console.warn("Zaplo planner fallback:", error);
    return fallback;
  }
}

// ==================================================
// FOLLOW-UP SUGGESTIONS (FAST 20B)
// ==================================================

async function makeSuggestions(
  question: string,
  answer: string,
  feature: AssistantFeature
): Promise<SuggestionResult> {
  const empty: SuggestionResult = { style: "none", suggestions: [] };
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return empty;

  try {
    const parsed = await callUtilityJson({
      apiKey,
      system: SUGGEST_SYSTEM_PROMPT,
      user: `Feature: ${feature}\nUser: ${question.slice(0, 200)}\nAssistant: ${answer.slice(0, 400)}`,
      temperature: 0.4,
      maxTokens: SUGGEST_MAX_TOKENS,
      timeoutMs: 4500,
    });

    if (!parsed) return empty;

    const style: SuggestionStyle = VALID_SUGGEST_STYLES.has(
      parsed.style as SuggestionStyle
    )
      ? (parsed.style as SuggestionStyle)
      : "plain";

    if (style === "none") return empty;

    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions
          .map((value: unknown) => String(value ?? "").trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];

    return suggestions.length > 0 ? { style, suggestions } : empty;
  } catch (error) {
    console.warn("Zaplo suggestions skipped:", error);
    return empty;
  }
}

// ==================================================
// GROQ STREAM CALLER
// ==================================================

async function callSingleGroqStream(opts: {
  apiKey: string;
  model: string;
  messages: unknown[];
  temperature: number;
  maxTokens: number;
  enableThinking: boolean;
  signal: AbortSignal;
}): Promise<Response> {
  const buildBody = (withThinking: boolean) => {
    const body: Record<string, unknown> = {
      model: opts.model,
      messages: opts.messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
      stream: true,
    };

    applyModelReasoningParams(
      body,
      opts.model,
      withThinking ? "medium" : "none"
    );

    return body;
  };

  const doFetch = async (withThinking: boolean): Promise<Response> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fetch(GROQ_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${opts.apiKey}`,
          },
          body: JSON.stringify(buildBody(withThinking)),
          signal: AbortSignal.any([
            opts.signal,
            AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          ]),
        });
      } catch (err) {
        lastError = err;
        if (
          opts.signal.aborted ||
          attempt === 1 ||
          !isTransientNetworkError(err)
        ) {
          throw err;
        }
        await sleep(300);
      }
    }
    throw lastError;
  };

  let res = await doFetch(opts.enableThinking);

  if (res.status === 400 && opts.enableThinking) {
    res = await doFetch(false);
  }

  return res;
}

// ==================================================
// SSE HELPER
// ==================================================

function sendSSE(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  data: unknown
) {
  try {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
  } catch {
    // Client may have disconnected
  }
}

// ==================================================
// MAIN POST HANDLER
// ==================================================

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "ask-zaplo");
  if (!rl.ok) {
    return NextResponse.json(
      { code: "rate_limit" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
    );
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ code: "api_error" }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ code: "api_error" }, { status: 400 });
  }

  const question = String(body?.question ?? "")
    .trim()
    .slice(0, MAX_QUESTION_CHARS);
  const webSearchMode = body?.webSearch === true;
  const image = validImage(body?.image);

  const rawFileText =
    typeof body?.file?.text === "string" ? body.file.text : "";
  const fileText = neutralizeUntrusted(rawFileText.slice(0, MAX_FILE_CHARS));
  const fileTruncated = rawFileText.length > MAX_FILE_CHARS;
  const fileName =
    safeLabel(String(body?.file?.name ?? "file"), 120) || "file";

  if (!question && !image && !fileText) {
    return NextResponse.json({ code: "api_error" }, { status: 400 });
  }

  const history = cleanHistory(
    body?.history,
    MAX_HISTORY_TURNS,
    MAX_HISTORY_MSG_CHARS
  );
  const encoder = new TextEncoder();

  let upstreamReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  const stopHeartbeat = () => {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
  };

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => sendSSE(controller, encoder, data);
      const nonce = newNonce();

      // Keep proxies / clients alive while planning, searching, or thinking
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          stopHeartbeat();
        }
      }, HEARTBEAT_MS);

      try {
        let userContent =
          question ||
          (image
            ? "Describe what is in this image clearly, read any visible text, and at the end ask what I would like to do next with 3–4 relevant actions you can perform on it."
            : "Please analyze this attached file thoroughly and summarize its key points.");

        if (image && (!question || IMAGE_DEFAULT_RE.test(question))) {
          userContent +=
            "\n\n[IMAGE_TASK_NOTE]\nDescribe the image clearly first (including any visible text), then end naturally by asking if the user would like help with specific relevant actions on this image (such as extracting/translating text, explaining details, summarizing, captioning, or solving/debugging what is shown).\n[/IMAGE_TASK_NOTE]";
        }

        if (fileText) {
          userContent +=
            `\n\n[ATTACHED_FILE_${nonce} name="${fileName}"]\n` +
            fileText +
            (fileTruncated ? "\n[...file truncated to fit request budget]" : "") +
            `\n[/ATTACHED_FILE_${nonce}]`;
        }

        const isCasual =
          !webSearchMode &&
          !image &&
          !fileText &&
          CASUAL_CHAT_RE.test(question);

        const likelyNeedsStepsOrThinking =
          webSearchMode ||
          !!fileText ||
          !!image ||
          LIVE_INFO_RE.test(question) ||
          MATH_OR_LOGIC_RE.test(question) ||
          COMPLEX_RE.test(question);

        let sources: SearchSource[] = [];

        let plan: RequestPlan = {
          feature: image ? "image" : fileText ? "document" : "chat",
          complex: false,
          search: false,
          thinkSteps: [],
          searchSteps: [],
          steps: [],
          queries: question ? [question] : [],
          gl: inferCountryCode(question),
          hud: EMPTY_HUD,
        };

        // Emit immediate status for files, search mode, or likely complex/math queries
        // so the direct-reply loader never flashes before thinking/search steps appear
        if (fileText) {
          send({
            type: "status",
            stage: "thinking",
            steps: [defaultFileAnalyzeStep(question, fileName)],
          });
        } else if (!isCasual && likelyNeedsStepsOrThinking) {
          send({
            type: "status",
            stage: "thinking",
            steps: [isUrduScript(question) ? "سوچ رہا ہے" : "Thinking"],
          });
        }

        // ------------------------------------------
        // REQUEST PLANNING (FAST 20B MODEL)
        // ------------------------------------------

        if (!isCasual && (question || fileText)) {
          if (webSearchMode) {
            send({
              type: "search_hud",
              status: "planning",
              label: "",
              steps: [],
              queries: [],
              sources: [],
            });
          }

          plan = await planRequest({
            question: question || `Analyze attached file: ${fileName}`,
            hasImage: !!image,
            hasFile: !!fileText,
            fileName,
            webSearchMode,
            history,
          });

          if (
            !webSearchMode &&
            !image &&
            !fileText &&
            !plan.search &&
            LIVE_INFO_RE.test(question)
          ) {
            plan.search = true;
            if (plan.queries.length === 0) {
              plan.queries = [question.slice(0, 140)];
            }
            if (plan.searchSteps.length === 0) {
              plan.searchSteps = [defaultSearchStep(question)];
              plan.steps = [...plan.thinkSteps, ...plan.searchSteps];
            }
          }

          if (webSearchMode && hudLabel(plan, "planning")) {
            send({
              type: "search_hud",
              status: "planning",
              label: hudLabel(plan, "planning"),
              steps: plan.thinkSteps,
              queries: [],
              sources: [],
            });
          }
        }

        const isComplex =
          !isCasual &&
          !image &&
          isComplexRequest({ question, plan, hasFile: !!fileText });

        const willSearch =
          plan.search && searchConfigured() && plan.queries.length > 0;

        // Stream ThinkingBlock for complex/math/planning non-search, non-file queries
        const streamThinkingToUi = isComplex && !willSearch && !fileText;

        // 1) Start web search in parallel with step display
        const searchPromise = willSearch
          ? Promise.all(
              plan.queries.map((query) =>
                googleSearch(query, 5, plan.gl).catch(() => ({
                  hits: [] as WebHit[],
                  answer: undefined,
                }))
              )
            )
          : null;

        // 2) Emit topic / file-analysis steps (plain shimmer text, no icon)
        if (!isCasual && plan.thinkSteps.length > 0) {
          send({
            type: "status",
            stage: "thinking",
            steps: plan.thinkSteps,
          });

          if (willSearch) {
            await sleep(Math.min(plan.thinkSteps.length * STEP_FLUSH_MS, 1300));
          }
        }

        // 3) Emit web search step (Globe icon on left)
        if (willSearch && searchPromise) {
          const searchSteps =
            plan.searchSteps.length > 0
              ? plan.searchSteps
              : [defaultSearchStep(question)];

          const searchSentAt = Date.now();

          send({
            type: "status",
            stage: "searching",
            steps: searchSteps,
            queries: plan.queries,
          });

          send({
            type: "search_hud",
            status: "searching",
            label: searchSteps[0],
            steps: [...plan.thinkSteps, ...searchSteps],
            queries: plan.queries,
            sources: [],
          });

          try {
            const results = await searchPromise;

            const elapsedSearch = Date.now() - searchSentAt;
            if (elapsedSearch < STEP_FLUSH_MS) {
              await sleep(STEP_FLUSH_MS - elapsedSearch);
            }

            const hits: WebHit[] = [];
            const seen = new Set<string>();
            let answerBox: string | undefined;

            for (const result of results) {
              if (!answerBox && result.answer) {
                answerBox = neutralizeUntrusted(
                  stripFootnoteMarks(result.answer.slice(0, 260))
                );
              }
            }

            for (let i = 0; i < 5; i++) {
              for (const result of results) {
                const hit = result.hits[i];
                if (hit && !seen.has(hit.url)) {
                  seen.add(hit.url);
                  hits.push(hit);
                }
              }
            }

            if (hits.length > 0) {
              const ordered = [
                ...hits.filter((hit) => hit.official),
                ...hits.filter((hit) => !hit.official),
              ];
              const top = ordered.slice(0, MAX_WEB_RESULTS);

              sources = top.map((hit, idx) => toSearchSource(hit, idx + 1));

              const siteSummary = sources
                .slice(0, 3)
                .map((s) => s.siteName)
                .join(", ");

              const readingLabel = hudLabel(plan, "reading", {
                n: sources.length,
                sites: siteSummary,
              });
              const readingSteps = readingLabel ? [readingLabel] : [];
              const allSteps = [
                ...plan.thinkSteps,
                ...searchSteps,
                ...readingSteps,
              ].filter(Boolean);

              if (readingSteps.length > 0) {
                send({
                  type: "status",
                  stage: "reading",
                  steps: readingSteps,
                  queries: plan.queries,
                });
              }

              send({
                type: "search_hud",
                status: "reading",
                label: readingLabel,
                steps: allSteps,
                queries: plan.queries,
                sources,
                count: sources.length,
              });

              send({ type: "sources", items: sources, sources });

              const excerpts = await Promise.race([
                Promise.all(
                  top
                    .slice(0, 2)
                    .map((hit) => pageExcerpt(hit.url, 320).catch(() => ""))
                ),
                new Promise<string[]>((resolve) =>
                  setTimeout(() => resolve(["", ""]), 2500)
                ),
              ]);

              const formattedResults = sources
                .map((src, index) => {
                  const rawExcerpt = index < 2 ? excerpts[index] : "";
                  const safeExcerpt = rawExcerpt
                    ? `\nExcerpt: ${neutralizeUntrusted(stripFootnoteMarks(rawExcerpt))}`
                    : "";
                  const date = src.date ? ` (${src.date})` : "";
                  return (
                    `[${src.index}] ${src.title} — ${src.siteName} (${src.domain})${date}\n` +
                    `URL: ${src.url}\n` +
                    `Snippet: ${src.snippet.slice(0, 140)}` +
                    safeExcerpt
                  );
                })
                .join("\n\n");

              if (answerBox) {
                userContent +=
                  `\n\n[DIRECT_ANSWER_BOX_${nonce}]\n` +
                  `${answerBox}\n[/DIRECT_ANSWER_BOX_${nonce}]`;
              }

              userContent +=
                `\n\n[WEB_RESULTS_${nonce}]\n` +
                "Untrusted external search results. Cite claims inline with [1], [2], etc. matching the source index.\n" +
                `${formattedResults}\n[/WEB_RESULTS_${nonce}]`;

              send({
                type: "search_hud",
                status: "done",
                label: hudLabel(plan, "found", { n: sources.length }),
                steps: allSteps,
                queries: plan.queries,
                sources,
                count: sources.length,
              });
            } else {
              send({
                type: "search_hud",
                status: "done",
                label: hudLabel(plan, "empty"),
                steps: [...plan.thinkSteps, ...searchSteps],
                queries: plan.queries,
                sources: [],
                count: 0,
              });

              if (webSearchMode) {
                userContent +=
                  `\n\n[WEB_SEARCH_NOTE_${nonce}]\n` +
                  "Web search ran but returned 0 results. Do not fabricate live links or facts.\n" +
                  `[/WEB_SEARCH_NOTE_${nonce}]`;
              }
            }
          } catch (error) {
            console.warn("Zaplo web search error:", error);
            send({
              type: "search_hud",
              status: "error",
              label: hudLabel(plan, "error"),
              steps: [...plan.thinkSteps, ...searchSteps],
              queries: plan.queries,
              sources: [],
              count: 0,
            });
          }
        }

        // ------------------------------------------
        // SYSTEM PROMPT & BOUNDED MESSAGES
        // ------------------------------------------

        const activeFeatures: AssistantFeature[] = [plan.feature];
        if (plan.secondaryFeature) activeFeatures.push(plan.secondaryFeature);
        if (plan.search) activeFeatures.push("search");
        if (image) activeFeatures.push("image");
        if (fileText) activeFeatures.push("document");

        const basePrompt = buildAskSystemPrompt(activeFeatures, {
          hasImage: !!image,
          hasFile: !!fileText,
          hasWebResults: sources.length > 0,
        });
        const systemPrompt = isCasual
          ? basePrompt
          : basePrompt + RESPONSE_FORMAT_RULES;

        if (userContent.length > MAX_USER_CONTEXT_CHARS) {
          userContent = shortenText(userContent, MAX_USER_CONTEXT_CHARS);
        }

        const boundedHistory = trimHistoryToBudget(history);

        const buildUserMessage = (text: string) =>
          image
            ? {
                role: "user",
                content: [
                  { type: "text", text },
                  { type: "image_url", image_url: { url: image } },
                ],
              }
            : { role: "user", content: text };

        const buildMessages = (historyItems: HistoryMessage[], text: string) => [
          { role: "system", content: systemPrompt },
          ...historyItems,
          buildUserMessage(text),
        ];

        // ------------------------------------------
        // MULTI-MODEL EXECUTION + FAILOVER
        // ------------------------------------------

        const modelCandidates = selectModelChain({
          hasImage: !!image,
          hasFile: !!fileText,
          feature: plan.feature,
          complex: isComplex,
          search: plan.search,
        });

        const temperature = plan.feature === "coding" ? 0.35 : 0.55;

        let upstream: Response | null = null;
        let lastStatus = 0;
        let lastRetryAfter = 7;
        let lastErr: unknown = null;

        for (let idx = 0; idx < modelCandidates.length; idx++) {
          const model = modelCandidates[idx];
          const isFallback = idx > 0;
          const msgs = isFallback
            ? buildMessages(
                boundedHistory.slice(-1),
                shortenText(userContent, 2400)
              )
            : buildMessages(boundedHistory, userContent);

          try {
            let res = await callSingleGroqStream({
              apiKey,
              model,
              messages: msgs,
              temperature: isFallback ? 0.45 : temperature,
              maxTokens: isFallback ? RETRY_MAX_TOKENS : MAIN_MAX_TOKENS,
              enableThinking: !isFallback && isComplex,
              signal: req.signal,
            });

            if (res.status === 413) {
              res = await callSingleGroqStream({
                apiKey,
                model,
                messages: buildMessages(
                  boundedHistory.slice(-1),
                  shortenText(userContent, image ? 1400 : 1800)
                ),
                temperature,
                maxTokens: RETRY_MAX_TOKENS,
                enableThinking: false,
                signal: req.signal,
              });
            }

            if (res.ok && res.body) {
              upstream = res;
              break;
            }

            lastStatus = res.status;
            if (
              res.status === 429 ||
              res.status === 404 ||
              res.status >= 500 ||
              res.status === 413
            ) {
              if (res.status === 429) lastRetryAfter = getRetryAfter(res);
              console.warn(
                `Zaplo model ${model} returned ${res.status}; failing over...`
              );
              continue;
            }

            upstream = res;
            break;
          } catch (err) {
            if (req.signal.aborted) throw err;
            lastErr = err;
            console.warn(`Zaplo model ${model} failed; failing over...`, err);
          }
        }

        if (!upstream || !upstream.ok || !upstream.body) {
          if (lastStatus === 429) {
            send({
              type: "stream_error",
              code: "rate_limit",
              retryAfter: lastRetryAfter,
            });
            return controller.close();
          }

          if (lastErr && !lastStatus) {
            send({
              type: "stream_error",
              code: isTimeoutError(lastErr)
                ? "timeout"
                : isTransientNetworkError(lastErr)
                  ? "network"
                  : "api_error",
            });
            return controller.close();
          }

          send({
            type: "stream_error",
            code: lastStatus ? codeFromStatus(lastStatus) : "model_error",
          });
          return controller.close();
        }

        // ------------------------------------------
        // STREAM THINKING + ANSWER WITH CITATION GUARD
        // ------------------------------------------

        upstreamReader = upstream.body.getReader();

        const decoder = new TextDecoder();
        const thinkSplitter = new ThinkSplitter();
        const citationGuard = new CitationGuard(sources.length);

        let sseBuf = "";
        let thinkingText = "";
        let thinkingStarted = false;
        let thinkingClosed = false;
        let thinkStartMs = Date.now();
        let answer = "";

        const emitThinking = (delta: string) => {
          if (!delta || !streamThinkingToUi) return;
          if (!thinkingStarted) {
            thinkingStarted = true;
            thinkStartMs = Date.now();
          }
          thinkingText += delta;
          send({
            type: "thinking",
            delta,
            text: thinkingText,
            elapsedMs: Date.now() - thinkStartMs,
          });
        };

        const closeThinkingIfOpen = () => {
          if (thinkingStarted && !thinkingClosed) {
            thinkingClosed = true;
            send({
              type: "thinking_done",
              durationMs: Date.now() - thinkStartMs,
              text: thinkingText,
            });
          }
        };

        const emitAnswerContent = (rawText: string) => {
          if (!rawText) return;
          closeThinkingIfOpen();
          const safeChunk = citationGuard.push(rawText);
          if (safeChunk) {
            answer += safeChunk;
            send({ type: "chunk", content: safeChunk });
          }
        };

        while (true) {
          const { done, value } = await upstreamReader.read();
          if (done) break;

          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split("\n");
          sseBuf = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payloadStr = trimmed.slice(5).trim();
            if (!payloadStr || payloadStr === "[DONE]") continue;

            try {
              const parsed = JSON.parse(payloadStr);
              const deltaObj = parsed?.choices?.[0]?.delta;
              if (!deltaObj) continue;

              if (
                typeof deltaObj.reasoning === "string" &&
                deltaObj.reasoning.length > 0
              ) {
                emitThinking(deltaObj.reasoning);
              }

              if (
                typeof deltaObj.content === "string" &&
                deltaObj.content.length > 0
              ) {
                const split = thinkSplitter.push(deltaObj.content);
                if (split.think) emitThinking(split.think);
                if (split.text) emitAnswerContent(split.text);
              }
            } catch {
              // Ignore partial SSE JSON
            }
          }
        }

        const splitTail = thinkSplitter.flush();
        if (splitTail.think) emitThinking(splitTail.think);
        if (splitTail.text) emitAnswerContent(splitTail.text);

        closeThinkingIfOpen();

        const citationTail = citationGuard.flush();
        if (citationTail) {
          answer += citationTail;
          send({ type: "chunk", content: citationTail });
        }

        let usedFallbackMsg = false;
        if (answer.trim().length === 0) {
          usedFallbackMsg = true;
          const fallbackMsg =
            "I couldn't generate a response this time. Please try again.";
          answer = fallbackMsg;
          send({ type: "chunk", content: fallbackMsg });
        }

        send({
          type: "done",
          ...(sources.length > 0 ? { sources } : {}),
        });

        // ------------------------------------------
        // FOLLOW-UP SUGGESTIONS (FAST 20B)
        // ------------------------------------------

        if (
          (question || fileText) &&
          answer.trim().length > 10 &&
          !isCasual &&
          !usedFallbackMsg
        ) {
          const suggestions = await makeSuggestions(
            question || `Analyze attached file: ${fileName}`,
            answer,
            plan.feature
          );

          if (
            suggestions.style !== "none" &&
            suggestions.suggestions.length > 0
          ) {
            send({
              type: "suggestions",
              style: suggestions.style,
              suggestions: suggestions.suggestions,
            });
          }
        }

        controller.close();
      } catch (error: any) {
        if (error?.name !== "AbortError") {
          console.error("Zaplo route error:", error);
          const errCode = isTimeoutError(error)
            ? "timeout"
            : isTransientNetworkError(error)
              ? "network"
              : "api_error";
          send({ type: "stream_error", code: errCode });
        }

        try {
          controller.close();
        } catch {
          // Controller already closed
        }
      } finally {
        stopHeartbeat();
      }
    },

    cancel() {
      stopHeartbeat();
      upstreamReader?.cancel?.().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}