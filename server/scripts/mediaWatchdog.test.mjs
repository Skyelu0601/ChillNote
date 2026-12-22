import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_THRESHOLDS,
  evaluateWatchdogMetrics,
  filterAlertsWithCooldown,
  formatAlertEmail
} from "./mediaWatchdog.mjs";

function healthySnapshot() {
  return {
    health: { ok: true, status: 200 },
    stuckJobs: { count: 0, oldestMinutes: 0 },
    platformFailures6h: [
      { platform: "tiktok", total: 50, failed: 2, failedUsers: 2, topErrors: "media_fetch_login_required×2" },
      { platform: "instagram", total: 10, failed: 0, failedUsers: 0, topErrors: null },
      { platform: "youtube", total: 6, failed: 0, failedUsers: 0, topErrors: null }
    ],
    channelMix24h: [
      { platform: "tiktok", totalCompleted: 120, nonOcrCompleted: 118, ytDlpCompleted: 118, apifyCompleted: 2, apifyNonOcrCompleted: 0, podcastRssCompleted: 0, cloudRunCompleted: 0, podcastGeminiCompleted: 0 },
      { platform: "instagram", totalCompleted: 20, nonOcrCompleted: 20, ytDlpCompleted: 17, apifyCompleted: 3, apifyNonOcrCompleted: 3, podcastRssCompleted: 0, cloudRunCompleted: 0, podcastGeminiCompleted: 0 },
      { platform: "youtube", totalCompleted: 8, nonOcrCompleted: 8, ytDlpCompleted: 3, apifyCompleted: 5, apifyNonOcrCompleted: 5, podcastRssCompleted: 0, cloudRunCompleted: 0, podcastGeminiCompleted: 0 },
      { platform: "podcast", totalCompleted: 2, nonOcrCompleted: 2, ytDlpCompleted: 0, apifyCompleted: 0, apifyNonOcrCompleted: 0, podcastRssCompleted: 0, cloudRunCompleted: 2, podcastGeminiCompleted: 0 }
    ],
    aiCost24h: {
      totalUsd: 1.25,
      byFeature: [{ feature: "link_import", calls: 300, usd: 0.95 }]
    },
    expensiveImports6h: []
  };
}

test("healthy metrics produce zero alerts (completely silent)", () => {
  const alerts = evaluateWatchdogMetrics(healthySnapshot());
  assert.equal(alerts.length, 0);
});

test("detects unhealthy API, stuck queue, failure spikes, fallback spikes, and cost spikes", () => {
  const snap = healthySnapshot();
  snap.health = { ok: false, error: "ECONNREFUSED" };
  snap.stuckJobs = { count: 2, oldestMinutes: 25 };
  snap.platformFailures6h = [
    { platform: "tiktok", total: 20, failed: 6, failedUsers: 4, topErrors: "media_fetch_forbidden×6" },
    { platform: "podcast", total: 2, failed: 2, failedUsers: 1, topErrors: "transcription_failed×2" }
  ];
  snap.channelMix24h = [
    { platform: "tiktok", totalCompleted: 20, nonOcrCompleted: 20, ytDlpCompleted: 14, apifyCompleted: 6, apifyNonOcrCompleted: 6, podcastRssCompleted: 0, cloudRunCompleted: 0, podcastGeminiCompleted: 0 },
    { platform: "podcast", totalCompleted: 2, nonOcrCompleted: 2, ytDlpCompleted: 0, apifyCompleted: 0, apifyNonOcrCompleted: 0, podcastRssCompleted: 0, cloudRunCompleted: 0, podcastGeminiCompleted: 2 }
  ];
  snap.aiCost24h = { totalUsd: 6.4, byFeature: [{ feature: "link_import", calls: 500, usd: 4.5 }] };
  snap.expensiveImports6h = [{ platform: "podcast", transport: "gemini_chunks", method: "video_audio_extracted", calls: 4, outputTokens: 130000, costUsd: 0.34 }];

  const alerts = evaluateWatchdogMetrics(snap);
  const keys = alerts.map((a) => a.key);
  assert.ok(keys.includes("service_unhealthy"));
  assert.ok(keys.includes("queue_stuck"));
  assert.ok(keys.includes("platform_fail_tiktok"));
  assert.ok(keys.includes("platform_fail_podcast"));
  assert.ok(keys.includes("fallback_spike_tiktok"));
  assert.ok(keys.includes("podcast_gemini_fallback"));
  assert.ok(keys.includes("ai_cost_24h_high"));
  assert.ok(keys.includes("single_import_cost_spike"));
  assert.equal(alerts[0].severity, "critical");
});

test("suppresses platform failure alerts when failures come from too few distinct users", () => {
  const snap = healthySnapshot();
  snap.platformFailures6h = [
    // 4/20 = 20% on TikTok, but only 2 distinct users (< 3) -> should NOT alert
    { platform: "tiktok", total: 20, failed: 4, failedUsers: 2, topErrors: "media_fetch_failed×3, media_fetch_login_required×1" },
    // 2/6 = 33% on Instagram, but only 1 user (< 2) -> should NOT alert
    { platform: "instagram", total: 6, failed: 2, failedUsers: 1, topErrors: "media_fetch_failed×2" },
    // 2/5 = 40% on YouTube, but only 1 user (< 2) -> should NOT alert
    { platform: "youtube", total: 5, failed: 2, failedUsers: 1, topErrors: "media_fetch_failed×2" }
  ];
  assert.equal(evaluateWatchdogMetrics(snap).length, 0);

  // Once 3 distinct users fail on TikTok and 2 on Instagram -> both alert
  snap.platformFailures6h[0].failedUsers = 3;
  snap.platformFailures6h[1].failedUsers = 2;
  const alerts = evaluateWatchdogMetrics(snap);
  assert.deepEqual(alerts.map((a) => a.key).sort(), ["platform_fail_instagram", "platform_fail_tiktok"]);
  assert.match(alerts.find((a) => a.key === "platform_fail_tiktok").detail, /涉及 3 位用户/);
});

test("cooldown suppresses duplicate notifications within 6 hours and resets after recovery", () => {
  const alert = { key: "ai_cost_24h_high", severity: "high", title: "费用偏高", detail: "d", advice: "a" };
  const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);

  // First occurrence notifies
  const r1 = filterAlertsWithCooldown([alert], { activeAlerts: {} }, t0, DEFAULT_THRESHOLDS.cooldownMs);
  assert.equal(r1.toNotify.length, 1);

  // 2 hours later: suppressed
  const r2 = filterAlertsWithCooldown([alert], r1.nextState, t0 + 2 * 3600_000, DEFAULT_THRESHOLDS.cooldownMs);
  assert.equal(r2.toNotify.length, 0);

  // Severity escalates to critical: notifies immediately
  const critical = { ...alert, severity: "critical" };
  const r3 = filterAlertsWithCooldown([critical], r2.nextState, t0 + 3 * 3600_000, DEFAULT_THRESHOLDS.cooldownMs);
  assert.equal(r3.toNotify.length, 1);

  // Recovers (0 alerts): clears active state
  const r4 = filterAlertsWithCooldown([], r3.nextState, t0 + 4 * 3600_000, DEFAULT_THRESHOLDS.cooldownMs);
  assert.equal(Object.keys(r4.nextState.activeAlerts).length, 0);

  // Recurs 1 hour after recovery: notifies immediately
  const r5 = filterAlertsWithCooldown([alert], r4.nextState, t0 + 5 * 3600_000, DEFAULT_THRESHOLDS.cooldownMs);
  assert.equal(r5.toNotify.length, 1);
});

test("formats clean Chinese alert and test emails without leaking URLs or bodies", () => {
  const testMail = formatAlertEmail({ alerts: [], snapshot: healthySnapshot(), isTest: true });
  assert.match(testMail.subject, /测试/);
  assert.match(testMail.html, /所有核心指标正常/);

  const alertMail = formatAlertEmail({
    alerts: [{ key: "service_unhealthy", severity: "critical", title: "后端 API 健康检查失败", detail: "ECONNREFUSED", advice: "检查 pm2" }],
    snapshot: healthySnapshot(),
    isTest: false
  });
  assert.match(alertMail.subject, /严重告警/);
  assert.match(alertMail.text, /后端 API 健康检查失败/);
});

test("YouTube Apify is primary, but actual import failures still alert", () => {
  const snapshot = healthySnapshot();
  snapshot.channelMix24h = [{ platform: "youtube", totalCompleted: 10, apifyCompleted: 10 }];
  assert.deepEqual(evaluateWatchdogMetrics(snapshot), []);
  snapshot.platformFailures6h = [{ platform: "youtube", total: 5, failed: 2, failedUsers: 2 }];
  assert.deepEqual(evaluateWatchdogMetrics(snapshot).map(a => a.key), ["platform_fail_youtube"]);
});
