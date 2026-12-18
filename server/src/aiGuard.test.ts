import test from "node:test";
import assert from "node:assert/strict";
import {
  createUserAIConcurrencyLimiter,
  createUserSlidingWindowLimiter
} from "./aiGuard.js";

test("concurrency limiter caps in-flight requests per user and releases idempotently", () => {
  const limiter = createUserAIConcurrencyLimiter();
  const s1 = limiter.tryAcquire("user-a", "ai_general", 2);
  const s2 = limiter.tryAcquire("user-a", "ai_general", 2);
  const s3 = limiter.tryAcquire("user-a", "ai_general", 2);
  const otherUser = limiter.tryAcquire("user-b", "ai_general", 2);

  assert.equal(s1.allowed, true);
  assert.equal(s2.allowed, true);
  assert.equal(s3.allowed, false);
  assert.equal(otherUser.allowed, true);
  assert.equal(limiter.activeCount("user-a", "ai_general"), 2);

  if (s1.allowed) {
    s1.release();
    s1.release(); // idempotent
  }
  assert.equal(limiter.activeCount("user-a", "ai_general"), 1);

  const s4 = limiter.tryAcquire("user-a", "ai_general", 2);
  assert.equal(s4.allowed, true);

  if (s2.allowed) s2.release();
  if (s4.allowed) s4.release();
  if (otherUser.allowed) otherUser.release();
  assert.equal(limiter.activeCount("user-a", "ai_general"), 0);
});

test("sliding window limiter blocks bursts and recovers after window elapses", () => {
  const limiter = createUserSlidingWindowLimiter();
  const t0 = 1_000_000;

  assert.equal(limiter.check("user-a", "ai_general", 2, 60_000, t0).allowed, true);
  assert.equal(limiter.check("user-a", "ai_general", 2, 60_000, t0 + 1_000).allowed, true);
  const denied = limiter.check("user-a", "ai_general", 2, 60_000, t0 + 2_000);
  assert.equal(denied.allowed, false);
  if (!denied.allowed) {
    assert.ok(denied.retryAfterSeconds >= 58);
  }

  // Different user is unaffected
  assert.equal(limiter.check("user-b", "ai_general", 2, 60_000, t0 + 2_000).allowed, true);

  // Recovers once oldest timestamp falls outside window
  assert.equal(limiter.check("user-a", "ai_general", 2, 60_000, t0 + 60_001).allowed, true);
});

test("sliding window failure tracker enforces free uncharged attempt cap", () => {
  const limiter = createUserSlidingWindowLimiter();
  const t0 = 2_000_000;

  assert.equal(limiter.isExceeded("user-a", "media_link_free_failures", 2, 600_000, t0).allowed, true);
  limiter.record("user-a", "media_link_free_failures", 600_000, t0);
  limiter.record("user-a", "media_link_free_failures", 600_000, t0 + 100);
  assert.equal(limiter.isExceeded("user-a", "media_link_free_failures", 2, 600_000, t0 + 200).allowed, false);
  assert.equal(limiter.isExceeded("user-a", "media_link_free_failures", 2, 600_000, t0 + 600_001).allowed, true);
});
