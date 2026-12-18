import test from "node:test";
import assert from "node:assert/strict";
import { Response } from "node-fetch";
import { classifyMediaInput, mediaImportUsageId, trackMediaImport } from "./mediaImportUsage.js";
import { currentAIUsage, makeMeteredFetch, withAIUsage } from "./aiUsage.js";

function fixture() {
  const rows = new Map<string, any>(), calls: any[] = [];
  const store = { create: async (row: any) => { rows.set(row.id, { ...row }); }, update: async (id: string, row: any) => { Object.assign(rows.get(id), row); } };
  const fetch = makeMeteredFetch(async () => new Response(JSON.stringify({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 } })), async row => { calls.push(row); });
  const generate = async () => { await (await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", { body: "{}" })).json(); };
  return { rows, calls, store, generate };
}
test("actual media type, not the attempted yt-dlp format, determines acquisition method", () => {
  assert.equal(classifyMediaInput("audio/mp4"), "audio_download");
  assert.equal(classifyMediaInput("audio/mp4", true), "video_audio_extracted");
  assert.equal(classifyMediaInput("video/mp4"), "raw_video");
  assert.equal(classifyMediaInput("video/mp4", true), "raw_video");
  assert.equal(classifyMediaInput("VIDEO/MP4; codecs=avc1"), "raw_video");
  assert.equal(classifyMediaInput("application/octet-stream"), "unknown");
});
test("caption-only acquisition records an attempt even with no Gemini calls; API JSON unchanged", async () => {
  const f = fixture(); const response = { text: "private transcript", available: true };
  const result = await withAIUsage({ userId: "a", requestId: "job-a", feature: "link_import" }, () => trackMediaImport(async tracker => {
    await tracker.select({ method: "captions", transport: "yt_dlp", inputMimeType: "text/vtt; private=true" });
    return response;
  }, f.store));
  assert.equal(result, response); assert.equal(f.rows.size, 1); assert.equal(f.calls.length, 0);
  const row = f.rows.get(mediaImportUsageId(result)!);
  assert.equal(row.method, "captions"); assert.equal(row.inputMimeType, "text/vtt");
  assert.equal(row.status, "completed"); assert.equal(row.userId, "a");
  assert.deepEqual(Object.keys(result).sort(), ["available", "text"]);
  assert.doesNotMatch(JSON.stringify([...f.rows.values()]), /private|transcript|https/);
});
test("parallel attempts and later polishing keep independent account, request and acquisition IDs", async () => {
  const f = fixture();
  await Promise.all(["a", "b"].map(userId => withAIUsage({ userId, requestId: `job-${userId}`, feature: "link_import" }, async () => {
    const result = await trackMediaImport(async tracker => {
      await tracker.select({ method: "audio_download", transport: "resolver", inputMimeType: "audio/mp4" });
      await f.generate(); return { text: "private" };
    }, f.store);
    assert.equal(currentAIUsage().mediaImportId, undefined);
    await withAIUsage({ mediaImportId: mediaImportUsageId(result), phase: "media_text_polish" }, f.generate);
  })));
  assert.equal(f.rows.size, 2);
  const calls = f.calls.filter(row => row.status === "completed");
  assert.equal(calls.length, 4);
  for (const row of f.rows.values()) {
    const owned = calls.filter(call => call.mediaImportId === row.id);
    assert.equal(owned.length, 2); assert.ok(owned.every(call => call.userId === row.userId && call.requestId === row.requestId));
    assert.deepEqual(owned.map(call => call.phase).sort(), ["media_text_polish", "media_transcription"]);
  }
});
test("failed transcription preserves method and already incurred model costs, without error body", async () => {
  const f = fixture();
  await assert.rejects(trackMediaImport(async tracker => {
    await tracker.select({ method: "raw_video", transport: "yt_dlp", inputMimeType: "video/mp4" });
    await f.generate(); throw new Error("private provider details");
  }, f.store));
  assert.equal([...f.rows.values()][0].status, "failed");
  assert.equal([...f.rows.values()][0].method, "raw_video");
  assert.ok(f.calls.at(-1).estimatedCostUSD > 0);
  assert.doesNotMatch(JSON.stringify([...f.rows.values()]), /private/);
});
test("telemetry insert failure cannot poison the AIUsage foreign key or fail the import", async t => {
  t.mock.method(console, "error", () => {});
  const result = await trackMediaImport(async tracker => {
    await tracker.select({ method: "captions" });
    assert.equal(currentAIUsage().mediaImportId, undefined); return { text: "ok" };
  }, { create: async () => { throw new Error("offline"); }, update: async () => assert.fail("no row") });
  assert.equal(result.text, "ok"); assert.equal(mediaImportUsageId(result), undefined);
});
test("fine-grained transports record distinct acquisition channels", async () => {
  const f = fixture();
  const transports = ["yt_dlp", "apify", "resolver", "podcast_rss", "cloud_run_asr", "gemini_chunks"] as const;
  for (const transport of transports) {
    await trackMediaImport(async tracker => {
      await tracker.select({ method: "captions", transport, inputMimeType: "text/plain" });
      return { text: "ok" };
    }, f.store);
  }
  assert.deepEqual([...f.rows.values()].map(row => row.transport), [...transports]);
});
