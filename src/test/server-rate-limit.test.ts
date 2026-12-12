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
    ).toBe("3.3.3.3");
    expect(clientKeyFromHeaders(() => undefined)).toBe("unknown-client");
  });

  it("does not trust a client-supplied x-real-ip over x-forwarded-for", () => {
    const headers: Record<string, string> = {
      "x-real-ip": "9.9.9.9",
      "x-forwarded-for": "4.4.4.4",
    };
    expect(clientKeyFromHeaders((name) => headers[name])).toBe("4.4.4.4");
  });

  it("caps very long client keys", () => {
    expect(
      clientKeyFromHeaders((name) =>
        name === "cf-connecting-ip" ? "x".repeat(10_000) : undefined,
      ),
    ).toHaveLength(64);
  });
});
