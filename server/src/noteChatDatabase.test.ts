import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { Express, Request, RequestHandler, Response } from "express";
import { Response as FetchResponse } from "node-fetch";
import { registerNoteChat } from "./noteChat.js";
import { makeMeteredFetch, withAIUsage } from "./aiUsage.js";

// Opt in only on a disposable local database with the new migration applied.
test("PostgreSQL: note chat debit, deduplication, usage privacy and cascade", {
  skip: process.env.CONTEXT_DATABASE_TEST !== "1"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.equal(url.pathname, "/context_release_test");
  const db = new PrismaClient();
  const userId = randomUUID();
  let handler!: RequestHandler, generated = 0;
  try {
    await db.user.create({ data: { id: userId, welcomeNotificationEligible: false, credits: { create: { balance: 2 } } } });
    registerNoteChat({ post(_path: string, _json: RequestHandler, _auth: RequestHandler, action: RequestHandler) { handler = action; } } as unknown as Express,
      (_req, _res, next) => next(), { database: db, upsertUser: async () => {},
        credits: async () => { const balance = (await db.userCredits.findUniqueOrThrow({ where: { userId } })).balance;
          return { allowed: balance >= 2, balance, cost: 2, tier: "free" }; },
        count: async () => 100, generate: async () => { generated++; return "Synthetic answer"; } });
    const body = { protocolVersion: 1, noteID: randomUUID(), conversationID: randomUUID(), requestID: randomUUID(),
      currentNote: "SYNTHETIC_PRIVATE_SOURCE", currentNoteChanged: false, noteFingerprint: "hash", recentConversation: [],
      requestKind: "message", request: "Rewrite", savedDefaults: "", systemPrompt: "Keep English" };
    const call = async (requestID = body.requestID) => {
      let status = 200, result: any;
      const response = { status(code: number) { status = code; return response; }, json(value: any) { result = value; return response; } };
      await handler({ userId, body: { ...body, requestID } } as Request, response as Response, () => {});
      return { status, result };
    };
    const concurrent = await Promise.all(Array.from({ length: 8 }, () => call()));
    assert.ok(concurrent.some(r => r.status === 200));
    assert.equal(generated, 1);
    assert.equal((await db.userCredits.findUniqueOrThrow({ where: { userId } })).balance, 0);
    assert.equal((await call()).status, 200);
    assert.equal((await db.noteChatRequest.findMany({ where: { userId } })).length, 1);

    await db.userCredits.update({ where: { userId }, data: { balance: 2 } });
    const distinct = await Promise.all([call(randomUUID()), call(randomUUID())]);
    assert.deepEqual(distinct.map(r => r.status).sort(), [200, 402]);
    assert.equal(generated, 2);
    assert.equal((await db.userCredits.findUniqueOrThrow({ where: { userId } })).balance, 0);

    const tracked = makeMeteredFetch(async () => new FetchResponse(JSON.stringify({
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 }, candidates: [{ content: { parts: [{ text: "SYNTHETIC_PRIVATE_ANSWER" }] } }]
    })), async ({ id, ...data }) => db.aIUsage.upsert({ where: { id }, create: { id, ...data }, update: data }));
    await withAIUsage({ userId, feature: "note_chat", phase: "answer" }, async () => {
      const response = await tracked("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
        { body: JSON.stringify({ contents: [{ parts: [{ text: body.currentNote }] }] }) });
      await response.json();
    });
    const usage = await db.aIUsage.findMany({ where: { userId } });
    assert.equal(usage.length, 1);
    assert.equal(usage[0].status, "completed"); assert.equal(usage[0].inputTokens, 100);
    assert.ok(usage[0].estimatedCostUSD! > 0);
    assert.doesNotMatch(JSON.stringify(usage), /SYNTHETIC_PRIVATE/);
    const permissions = await db.$queryRaw<Array<{ relname: string; relrowsecurity: boolean; anon_read: boolean; authenticated_read: boolean }>>`
      SELECT relname, relrowsecurity,
        has_table_privilege('anon', oid, 'SELECT') AS anon_read,
        has_table_privilege('authenticated', oid, 'SELECT') AS authenticated_read
      FROM pg_class WHERE oid IN ('"AIUsage"'::regclass, '"NoteChatRequest"'::regclass)`;
    assert.equal(permissions.length, 2);
    for (const row of permissions) { assert.ok(row.relrowsecurity); assert.equal(row.anon_read, false); assert.equal(row.authenticated_read, false); }
    await db.user.delete({ where: { id: userId } });
    assert.equal(await db.aIUsage.count({ where: { userId } }), 0);
    assert.equal(await db.noteChatRequest.count({ where: { userId } }), 0);
  } finally {
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  }
});
