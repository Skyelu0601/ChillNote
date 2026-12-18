import assert from "node:assert/strict";
import test from "node:test";
import {
  executeClaimedLinkImportJob,
  reconcileStuckImportNotes
} from "./linkImportJobs.js";

function makeJob(overrides: Partial<Parameters<typeof executeClaimedLinkImportJob>[0]> = {}) {
  return {
    id: "job-1",
    userId: "user-1",
    noteId: "note-1",
    url: "https://example.com/video",
    status: "processing" as const,
    attempts: 1,
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: true,
    contentLocale: "en" as const,
    ...overrides
  };
}

test("executeClaimedLinkImportJob finalizes exhausted jobs without calling processJob", async () => {
  let processed = false;
  const failures: Array<{ id: string; code: string }> = [];

  const outcome = await executeClaimedLinkImportJob(makeJob({ attempts: 3 }), {
    maxAttempts: 2,
    processJob: async () => { processed = true; },
    failJob: async (job, errorCode) => { failures.push({ id: job.id, code: errorCode }); }
  });

  assert.equal(outcome, "finalized_exhausted");
  assert.equal(processed, false);
  assert.deepEqual(failures, [{ id: "job-1", code: "import_failed" }]);
});

test("executeClaimedLinkImportJob aborts a hung job on wall-clock timeout and stops lease renewal", async () => {
  let renewals = 0;
  const failures: Array<{ id: string; code: string }> = [];
  let releaseHungJob!: () => void;
  const hungPromise = new Promise<void>((resolve) => {
    releaseHungJob = resolve;
  });

  const outcome = await executeClaimedLinkImportJob(makeJob({ attempts: 1 }), {
    maxAttempts: 2,
    leaseMs: 90,
    maxProcessingMs: 60,
    renewLease: async () => { renewals += 1; },
    processJob: async () => hungPromise,
    failJob: async (job, errorCode) => { failures.push({ id: job.id, code: errorCode }); }
  });

  assert.equal(outcome, "timed_out");
  assert.deepEqual(failures, [{ id: "job-1", code: "transcription_timeout" }]);

  const renewalsAtTimeout = renewals;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(renewals, renewalsAtTimeout, "heartbeat must not renew lease after timeout");

  releaseHungJob();
});

test("reconcileStuckImportNotes recovers orphaned stuck notes and continues past individual errors", async () => {
  const reconciled: string[] = [];

  const count = await reconcileStuckImportNotes({
    now: new Date("2026-12-17T00:00:00Z"),
    staleBefore: new Date("2026-12-16T23:45:00Z"),
    findCandidates: async () => [
      { noteId: "note-a", userId: "user-1", jobId: "job-a", errorCode: "transcription_timeout" },
      { noteId: "note-b", userId: "user-2", jobId: null, errorCode: null },
      { noteId: "note-c", userId: "user-3", jobId: "job-c", errorCode: "media_fetch_failed" }
    ],
    reconcileOne: async (candidate) => {
      if (candidate.noteId === "note-b") {
        throw new Error("transient lock timeout");
      }
      reconciled.push(candidate.noteId);
      return true;
    }
  });

  assert.equal(count, 2);
  assert.deepEqual(reconciled, ["note-a", "note-c"]);
});
