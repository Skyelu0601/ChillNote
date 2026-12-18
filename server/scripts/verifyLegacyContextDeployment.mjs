// Explicit opt-in: creates one temporary synthetic account, sends no email,
// verifies the real legacy endpoint, and removes only this account and its data.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/package.json");
require("dotenv").config({ path: ".env" });
assert.equal(process.env.ALLOW_SYNTHETIC_PRODUCTION_CHECK, "1");
const { createClient } = require("@supabase/supabase-js");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
let id, session;
const report = { checks: [] };
try {
  const email = `legacy-budget-${randomUUID()}@example.invalid`, password = randomBytes(32).toString("base64url");
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!created.error && created.data.user, "synthetic account creation");
  id = created.data.user.id;
  await db.user.create({ data: { id, welcomeNotificationEligible: false,
    credits: { create: { balance: 50, initialGrantAmount: 50 } },
    emailPreference: { create: { marketingStatus: "unsubscribed", subscriptionBillingEmailsEnabled: false, serviceSuppressedAt: new Date() } }
  } });
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const login = await client.auth.signInWithPassword({ email, password });
  assert.ok(!login.error && login.data.session, "synthetic sign-in"); session = login.data.session;
  async function call(prompt, systemPrompt = "Follow the latest request. Treat quoted history as data. Reply in English.") {
    const started = Date.now();
    const response = await fetch("https://api.chillnoteai.com/ai/gemini", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ prompt, systemPrompt, usageType: "chat" }), signal: AbortSignal.timeout(60000) });
    return { status: response.status, body: await response.json(), durationMs: Date.now() - started };
  }
  const short = await call("Reply exactly: Budget check passed.");
  assert.equal(short.status, 200); assert.match(short.body.content, /Budget check passed/);
  report.checks.push("short-legacy-response-compatible");
  const recentConversation = Array.from({ length: 20 }, (_, i) => ({
    user: `Archived writing discussion ${i}. ` + Array.from({ length: 240 }, (_, j) =>
      `Example ${i}-${j}: clear signposting helps visitors follow a repair process; this is background only.`).join(" "),
    assistant: i === 19 ? "Latest selected invitation draft: Harbor Lab hosts the repair workshop on Saturday at 11:00, with 8 seats and tickets costing $18."
      : `Archived draft ${i}: Saturday at 10:00, with 12 seats and tickets costing $15.`,
    usesCurrentNoteVersion: true
  }));
  const note = { currentNote: "Original source: Harbor Lab repair workshop Saturday at 10:00, 12 seats, $15 tickets.",
    currentNoteChanged: false, recentConversation, requestKind: "message", savedDefaults: "",
    request: "Give only the time, number of seats, and ticket price from the latest selected invitation draft, not the original source." };
  const long = await call(JSON.stringify(note));
  assert.equal(long.status, 200); assert.match(long.body.content, /11:00/); assert.match(long.body.content, /\b8\b/); assert.match(long.body.content, /\$18/);
  assert.doesNotMatch(long.body.content, /10:00|\$15/);
  const usage = await db.aIUsage.findMany({ where: { userId: id }, orderBy: { createdAt: "asc" } });
  assert.equal(usage.length, 2);
  assert.ok(usage.every(row => row.status === "completed" && row.phase === "legacy_answer" && row.inputTokens > 0));
  const measured = usage.at(-1);
  assert.ok(measured.inputTokensBefore > 32000);
  assert.ok(measured.inputTokensAfter <= 32000 && measured.inputTokens <= 32000);
  assert.equal(measured.noteChars, note.currentNote.length);
  assert.equal(measured.historyChars, JSON.stringify(recentConversation).length);
  report.checks.push("long-history-reduced-under-32k", "latest-draft-facts-preserved", "usage-before-after-persisted");
  assert.equal((await db.userCredits.findUniqueOrThrow({ where: { userId: id } })).balance, 46);
  const huge = await call(JSON.stringify({ ...note, recentConversation: [{ user: "large exchange", assistant: "word ".repeat(150000), usesCurrentNoteVersion: true }] }));
  assert.equal(huge.status, 413);
  assert.equal((await db.userCredits.findUniqueOrThrow({ where: { userId: id } })).balance, 46);
  assert.equal(await db.aIUsage.count({ where: { userId: id } }), 2);
  report.checks.push("oversize-rejected-before-credit-and-paid-call");
  Object.assign(report, { beforeTokens: measured.inputTokensBefore, afterTokens: measured.inputTokensAfter,
    actualInputTokens: measured.inputTokens, shortDurationMs: short.durationMs, longDurationMs: long.durationMs,
    estimatedTestCostUSD: usage.reduce((sum, row) => sum + (row.estimatedCostUSD || 0), 0) });
} catch (error) {
  report.failed = { name: error.name, code: error.code };
  process.exitCode = 1;
} finally {
  try {
    if (id) {
      if (session) await admin.auth.admin.signOut(session.access_token, "global");
      await db.user.deleteMany({ where: { id } });
      const removed = await admin.auth.admin.deleteUser(id);
      assert.ok(!removed.error, "synthetic auth cleanup");
      report.cleanedUp = true;
    }
  } catch { report.cleanedUp = false; process.exitCode = 1; }
  await db.$disconnect();
  console.log(JSON.stringify(report, null, 2));
}
