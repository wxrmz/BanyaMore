type Bucket = { count: number; resetAt: number };
type WindowOptions = { limit: number; windowMs: number };
const MAX_TRACKED_KEYS = 10_000;

export function createWindowCounter({ limit, windowMs }: WindowOptions) {
  const buckets = new Map<string, Bucket>();

  function blocked(key: string, now = Date.now()) {
    const bucket = buckets.get(key);
    return !!bucket && bucket.resetAt > now && bucket.count >= limit;
  }

  function hit(key: string, now = Date.now()) {
    const bucket = buckets.get(key);
    if (bucket && bucket.resetAt > now) {
      if (bucket.count >= limit) return Math.ceil((bucket.resetAt - now) / 1000);
      bucket.count++;
      return 0;
    }

    if (bucket) buckets.delete(key);
    if (buckets.size >= MAX_TRACKED_KEYS) {
      for (const [oldest, entry] of buckets) {
        if (entry.resetAt > now && buckets.size < MAX_TRACKED_KEYS) break;
        buckets.delete(oldest);
      }
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return 0;
  }

  return { blocked, hit, clear: (key: string) => buckets.delete(key) };
}

export function createRateLimiter(options: WindowOptions) {
  return createWindowCounter(options).hit;
}
