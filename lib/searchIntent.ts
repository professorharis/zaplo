// lib/searchIntent.ts
// Lightweight heuristic safety net for automatic web search detection.
// Used alongside the LLM planner so time-sensitive queries still trigger
// search even if the planner misses them or falls back.

const EXPLICIT_SEARCH_RE =
  /\b(search|google|look\s*up|look\s+it\s+up|find\s+(it\s+)?online|check\s+online|check\s+(the\s+)?(web|internet|net)|web\s*search|on\s+the\s+(web|internet)|(search|dhoond|dhund|talash)\s*(kar|karo|karna|kro)|net\s+(pe|par)\s+(dekh|check)|internet\s+(pe|par)\s+(dekh|check)|online\s+check)\b/i;

const STRONG_LIVE_INFO_RE = new RegExp(
  "\\b(" +
    [
      // Freshness
      "latest|newest|breaking|trending|up[-\\s]?to[-\\s]?date|just\\s+(released|launched|announced)",
      // News
      "news|headlines?|updates?\\s+(on|about)",
      // Weather
      "weather|forecast|temperature|mausam|barish|humidity",
      // Sports & elections
      "(live\\s+)?scores?|fixtures?|standings|points\\s+table|match\\s+(result|today|schedule)|who\\s+won|election\\s+results?",
      // Finance & pricing
      "exchange\\s+rate|(dollar|usd|euro|gold|silver|petrol|diesel)\\s+(rate|price)|stock\\s+price|share\\s+price|crypto|bitcoin|ethereum",
      "prices?|pricing|how\\s+much\\s+(is|does|are|do)|kitn[aei]\\s+(ka|ki|ke|hai|hain|ho|mil)|rate\\s+(kya|kitna)",
      // Products & reviews
      "release\\s+date|launch(ed)?\\s+date|in\\s+stock|available\\s+(in|at|on)|where\\s+to\\s+buy|best\\s+.{2,40}\\s+(under|below|for|in)|top\\s+\\d+|reviews?\\s+of",
      // Official / admissions / policies
      "scholarships?|admissions?|admission\\s+open|last\\s+date|deadline|date\\s*sheet|roll\\s+number\\s+slip|merit\\s+list|visa\\s+(requirements?|fee|process)|fee\\s+structure|tax\\s+rate|new\\s+(law|rule|policy)",
      // Local intent
      "near\\s+me|nearby|open\\s+now|closest",
    ].join("|") +
    ")\\b",
  "i"
);

const ROLE_HOLDER_RE =
  /\bwho\s+is\s+(the\s+)?(current\s+|new\s+)?(president|prime\s+minister|pm|ceo|chairman|captain|chief\s+minister|governor|mayor|minister|king|queen)\b|\b(kaun|kon)\s+(hai|he)\b.*\b(president|prime\s+minister|ceo|captain)\b/i;

const WEAK_TIME_RE =
  /\b(today|tonight|yesterday|tomorrow|now|right\s+now|currently|current|recent(ly)?|upcoming|this\s+(week|month|year|season)|aaj|abhi|kal|taaza|taza|mojooda)\b/gi;

const CHIT_CHAT_RE =
  /\b(haal|kaise|kaisa|kaisi|how\s+are\s+you|feeling|mood|busy|free)\b/i;

const QUESTION_WORD_RE =
  /\b(what|who|when|where|which|how|is|are|does|do|kya|kab|kaun|kon|kahan|kaha|kitna|kitni|kitne)\b/i;

/** Returns true when input looks like source code so words like "price" don't trigger search. */
export function looksLikeCode(text: string): boolean {
  if (/```/.test(text)) return true;
  const codeLines = text
    .split("\n")
    .filter((line) =>
      /[{};]\s*$|=>|^\s*(const|let|var|function|import|export|class|def|return|if|for|while)\b|<\/?[a-z][^>]*>/i.test(
        line
      )
    ).length;
  return codeLines >= 2;
}

/** Returns true if the text mentions a year near the current year (last year through +2 years). */
export function mentionsFreshYear(text: string, now = new Date()): boolean {
  const currentYear = now.getFullYear();
  for (const match of text.matchAll(/\b(20\d{2})\b/g)) {
    const year = Number(match[1]);
    if (year >= currentYear - 1 && year <= currentYear + 2) return true;
  }
  return false;
}

export interface LiveInfoResult {
  search: boolean;
  reason: "explicit" | "strong" | "role" | "year" | "weak" | "none";
}

/** Detects whether a user query likely requires live web search results. */
export function detectLiveInfoNeed(question: string): LiveInfoResult {
  const q = question.trim();
  if (!q) return { search: false, reason: "none" };

  if (EXPLICIT_SEARCH_RE.test(q)) return { search: true, reason: "explicit" };
  if (looksLikeCode(q)) return { search: false, reason: "none" };

  if (ROLE_HOLDER_RE.test(q)) return { search: true, reason: "role" };
  if (STRONG_LIVE_INFO_RE.test(q)) return { search: true, reason: "strong" };
  if (mentionsFreshYear(q)) return { search: true, reason: "year" };

  const weakMatches = new Set(
    (q.match(WEAK_TIME_RE) ?? []).map((w) =>
      w.toLowerCase().replace(/\s+/g, " ")
    )
  );
  if (weakMatches.size > 0 && !CHIT_CHAT_RE.test(q)) {
    const isShort = q.split(/\s+/).length <= 16;
    if (
      weakMatches.size >= 2 ||
      (isShort && QUESTION_WORD_RE.test(q) && /\?\s*$/.test(q))
    ) {
      return { search: true, reason: "weak" };
    }
  }

  return { search: false, reason: "none" };
}