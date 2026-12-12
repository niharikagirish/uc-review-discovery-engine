/**
 * In-memory sliding-window rate limiter for the analysis server function.
 *
 * State lives in the server instance's memory, so on platforms that run several
 * instances each one keeps its own counts. It stops casual abuse and scripted
 * loops from one client; it is not a substitute for a shared store or sign-in.
 */
export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const PER_CLIENT_RULE: RateLimitRule = { limit: 6, windowMs: 60_000 };
export const GLOBAL_RULE: RateLimitRule = { limit: 60, windowMs: 60_000 };
const MAX_TRACKED_CLIENTS = 5_000;

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly rule: RateLimitRule) {}

  /** Records a hit and returns 0 if allowed, otherwise the milliseconds until the next slot. */
  take(key: string, now: number): number {
    const windowStart = now - this.rule.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > windowStart);

    if (recent.length >= this.rule.limit) {
      this.hits.set(key, recent);
      return Math.max(1, (recent[0] ?? now) + this.rule.windowMs - now);
    }

    recent.push(now);
    this.hits.delete(key);
    this.hits.set(key, recent);
    this.evictOldest();
    return 0;
  }

  private evictOldest(): void {
    while (this.hits.size > MAX_TRACKED_CLIENTS) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey === undefined) return;
      this.hits.delete(oldestKey);
    }
  }
}

const MAX_CLIENT_KEY_LENGTH = 64;

/**
 * Picks the most trustworthy client address header available.
 *
 * cf-connecting-ip is set by Cloudflare and cannot be forged by the client. Elsewhere the
 * rightmost x-forwarded-for entry is the one added by the nearest proxy; the leftmost entries
 * and x-real-ip may come straight from the client, so they are used only as a last resort.
 */
export function clientKeyFromHeaders(getHeader: (name: string) => string | undefined): string {
  const forwardedFor = getHeader("x-forwarded-for")
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .at(-1);
  const key =
    getHeader("cf-connecting-ip")?.trim() ||
    forwardedFor ||
    getHeader("x-real-ip")?.trim() ||
    "unknown-client";
  return key.slice(0, MAX_CLIENT_KEY_LENGTH);
}
