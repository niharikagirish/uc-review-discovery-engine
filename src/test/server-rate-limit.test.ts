import { describe, expect, it } from "vitest";

import { clientKeyFromHeaders, SlidingWindowLimiter } from "@/lib/server-rate-limit";

describe("server rate limit", () => {
  it("allows requests up to the limit and then blocks until the window passes", () => {
    const limiter = new SlidingWindowLimiter({ limit: 2, windowMs: 1_000 });
    expect(limiter.take("a", 0)).toBe(0);
    expect(limiter.take("a", 100)).toBe(0);
    expect(limiter.take("a", 200)).toBe(800);
    expect(limiter.take("a", 1_001)).toBe(0);
  });

  it("tracks clients separately", () => {
    const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 1_000 });
    expect(limiter.take("a", 0)).toBe(0);
    expect(limiter.take("b", 0)).toBe(0);
    expect(limiter.take("a", 10)).toBeGreaterThan(0);
  });

  it("prefers the Cloudflare client address header", () => {
    const headers: Record<string, string> = {
      "cf-connecting-ip": "1.1.1.1",
      "x-forwarded-for": "2.2.2.2, 3.3.3.3",
    };
    expect(clientKeyFromHeaders((name) => headers[name])).toBe("1.1.1.1");
    expect(
      clientKeyFromHeaders((name) => (name === "x-forwarded-for" ? "2.2.2.2, 3.3.3.3" : undefined)),
    ).toBe("2.2.2.2");
    expect(clientKeyFromHeaders(() => undefined)).toBe("unknown-client");
  });
});
