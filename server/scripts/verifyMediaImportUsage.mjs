// Opt-in synthetic DB + metering verification. No media downloads or paid calls.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
const require = createRequire(process.cwd() + "/package.json");
require("dotenv").config({ path: ".env" });
assert.equal(process.env.ALLOW_SYNTHETIC_PRODUCTION_CHECK, "1");
const { PrismaClient } = require("@prisma/client");
const { Response } = require("node-fetch");
const { trackMediaImport, mediaImportUsageId } = await import(pathToFileURL(process.cwd() + "/dist/mediaImportUsage.js"));
const { withAIUsage, makeMeteredFetch } = await import(pathToFileURL(process.cwd() + "/dist/aiUsage.js"));
const { transcribeMediaLinkURL } = await import(pathToFileURL(process.cwd() + "/dist/tiktokTranscript.js"));
const { prisma: appDB } = await import(pathToFileURL(process.cwd() + "/dist/db.js"));
const db = new PrismaClient(), userId = randomUUID(), report = { checks: [] };
const startedAt = new Date().toISOString();
try {
  await db.user.create({ data: { id: userId, welcomeNotificationEligible: false } });
  const metered = makeMeteredFetch(async () => new Response(JSON.stringify({ usageMetadata: {
    promptTokenCount: 100, candidatesTokenCount: 10
  } })), async row => { const { id, ...data } = row; await db.aIUsage.upsert({ where: { id }, create: row, update: data }); });
  const generate = async () => (await metered("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", { body: "{}" })).json();
  await Promise.all(["captions", "audio_download", "video_audio_extracted", "raw_video"].map(method =>
    withAIUsage({ userId, requestId: randomUUID(), feature: "media_probe" }, async () => {
      const result = await trackMediaImport(async tracker => {
        await tracker.select({ method, transport: "yt_dlp", inputMimeType: method === "captions" ? "text/vtt" : method === "raw_video" ? "video/mp4" : "audio/mp4" });
        if (method !== "captions") await generate();
        return { text: "synthetic private transcript" };
      });
      await withAIUsage({ mediaImportId: mediaImportUsageId(result), phase: "media_text_polish" }, generate);
    })));
  await withAIUsage({ userId, feature: "media_probe" }, async () => {
    await assert.rejects(transcribeMediaLinkURL("https://example.invalid/synthetic"));
  });
  const attempts = await db.mediaImportUsage.findMany({ where: { userId }, include: { aiUsage: true } });
  assert.equal(attempts.length, 5);
  for (const row of attempts) {
    if (row.method === "unknown") { assert.equal(row.status, "failed"); assert.equal(row.aiUsage.length, 0); continue; }
    assert.equal(row.status, "completed");
    assert.equal(row.aiUsage.length, row.method === "captions" ? 1 : 2);
    assert.ok(row.aiUsage.every(call => call.userId === userId && call.requestId === row.requestId && call.estimatedCostUSD > 0));
    assert.equal(row.aiUsage.filter(call => call.phase === "media_text_polish").length, 1);
  }
  assert.doesNotMatch(JSON.stringify(attempts), /synthetic private transcript|example.invalid/);
  report.checks.push("all-four-methods-persisted", "caption-transcription-zero-calls", "polish-cost-linked", "parallel-account-and-request-isolation", "actual-transcriber-failure-recorded", "no-content-persisted");
  const security = await db.$queryRaw`SELECT relrowsecurity AS rls,
    has_table_privilege('anon', '"MediaImportUsage"', 'SELECT') AS anon_read,
    has_table_privilege('authenticated', '"MediaImportUsage"', 'SELECT') AS user_read
    FROM pg_class WHERE oid = '"MediaImportUsage"'::regclass`;
  assert.deepEqual(security, [{ rls: true, anon_read: false, user_read: false }]);
  report.checks.push("private-table-rls-and-grants");
  const aggregate = JSON.parse(execFileSync(process.execPath, ["scripts/mediaImportUsageReport.mjs", startedAt], { encoding: "utf8" }));
  const probeGroups = aggregate.groups.filter(group => group.feature === "media_probe");
  assert.equal(probeGroups.reduce((sum, group) => sum + group.attempts, 0), 5);
  assert.equal(probeGroups.reduce((sum, group) => sum + group.model_calls, 0), 7);
  assert.ok(Math.abs(probeGroups.reduce((sum, group) => sum + group.known_cost_usd, 0) - 0.00028) < 1e-10);
  report.checks.push("aggregate-counts-and-costs-without-join-duplication");
  report.attempts = attempts.length; report.syntheticModelCalls = attempts.reduce((sum, row) => sum + row.aiUsage.length, 0);
} catch (error) { report.failure = { name: error.name, code: error.code }; process.exitCode = 1; }
finally {
  try {
    await db.user.deleteMany({ where: { id: userId } });
    assert.equal(await db.mediaImportUsage.count({ where: { userId } }), 0);
    assert.equal(await db.aIUsage.count({ where: { userId } }), 0);
    report.cleanedUp = true;
  } catch { report.cleanedUp = false; process.exitCode = 1; }
  await db.$disconnect(); await appDB.$disconnect(); console.log(JSON.stringify(report, null, 2));
}
