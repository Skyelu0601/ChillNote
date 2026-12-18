import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "./db.js";
import { acquireUserSyncTransactionLock } from "./store.js";
import { enqueueLockedLinkImport, makeInitialLinkSource, runLinkImportWorker } from "./linkImportJobs.js";

test("duplicate import preserves edits and lease, exhausted jobs finalize once, retry is available", {
  skip: process.env.IMPORT_RECOVERY_DATABASE_TEST !== "1"
}, async () => {
  const dbURL = new URL(process.env.DATABASE_URL!);
  assert.equal(dbURL.hostname, "localhost");
  assert.equal(dbURL.pathname, "/import_recovery_test");
  const userId = randomUUID(), noteId = randomUUID();
  const url = "https://example.invalid/test";
  const enqueue = () => prisma.$transaction(async tx => {
    await acquireUserSyncTransactionLock(userId, tx);
    return enqueueLockedLinkImport(tx, {userId, noteId, url, source: makeInitialLinkSource(url),
      placeholderContent: "placeholder", creditAuthorization: { tier: "free", initialCredits: 10, cost: 5 }});
  });
  const note = () => prisma.note.findUniqueOrThrow({where:{id:noteId}});
  const balance = async () => (await prisma.userCredits.findUniqueOrThrow({where:{userId}})).balance;
  try {
    assert.equal(await prisma.linkImportJob.count(), 0);
    const [first, second] = await Promise.all([enqueue(), enqueue()]);
    assert.equal(first.jobId,second.jobId);
    assert.equal(await balance(),5);
    const where = {id:first.jobId};
    await prisma.note.update({where:{id:noteId},data:{content:"my edit"}});
    await prisma.linkImportJob.update({where,data:{status:"processing",attempts:2}});
    assert.equal((await enqueue()).status,"processing");
    assert.equal((await note()).content,"my edit");
    await prisma.linkImportJob.update({where,data:{status:"queued",updatedAt:new Date(0)}});
    await runLinkImportWorker();
    await runLinkImportWorker();
    assert.equal((await note()).content,"my edit");
    assert.equal((await note()).importStatus,"failed");
    assert.equal(await balance(),10);
    assert.equal((await enqueue()).status,"queued");
    assert.equal((await prisma.linkImportJob.findUniqueOrThrow({where})).attempts,0);
    assert.equal(await balance(),5);
    await prisma.note.update({where:{id:noteId},data:{importStatus:"completed",content:"newer result"}});
    await prisma.linkImportJob.update({where,data:{status:"processing",attempts:2,updatedAt:new Date(0)}});
    await runLinkImportWorker();
    assert.equal((await note()).importStatus,"completed");
    assert.equal((await note()).content,"newer result");
  } finally {
    await prisma.user.deleteMany({where:{id:userId}});
    await prisma.$disconnect();
  }
});
