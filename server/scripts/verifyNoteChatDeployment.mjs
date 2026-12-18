// Explicit opt-in: creates two short-lived synthetic accounts, sends no email,
// checks the public API, then deletes only those accounts and their test data.
import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { PrismaClient } from "@prisma/client";
assert.equal(process.env.ALLOW_SYNTHETIC_PRODUCTION_CHECK, "1");
const db = new PrismaClient();
const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const accounts = [], checks = [];
let report;
async function account(pro = false) {
  const email = `context-deployment-${randomUUID()}@example.invalid`, password = randomBytes(32).toString("base64url");
  const result = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (result.error) throw new Error(`Synthetic account creation: ${result.error.code || result.error.status}`);
  const id = result.data.user.id;
  accounts.push({ id });
  await db.user.create({ data: { id, welcomeNotificationEligible: false, subscriptionTier: pro ? "pro" : "free",
    subscriptionExpiresAt: pro ? new Date(Date.now() + 3600000) : null,
    credits: { create: { balance: 50, initialGrantAmount: 50 } },
    emailPreference: { create: { marketingStatus: "unsubscribed", subscriptionBillingEmailsEnabled: false, serviceSuppressedAt: new Date() } } } });
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const login = await client.auth.signInWithPassword({ email, password });
  if (login.error) throw new Error(`Synthetic sign-in: ${login.error.code || login.error.status}`);
  return Object.assign(accounts.at(-1), { client, token: login.data.session.access_token });
}
async function api(owner, path, body) {
  const response = await fetch(`https://api.chillnoteai.com${path}`, { method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(180000) });
  return { status: response.status, body: await response.json() };
}
async function balance(owner) { return (await db.userCredits.findUniqueOrThrow({ where: { userId: owner.id } })).balance; }
try {
  const a = await account(), b = await account(true);
  const source = "Synthetic test: Harbor Lab runs a repair workshop on Saturday at 10:00. It has 12 places and tickets cost $15.";
  const noteID = randomUUID();
  await db.note.create({ data: { id: noteID, userId: a.id, content: source, createdAt: new Date(), updatedAt: new Date() } });
  const systemPrompt = await readFile(new URL("./client-system.txt", import.meta.url), "utf8");
  const legacy = await api(a, "/ai/gemini", { prompt: "This is synthetic deployment test data. Reply exactly: Acceptance passed.", systemPrompt: "Follow the user instruction.", usageType: "chat" });
  assert.equal(legacy.status, 200); assert.match(legacy.body.content, /Acceptance passed/);
  assert.equal(await balance(a), 48); checks.push("legacy-client-compatible");
  const input = { protocolVersion: 1, noteID, conversationID: randomUUID(), requestID: randomUUID(), currentNote: source,
    currentNoteChanged: false, noteFingerprint: "synthetic-v1", recentConversation: [], requestKind: "message",
    request: "Write a short English invitation with the time, places and price.", savedDefaults: "", systemPrompt };
  const short = await api(a, "/ai/note-chat", input);
  assert.equal(short.status, 200); assert.ok(short.body.content); assert.equal(await balance(a), 46);
  const countBeforeReplay = await db.aIUsage.count({ where: { userId: a.id } });
  const replay = await api(a, "/ai/note-chat", input);
  assert.deepEqual(replay, short); assert.equal(await balance(a), 46);
  assert.equal(await db.aIUsage.count({ where: { userId: a.id } }), countBeforeReplay);
  checks.push("new-client-success-and-replay");

  assert.equal((await api(b, "/ai/note-chat", input)).status, 404);
  const pro = await api(b, "/ai/note-chat", { ...input, noteID: randomUUID() });
  assert.equal(pro.status, 200); assert.equal(await balance(b), 50);
  assert.equal(await db.aIUsage.count({ where: { userId: b.id, feature: "note_chat", status: "completed" } }), 1);
  checks.push("cross-account-isolation", "pro-usage-recorded-without-credit-debit");

  const history = Array.from({ length: 20 }, (_, i) => ({ id: randomUUID(), usesCurrentNoteVersion: true,
    user: i === 0 ? "Keep all drafts in English. The selected opening is: Repair one thing. Keep one story." :
      `Previous discussion ${i}. ` + "Archive only: clear signposting helps visitors follow a repair process. This changes no event facts or chosen opening. ".repeat(90),
    assistant: "The English draft language, selected opening, and current-note facts remain unchanged." }));
  const long = { ...input, requestID: randomUUID(), recentConversation: history, requestKind: "skill", skillID: "rewrite",
    request: "用已选择的开头写一段英文邀请，保留时间、名额和票价，70词以内。" };
  const compressed = await api(a, "/ai/note-chat", long);
  assert.equal(compressed.status, 200); assert.ok(compressed.body.checkpoint);
  assert.match(compressed.body.content, /Repair one thing\.\s*Keep one story\./i);
  assert.equal(await balance(a), 41);
  const longUsage = await db.aIUsage.findMany({ where: { userId: a.id, requestId: long.requestID } });
  assert.deepEqual(longUsage.map(r => r.phase).sort(), ["answer", "summary"]);
  const answer = longUsage.find(r => r.phase === "answer");
  assert.ok(answer.inputTokensBefore > answer.inputTokensAfter);
  assert.ok(longUsage.every(r => r.status === "completed" && r.inputTokens > 0 && r.outputTokens > 0 && r.estimatedCostUSD > 0));
  assert.ok(longUsage.every(r => r.skillId === "rewrite")); checks.push("live-summary-and-answer-ledger");

  const edited = { ...input, requestID: randomUUID(), currentNoteChanged: true,
    currentNote: source.replace("10:00", "11:00").replace("12 places", "8 places").replace("$15", "$18"),
    noteFingerprint: "synthetic-v2", checkpoint: compressed.body.checkpoint,
    recentConversation: [...history.slice(-6), { id: randomUUID(), user: long.request, assistant: compressed.body.content, usesCurrentNoteVersion: false }],
    request: "按当前已修改的笔记重写，保留原开头和稿件语言，包括时间、名额和票价，65词以内。" };
  const updated = await api(a, "/ai/note-chat", edited);
  assert.equal(updated.status, 200); assert.match(updated.body.content, /11:00/); assert.match(updated.body.content, /\$18/);
  assert.doesNotMatch(updated.body.content, /10:00|\$15/); assert.equal(await balance(a), 39);
  checks.push("checkpoint-follow-up-and-manual-edit");

  const rowsBeforeInvalid = await db.aIUsage.count({ where: { userId: a.id } });
  assert.equal((await api(a, "/ai/note-chat", { ...input, requestID: randomUUID(), currentNote: "x".repeat(600001) })).status, 413);
  await db.note.update({ where: { id: noteID }, data: { deletedAt: new Date() } });
  assert.equal((await api(a, "/ai/note-chat", input)).status, 404);
  assert.equal(await db.aIUsage.count({ where: { userId: a.id } }), rowsBeforeInvalid);
  checks.push("oversize-and-deleted-note-no-generation");
  const signout = await a.client.auth.signOut(); assert.equal(signout.error, null);
  assert.equal((await api(a, "/credits/balance")).status, 401); checks.push("revoked-session-rejected");
  const rows = await db.aIUsage.findMany({ where: { userId: { in: accounts.map(x => x.id) } },
    select: { feature: true, skillId: true, phase: true, model: true, status: true, inputTokens: true, outputTokens: true,
      cachedTokens: true, thinkingTokens: true, estimatedCostUSD: true, noteChars: true, historyChars: true, inputTokensBefore: true, inputTokensAfter: true } });
  assert.doesNotMatch(JSON.stringify(rows), /Harbor|Repair one thing|Synthetic test/);
  report = { checkedAt: new Date().toISOString(), checks, ledger: rows, freeAccountFinalBalance: await balance(a), proAccountFinalBalance: await balance(b) };
} finally {
  for (const owner of accounts) {
    const removed = await admin.auth.admin.deleteUser(owner.id);
    if (removed.error) throw new Error("Synthetic auth cleanup failed");
    await db.user.deleteMany({ where: { id: owner.id } });
  }
  assert.equal(await db.aIUsage.count({ where: { userId: { in: accounts.map(a => a.id) } } }), 0);
  await db.$disconnect();
}
report.testAccountsRemoved = accounts.length;
await writeFile(process.argv[2], JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: checks, usageRowsVerified: report.ledger.length, testAccountsRemoved: accounts.length }));
