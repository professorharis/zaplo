// lib/webSearch.ts  
// Google results via Serper
export interface WebHit {
  title: string;
  url: string;
  host: string;
  snippet: string;
  official: boolean;
  excerpt?: string;
  date?: string;
}

const OFFICIAL_RE = /(^|\.)(gov|edu|mil|int)(\.[a-z]{2})?$|(^|\.)(ac|edu|gov|gob|go)\.[a-z]{2,3}$|\.gov\.[a-z]{2}$/i;

// Video / social pages have no readable text for us, so we never fetch them (saves time on every search).
const NO_EXCERPT_RE = /(^|\.)(youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com|pinterest\.com|reddit\.com)$/i;

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function looksOfficial(host: string): boolean {
  return OFFICIAL_RE.test(host);
}

export function searchConfigured(): boolean {
  return !!process.env.SERPER_API_KEY;
}

// same page with/without trailing slash, #hash or tracking params counts as one result
function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"].forEach((p) => u.searchParams.delete(p));
    return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search).toLowerCase();
  } catch {
    return url;
  }
}

export async function googleSearch(query: string, max = 8, gl?: string): Promise<{ hits: WebHit[]; answer?: string }> {
  const key = process.env.SERPER_API_KEY;
  if (!key) return { hits: [] };
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": key, "Content-Type": "application/json" },
    body: JSON.stringify({ q: query, num: max, ...(gl ? { gl } : {}) }),
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`serper ${res.status}`);
  const data: any = await res.json();
  const seen = new Set<string>();
  const hits: WebHit[] = (Array.isArray(data?.organic) ? data.organic : [])
    .filter((r: any) => r?.link && r?.title)
    .filter((r: any) => {
      const k = normalizeUrl(String(r.link));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, max)
    .map((r: any) => {
      const host = hostOf(r.link);
      return {
        title: String(r.title).slice(0, 140),
        url: String(r.link),
        host,
        snippet: String(r.snippet ?? "").slice(0, 400),
        official: looksOfficial(host),
        date: r.date ? String(r.date) : undefined,
      };
    })
    .filter((h: WebHit) => h.host);
  const ab = data?.answerBox;
  const answer = ab ? String(ab.answer ?? ab.snippet ?? "").slice(0, 400) || undefined : undefined;
  return { hits, answer };
}

function safeHost(host: string): boolean {
  if (!host || host === "localhost") return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false; // IP literals
  if (/\.(local|internal|localhost|lan|home)$/.test(host)) return false;
  return true;
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export async function pageExcerpt(url: string, maxChars = 3200): Promise<string> {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || !safeHost(u.hostname)) return "";
    if (NO_EXCERPT_RE.test(u.hostname.replace(/^www\./, ""))) return "";
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ZaploAI/1.0)", Accept: "text/html,text/plain" },
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return "";
    const type = res.headers.get("content-type") || "";
    if (!/text\/html|text\/plain|application\/xhtml/.test(type)) return "";
    const buf = await res.arrayBuffer();
    const html = new TextDecoder("utf-8", { fatal: false }).decode(buf.slice(0, 700_000));
    return htmlToText(html).slice(0, maxChars);
  } catch {
    return "";
  }
}