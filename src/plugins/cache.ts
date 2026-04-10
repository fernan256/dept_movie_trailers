import Redis from "ioredis";

// Redis-backed cache with stale-on-error semantics.
//
// Each entry is stored as JSON: { value, staleAt }.
// The Redis TTL (EX) is set to 3× the stale TTL so entries linger long enough
// to be served as fallback when the upstream fails.
//
// If REDIS_URL is not provided the module still works — all operations resolve
// to cache misses, so the app degrades gracefully to hitting TMDB directly.

let redis: Redis | null = null;

export async function init(url: string): Promise<void> {
  redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 1000,
    lazyConnect: true,
    enableOfflineQueue: false,
  });
  redis.on("error", () => {
    // Swallow connection errors — the app falls back to TMDB on cache miss.
  });
  await redis.connect();
}

export async function shutdown(): Promise<void> {
  if (redis) {
    await redis.quit().catch(() => {});
    redis = null;
  }
}

export function key(parts: Array<string | number | undefined>): string {
  return parts.map((p) => (p == null ? "" : String(p))).join("|");
}

interface CacheEntry<T> {
  value: T;
  staleAt: number;
}

async function getEntry<T>(k: string): Promise<CacheEntry<T> | undefined> {
  if (!redis) return undefined;
  try {
    const raw = await redis.get(k);
    if (!raw) return undefined;
    return JSON.parse(raw) as CacheEntry<T>;
  } catch {
    return undefined;
  }
}

export async function getFresh<T>(k: string): Promise<T | undefined> {
  const entry = await getEntry<T>(k);
  if (!entry) return undefined;
  if (Date.now() > entry.staleAt) return undefined;
  return entry.value;
}

export async function getStale<T>(k: string): Promise<T | undefined> {
  const entry = await getEntry<T>(k);
  return entry?.value;
}

export async function set<T>(k: string, value: T, ttlSeconds: number): Promise<void> {
  if (!redis) return;
  const entry: CacheEntry<T> = { value, staleAt: Date.now() + ttlSeconds * 1000 };
  try {
    // Hard Redis TTL is 3× the stale window so entries survive long enough for
    // stale-on-error fallback.
    const redisTtl = Math.max(ttlSeconds * 3, 60);
    await redis.set(k, JSON.stringify(entry), "EX", redisTtl);
  } catch {
    // Non-fatal — next request will just miss the cache.
  }
}

/**
 * Cache-aside with stale-on-error: on upstream failure, if a stale value is
 * present in Redis it is returned instead of throwing.
 */
export async function wrap<T>(
  k: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<{ value: T; hit: "fresh" | "miss" | "stale" }> {
  const fresh = await getFresh<T>(k);
  if (fresh !== undefined) return { value: fresh, hit: "fresh" };
  try {
    const value = await loader();
    await set(k, value, ttlSeconds);
    return { value, hit: "miss" };
  } catch (err) {
    const stale = await getStale<T>(k);
    if (stale !== undefined) return { value: stale, hit: "stale" };
    throw err;
  }
}

export async function clear(): Promise<void> {
  if (!redis) return;
  try {
    await redis.flushdb();
  } catch {
    // Best-effort.
  }
}
