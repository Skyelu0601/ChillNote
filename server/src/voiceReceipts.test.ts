import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { audioKey, voiceReceipts } from "./voiceReceipts.js";

const prompt = "Process this voice transcript into clean, directly usable text.\n\nVoice transcript:\n";
test("decoded audio identity and released polish templates", () => {
  assert.equal(audioKey("a", "YQ=="), audioKey("a", " YQ\n"));
  assert.notEqual(audioKey("a", "YQ=="), audioKey("b", "YQ=="));
  assert.equal(audioKey("a", "!!!"), null);
  const r = voiceReceipts({} as PrismaClient, 50, 4, "test");
  assert.equal(r.followup("a", "hello"), null);
  assert.equal(r.followup("a", prompt+"[01:23] hello"), r.followup("a", prompt+"hello"));
  assert.notEqual(r.followup("a", prompt+"hello"), r.followup("a", prompt+"changed"));
});

const url = process.env.VOICE_TEST_DATABASE_URL;
test("Postgres: restart, concurrency, lease recovery, replay, refunds and account deletion", { skip: !url }, async () => {
  assert.equal(new URL(url!).hostname, "localhost");
  const db = new PrismaClient({ datasourceUrl: url });
  const other = new PrismaClient({ datasourceUrl: url });
  const userId = randomUUID();
  const make = (client: PrismaClient) => voiceReceipts(client, 8, 4, "test");
  const a = make(db), b = make(other);
  const balance = async () => (await db.userCredits.findUniqueOrThrow({ where: { userId } })).balance;
  const key = audioKey(userId, "YQ==")!;
  const polish = a.followup(userId, prompt+"hello")!;
  try {
    await db.user.create({data:{id:userId}});
    await Promise.all([a.reserve(userId), b.reserve(userId), a.reserve(userId)]);
    assert.equal(await balance(), 4);
    assert.equal((await b.claim(userId, polish, 1)).kind, "missing");
    const batch = await Promise.all([a.claim(userId,key,1), b.claim(userId,key,1)]);
    assert.deepEqual(batch.map(r=>r.kind).sort(), ["busy","run"]);
    const first = batch.find(r=>r.kind==="run")!;
    assert(first.kind==="run");
    await db.voiceCreditReceipt.updateMany({where:{userId},data:{leaseUntil:new Date(0)}});
    const next = await b.claim(userId,key,1);
    assert(next.kind==="run");
    await a.fail(first.claim);
    await assert.rejects(a.finish(first.claim, "stale", true));
    await b.finish(next.claim, "hello", true);
    await b.fail(next.claim);
    await other.$disconnect();
    assert.deepEqual(await make(db).claim(userId,key,1), {kind:"replay",text:"hello"});
    assert.equal(await balance(), 4);
    const refine = await a.claim(userId,polish,1);
    assert(refine.kind==="run");
    await a.fail(refine.claim);
    const retry = await b.claim(userId,polish,1);
    assert(retry.kind==="run");
    await b.finish(retry.claim,"clean",false);
    assert.equal((await a.claim(userId,polish,1)).kind,"replay");
    const [x,y] = await Promise.all([a.claim(userId,"audio:x",1),b.claim(userId,"audio:y",1)]);
    assert.deepEqual([x.kind,y.kind].sort(),["denied","run"]);
    const paid = x.kind==="run"?x:y;
    assert(paid.kind==="run");
    assert.equal(await balance(),0);
    await Promise.all([a.fail(paid.claim),b.fail(paid.claim)]);
    assert.equal(await balance(),4);
    await db.voiceCreditReceipt.updateMany({where:{userId},data:{updatedAt:new Date(0)}});
    await a.prune();
    assert.equal((await a.claim(userId,key,1)).kind,"expired");
    assert.equal(await balance(),4);
  } finally {
    await db.user.deleteMany({where:{id:userId}});
    assert.equal(await db.voiceCreditReceipt.count({where:{userId}}),0);
    await Promise.all([db.$disconnect(),other.$disconnect()]);
  }
});
