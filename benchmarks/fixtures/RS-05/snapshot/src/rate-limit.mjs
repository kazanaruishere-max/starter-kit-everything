export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  const buckets = new Map();
  return {
    allow(key) {
      const current = now();
      const entry = buckets.get(key) ?? { count: 0, start: current };
      if (entry.count >= limit) return false; // bug: never resets after windowMs
      entry.count += 1;
      buckets.set(key, entry);
      return true;
    },
  };
}
