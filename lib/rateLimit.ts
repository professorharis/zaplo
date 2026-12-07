// lib/rateLimit.ts (server-only)
// Distributed rate limiter for AI endpoints.
// Uses Upstash Redis / Vercel KV when configured, and falls back to a
// per-instance in-memory counter when Redis credentials are absent.
//
// Supported environment variables:
//   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
//   KV_REST_API_URL        + KV_REST_API_TOKEN
//   ASK_RATE_LIMIT_PER_MIN (default: 20)
//   ASK_RATE_LIMIT_PER_DAY (default: 500)

export interface RateResult {
  ok: boolean;
  /** Seconds until the caller can retry when rate-limited. */
  retryAfter: number;
}

const PER_MIN = Math.max(1, Number(process.env.ASK_RATE_LIMIT_PER_MIN) || 20);
const PER_DAY = Math.max(1, Number(process.env.ASK_RATE_LIMIT_PER_DAY) || 500);
const REST_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REST_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

/** Extracts the client IP from standard proxy headers. */
export function clientIp(req: Request): string {
  const forwarded = (req.headers.get("x-forwarded-for") || "")
    .split(",")[0]
    .trim();
  return (
    forwarded ||
    req.headers.get("x-real-ip") ||
    req.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

// -------------------------------------------------------------------------
// In-memory fallback (per server instance)
// -------------------------------------------------------------------------

const memStore = new Map<string, { count: number; resetAt: number }>();
let loggedFallbackWarning = false;

function bumpCounter(key: string, windowMs: number, now: number): number {
  const entry = memStore.get(key);
  if (!entry || entry.resetAt < now) {
    memStore.set(key, { count: 1, resetAt: now + windowMs });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

function secondsUntilReset(key: string, now: number): number {
  const resetAt = memStore.get(key)?.resetAt ?? now;
  return Math.max(1, Math.ceil((resetAt - now) / 1000));
}

function memoryLimit(ip: string): RateResult {
  const now = Date.now();

  if (!loggedFallbackWarning && !REST_URL) {
    loggedFallbackWarning = true;
    console.warn(
      "[rateLimit] No Redis configured: using per-instance memory. Set UPSTASH_REDIS_REST_URL / _TOKEN for a global limit."
    );
  }

  // Prune expired entries occasionally to bound memory usage
  if (memStore.size > 5000) {
    for (const [k, entry] of memStore) {
      if (entry.resetAt < now) memStore.delete(k);
    }
  }

  const minKey = `m:${ip}`;
  const dayKey = `d:${ip}`;
  const minCount = bumpCounter(minKey, 60_000, now);
  const dayCount = bumpCounter(dayKey, 86_400_000, now);

  if (minCount > PER_MIN) {
    return { ok: false, retryAfter: secondsUntilReset(minKey, now) };
  }
  if (dayCount > PER_DAY) {
    return { ok: false, retryAfter: secondsUntilReset(dayKey, now) };
  }
  return { ok: true, retryAfter: 0 };
}

// -------------------------------------------------------------------------
// Upstash Redis REST pipeline
// -------------------------------------------------------------------------

async function redisLimit(
  ip: string,
  scope: string
): Promise<RateResult | null> {
  try {
    const now = Date.now();
    const minWindow = Math.floor(now / 60_000);
    const dayWindow = Math.floor(now / 86_400_000);
    const minKey = `rl:${scope}:m:${ip}:${minWindow}`;
    const dayKey = `rl:${scope}:d:${ip}:${dayWindow}`;

    const res = await fetch(`${REST_URL}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REST_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", minKey],
        ["EXPIRE", minKey, 75],
        ["INCR", dayKey],
        ["EXPIRE", dayKey, 90_000],
      ]),
      signal: AbortSignal.timeout(1500),
    });

    if (!res.ok) return null;

    const data: any = await res.json();
    const minCount = Number(data?.[0]?.result);
    const dayCount = Number(data?.[2]?.result);
    if (!Number.isFinite(minCount) || !Number.isFinite(dayCount)) return null;

    if (minCount > PER_MIN) {
      return {
        ok: false,
        retryAfter: Math.max(1, 60 - Math.floor((now / 1000) % 60)),
      };
    }
    if (dayCount > PER_DAY) {
      return {
        ok: false,
        retryAfter: Math.max(1, 86_400 - Math.floor((now / 1000) % 86_400)),
      };
    }
    return { ok: true, retryAfter: 0 };
  } catch {
    // Fail open to memory limiter if Redis is temporarily unreachable
    return null;
  }
}

/** Checks per-minute and per-day rate limits for the incoming request. */
export async function checkRateLimit(
  req: Request,
  scope = "ask"
): Promise<RateResult> {
  const ip = clientIp(req);
  if (REST_URL && REST_TOKEN) {
    const redisResult = await redisLimit(ip, scope);
    if (redisResult) return redisResult;
  }
  return memoryLimit(ip);
}