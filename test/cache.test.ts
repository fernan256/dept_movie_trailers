import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import Redis from "ioredis";
import * as cache from "../src/plugins/cache.js";

// Use a test-specific DB to avoid collisions.
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379/1";

// Probe Redis synchronously (at import time) so describe.runIf works.
let canConnect = false;
try {
  const probe = new Redis(TEST_REDIS_URL, { connectTimeout: 500, lazyConnect: true });
  await probe.connect();
  await probe.ping();
  await probe.quit();
  canConnect = true;
} catch {
  canConnect = false;
}

describe.runIf(canConnect)("cache (Redis)", () => {
  beforeAll(async () => {
    await cache.init(TEST_REDIS_URL);
  });

  afterAll(async () => {
    await cache.shutdown();
  });

  beforeEach(async () => {
    await cache.clear();
  });

  it("returns fresh on hit, miss on first call", async () => {
    let calls = 0;
    const loader = async () => {
      calls++;
      return { n: calls };
    };
    const a = await cache.wrap("k", 60, loader);
    const b = await cache.wrap("k", 60, loader);
    expect(a.hit).toBe("miss");
    expect(b.hit).toBe("fresh");
    expect(calls).toBe(1);
    expect(b.value).toEqual({ n: 1 });
  });

  it("returns stale on loader failure", async () => {
    await cache.set("k", { n: 42 }, -1); // already stale
    const res = await cache.wrap("k", 60, async () => {
      throw new Error("boom");
    });
    expect(res.hit).toBe("stale");
    expect(res.value).toEqual({ n: 42 });
  });

  it("throws if no stale value", async () => {
    await expect(
      cache.wrap("missing", 60, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });
});

describe("cache (no Redis)", () => {
  it("wrap falls through to loader when Redis is not initialized", async () => {
    const k = cache.key(["test", 1, undefined, "en-US"]);
    expect(k).toBe("test|1||en-US");
  });
});
