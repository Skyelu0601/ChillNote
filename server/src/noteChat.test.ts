import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import type { prisma } from "./db.js";
import { registerNoteChat } from "./noteChat.js";

function fixture() {
  let handler: RequestHandler;
  const receipts = new Map<string, any>();
  const balances: Record<string, number> = { a: 50, b: 50 };
  let calls = 0, shouldFail = false, gate: Promise<void> | undefined;
  const key = (where: any) => { const w = where.userId_requestId ?? where; return `${w.userId}:${w.requestId}`; };
  const database: any = {
    note: { findUnique: async () => null },
    hardDeleteTombstone: { findFirst: async () => null },
    noteChatRequest: {
      findUnique: async ({ where }: any) => receipts.get(key(where)),
      findUniqueOrThrow: async ({ where }: any) => { const r = receipts.get(key(where)); if (!r) throw new Error(); return r; },
      create: async ({ data }: any) => { if (receipts.has(key(data))) throw new Error("unique"); receipts.set(key(data), { ...data, attempts: 1, creditCost: 0, updatedAt: new Date() }); },
      updateMany: async ({ where, data }: any) => {
        const row = receipts.get(key(where));
        if (!row || (where.status && row.status !== where.status) || (where.attempts && row.attempts !== where.attempts)) return { count: 0 };
        Object.assign(row, { ...data, attempts: data.attempts ? row.attempts + data.attempts.increment : row.attempts }); return { count: 1 };
      },
      update: async ({ where, data }: any) => { Object.assign(receipts.get(key(where)), data); },
      delete: async ({ where }: any) => receipts.delete(key(where))
    },
    userCredits: { updateMany: async ({ where, data }: any) => {
      if (balances[where.userId] < where.balance.gte) return { count: 0 };
      balances[where.userId] -= data.balance.decrement; return { count: 1 };
    } },
    $transaction: async (run: any) => run(database)
  };
  registerNoteChat({ post(path: string, _json: RequestHandler, _auth: RequestHandler, action: RequestHandler) {
    assert.equal(path, "/ai/note-chat"); handler = action;
  } } as unknown as Express, (_req, _res, next) => next(), {
    database: database as typeof prisma, upsertUser: async () => {},
    credits: async userId => ({ allowed: balances[userId] >= 2, balance: balances[userId], cost: 2, tier: "free" }),
    count: async () => 100,
    generate: async () => { calls++; await gate; if (shouldFail) throw new Error("provider timeout"); return "private answer"; }
  });
  const body = { protocolVersion: 1, noteID: randomUUID(), conversationID: randomUUID(), requestID: randomUUID(),
    currentNote: "private source", currentNoteChanged: false, noteFingerprint: "hash", recentConversation: [],
    requestKind: "message", request: "rewrite", savedDefaults: "", systemPrompt: "system" };
  return { body, receipts, balances, database, get calls() { return calls; }, fail(value: boolean) { shouldFail = value; }, gate(value?: Promise<void>) { gate = value; },
    async call(userId = "a", payload: any = body) {
      let status = 200, response: any;
      const res = { status(code: number) { status = code; return res; }, json(value: any) { response = value; return res; } };
      await handler!({ userId, body: payload } as Request, res as Response, () => {});
      return { status, response };
    }
  };
}
test("success and lost-response replay charge once; cache and receipts are account scoped", async () => {
  const f = fixture();
  assert.equal((await f.call()).status, 200);
  assert.equal((await f.call()).response.content, "private answer");
  assert.equal(f.calls, 1); assert.equal(f.balances.a, 48);
  assert.equal((await f.call("b")).status, 200);
  assert.equal(f.calls, 2); assert.equal(f.balances.b, 48);
  assert.doesNotMatch(JSON.stringify([...f.receipts.values()]), /private source|private answer|rewrite|systemPrompt/);
});
test("provider failure can retry without another app credit debit", async () => {
  const f = fixture(); f.fail(true);
  assert.equal((await f.call()).status, 503); assert.equal(f.balances.a, 48);
  f.fail(false);
  assert.equal((await f.call()).status, 200); assert.equal(f.balances.a, 48);
  assert.equal(f.calls, 2);
});
test("same request cannot dispatch concurrently or be reused for different content", async () => {
  const f = fixture(); let release!: () => void;
  f.gate(new Promise<void>(resolve => { release = resolve; }));
  const first = f.call();
  while (f.calls === 0) await new Promise(resolve => setImmediate(resolve));
  assert.equal((await f.call()).status, 409);
  release(); assert.equal((await first).status, 200);
  assert.equal((await f.call("a", { ...f.body, request: "different" })).status, 409);
  assert.equal(f.calls, 1); assert.equal(f.balances.a, 48);
});
test("invalid protocol, foreign note and insufficient credits do not dispatch", async () => {
  const f = fixture();
  assert.equal((await f.call("a", { prompt: "legacy" })).status, 400);
  assert.equal((await f.call("a", { ...f.body, currentNote: "x".repeat(600001) })).status, 413);
  f.database.note.findUnique = async () => ({ userId: "b", deletedAt: null });
  assert.equal((await f.call()).status, 404);
  f.database.note.findUnique = async () => null;
  f.balances.a = 0;
  assert.equal((await f.call()).status, 402);
  assert.equal(f.calls, 0); assert.equal(f.receipts.size, 0);
});

test("interrupted worker can be retried after its deadline without charging again", async () => {
  const f = fixture(); f.fail(true); await f.call();
  const receipt = [...f.receipts.values()][0];
  receipt.status = "running"; receipt.updatedAt = new Date(Date.now() - 301000);
  f.fail(false);
  assert.equal((await f.call()).status, 200);
  assert.equal(f.calls, 2); assert.equal(f.balances.a, 48);
});
test("permanently deleted notes cannot receive a cached answer", async () => {
  const f = fixture(); await f.call();
  f.database.hardDeleteTombstone.findFirst = async () => ({ id: 1 });
  assert.equal((await f.call()).status, 404); assert.equal(f.calls, 1);
});
test("evicted successful response can regenerate with no second app charge", async () => {
  const f = fixture(); f.balances.a = 1000;
  await f.call();
  for (let i = 0; i < 50; i++) await f.call("a", { ...f.body, requestID: randomUUID() });
  const balance = f.balances.a;
  assert.equal((await f.call()).status, 200);
  assert.equal(f.calls, 52); assert.equal(f.balances.a, balance);
});
