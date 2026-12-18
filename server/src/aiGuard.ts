export type AILimiterBucket = "ai_general" | "media_link_sync";

export type ConcurrencyAcquireResult =
  | { allowed: true; release: () => void }
  | { allowed: false; active: number; limit: number };

export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

export function createUserAIConcurrencyLimiter() {
  const activeCounts = new Map<string, number>();

  return {
    tryAcquire(userId: string, bucket: AILimiterBucket, maxConcurrent: number): ConcurrencyAcquireResult {
      const limit = Math.max(1, Math.floor(maxConcurrent));
      const key = `${bucket}:${userId}`;
      const current = activeCounts.get(key) ?? 0;
      if (current >= limit) {
        return { allowed: false, active: current, limit };
      }
      activeCounts.set(key, current + 1);
      let released = false;
      return {
        allowed: true,
        release: () => {
          if (released) return;
          released = true;
          const next = (activeCounts.get(key) ?? 1) - 1;
          if (next <= 0) activeCounts.delete(key);
          else activeCounts.set(key, next);
        }
      };
    },
    activeCount(userId: string, bucket: AILimiterBucket): number {
      return activeCounts.get(`${bucket}:${userId}`) ?? 0;
    }
  };
}

export function createUserSlidingWindowLimiter(maxTrackedKeys = 20_000) {
  const windows = new Map<string, number[]>();

  function pruneOldestIfOversized() {
    if (windows.size <= maxTrackedKeys) return;
    const excess = windows.size - maxTrackedKeys;
    let removed = 0;
    for (const key of windows.keys()) {
      windows.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }

  function liveTimestamps(key: string, windowMs: number, now: number): number[] {
    const existing = windows.get(key);
    if (!existing || existing.length === 0) return [];
    const cutoff = now - windowMs;
    const filtered = existing.filter((ts) => ts > cutoff);
    if (filtered.length === 0) windows.delete(key);
    else windows.set(key, filtered);
    return filtered;
  }

  return {
    check(userId: string, bucket: string, maxRequests: number, windowMs: number, now = Date.now()): RateLimitResult {
      const limit = Math.max(1, Math.floor(maxRequests));
      const key = `${bucket}:${userId}`;
      const timestamps = liveTimestamps(key, windowMs, now);
      if (timestamps.length >= limit) {
        const oldest = timestamps[0];
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        return { allowed: false, retryAfterSeconds };
      }
      timestamps.push(now);
      windows.set(key, timestamps);
      pruneOldestIfOversized();
      return { allowed: true, remaining: Math.max(0, limit - timestamps.length) };
    },

    isExceeded(userId: string, bucket: string, maxRequests: number, windowMs: number, now = Date.now()): RateLimitResult {
      const limit = Math.max(1, Math.floor(maxRequests));
      const key = `${bucket}:${userId}`;
      const timestamps = liveTimestamps(key, windowMs, now);
      if (timestamps.length >= limit) {
        const oldest = timestamps[0];
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        return { allowed: false, retryAfterSeconds };
      }
      return { allowed: true, remaining: Math.max(0, limit - timestamps.length) };
    },

    record(userId: string, bucket: string, windowMs: number, now = Date.now()): void {
      const key = `${bucket}:${userId}`;
      const timestamps = liveTimestamps(key, windowMs, now);
      timestamps.push(now);
      windows.set(key, timestamps);
      pruneOldestIfOversized();
    }
  };
}
