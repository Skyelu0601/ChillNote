import { meteredFetch as fetch, withAIUsage } from "./aiUsage.js";
import { mediaImportUsageId } from "./mediaImportUsage.js";
import { randomUUID } from "node:crypto";
import { prisma } from "./db.js";
import { extractGeminiResponseText, geminiFinishReason } from "./geminiResponse.js";
import { acquireUserSyncTransactionLock, logSyncChange, upsertUser } from "./store.js";
import { normalizeNewSyncEntityId, syncIdWhere } from "./syncIdentity.js";
import { shouldReuseCompletedLinkImportJob } from "./linkImportPolicy.js";
import { isLinkImportCreditAlreadyAuthorized } from "./creditPolicy.js";
import { hasForeignSyncIdentityOwner, SyncOwnershipError } from "./syncPolicy.js";
import {
  AutoEpisodeTooLongError,
  isHandledTikTokTranscriptError,
  isSupportedMediaLinkURL,
  transcribeMediaLinkURL,
  type MediaLinkTranscriptMetadata,
  type MediaLinkTranscriptReason
} from "./tiktokTranscript.js";
import type { SyncDatabase } from "./store.js";
import { type FeedItemCandidate, isApplePodcastsHost, isPodcastURL } from "./podcast.js";
import { fetchSafePublicResponse, readResponseTextWithLimit } from "./safeHttp.js";
import { scheduleImportCompletionNotifications } from "./pushNotifications.js";
import {
  normalizeMediaLinkSections,
  type MediaLinkSections
} from "./mediaLinkSections.js";
import {
  linkImportContentStrings,
  normalizeLinkImportContentLocale,
  type LinkImportContentLocale
} from "./linkImportLocalization.js";

type LinkImportJobStatus = "queued" | "processing" | "completed" | "failed";

type LinkImportJobRow = {
  id: string;
  userId: string;
  noteId: string;
  url: string;
  status: LinkImportJobStatus;
  attempts: number;
  showDescription: boolean;
  showAuthor: boolean;
  showHook: boolean;
  showTranscript: boolean;
  contentLocale: LinkImportContentLocale;
};

type LinkImportSource = {
  url: string;
  title: string;
  platformID: string;
  platformName: string;
  host: string;
  authorName?: string | null;
  authorHandle?: string | null;
};

type LinkImportFailureDetails = {
  errorCode: string;
  content?: string;
  source?: LinkImportSource;
};

type LinkImportCreditAuthorization = {
  tier: "free" | "pro";
  cost: number;
  initialCredits: number;
};

export class LinkImportInsufficientCreditsError extends Error {
  constructor(
    readonly balance: number,
    readonly cost: number
  ) {
    super("Insufficient credits");
    this.name = "LinkImportInsufficientCreditsError";
  }
}

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || "";
const MAX_WEB_TEXT_CHARS = Number(process.env.LINK_IMPORT_MAX_WEB_TEXT_CHARS ?? 18_000);
const JOB_MAX_ATTEMPTS = Number(process.env.LINK_IMPORT_MAX_ATTEMPTS ?? 2);
const configuredProcessingLeaseMs = Number(
  process.env.LINK_IMPORT_PROCESSING_LEASE_MS ?? 15 * 60 * 1_000
);
const JOB_PROCESSING_LEASE_MS = Number.isFinite(configuredProcessingLeaseMs)
  && configuredProcessingLeaseMs > 0
  ? configuredProcessingLeaseMs
  : 15 * 60 * 1_000;
const configuredJobTimeoutMs = Number(
  process.env.LINK_IMPORT_JOB_TIMEOUT_MS ?? 10 * 60 * 1_000
);
const JOB_MAX_PROCESSING_MS = Number.isFinite(configuredJobTimeoutMs)
  && configuredJobTimeoutMs > 0
  ? configuredJobTimeoutMs
  : 10 * 60 * 1_000;
let isWorkerRunning = false;
let workerScheduled = false;

export function makeInitialLinkSource(rawURL: string): LinkImportSource {
  const url = new URL(rawURL);
  const host = normalizedHost(url);
  const platform = platformForURL(rawURL, host);
  return {
    url: url.toString(),
    title: platform.displayName,
    platformID: platform.id,
    platformName: platform.displayName,
    host
  };
}

type EnqueueParams = {
  userId: string;
  noteId: string;
  url: string;
  placeholderContent: string;
  source: LinkImportSource;
  section?: string | null;
  mediaLinkSections?: MediaLinkSections;
  contentLocale?: string | null;
  creditAuthorization: LinkImportCreditAuthorization;
};

export async function enqueueLinkImportJob(params: EnqueueParams) {
  const transactionResult = await prisma.$transaction(async (tx) => {
    await acquireUserSyncTransactionLock(params.userId, tx);
    return enqueueLockedLinkImport(tx, params);
  }, { maxWait: 10_000, timeout: 30_000 });
  if (transactionResult.shouldScheduleWorker) scheduleLinkImportWorker();
  const { jobId, status, balance } = transactionResult;
  return { jobId, status, balance, tier: params.creditAuthorization.tier };
}

// Caller holds the user sync lock, and schedules the worker after commit.
export async function enqueueLockedLinkImport(tx: SyncDatabase, params: EnqueueParams) {
    const now = new Date();
    const mediaLinkSections = normalizeMediaLinkSections(params.mediaLinkSections);
    const contentLocale = normalizeLinkImportContentLocale(params.contentLocale);
    await upsertUser(params.userId, tx);
    const identityRows = await tx.note.findMany({
      where: {
        id: syncIdWhere(params.noteId)
      },
      orderBy: [{ serverUpdatedAt: "desc" }, { updatedAt: "desc" }],
      select: { id: true, userId: true, importJobId: true }
    });
    if (hasForeignSyncIdentityOwner(params.userId, identityRows.map((note) => note.userId))) {
      throw new SyncOwnershipError();
    }
    const tombstones = await tx.hardDeleteTombstone.findMany({
      where: {
        entityType: "note",
        entityId: syncIdWhere(params.noteId)
      },
      select: { userId: true }
    });
    if (
      tombstones.length > 0
      || hasForeignSyncIdentityOwner(params.userId, tombstones.map((item) => item.userId))
    ) {
      throw new SyncOwnershipError();
    }
    const existing = identityRows[0];
    const resolvedNoteId = existing?.id ?? normalizeNewSyncEntityId(params.noteId);
    const existingJob = existing
      ? await tx.linkImportJob.findUnique({
        where: {
          userId_noteId: {
            userId: params.userId,
            noteId: resolvedNoteId
          }
        },
        select: { id: true, status: true }
      })
      : null;
    // Do not reset the lease, backoff, note content or authorization on a replay.
    if (existingJob && (shouldReuseCompletedLinkImportJob(existingJob.status)
        || existingJob.status === "queued" || existingJob.status === "processing")) {
      let balance: number | null = null;
      if (params.creditAuthorization.tier === "free") {
        const rows = await tx.$queryRaw<Array<{ balance: number }>>`
          SELECT "balance"
          FROM "UserCredits"
          WHERE "userId" = ${params.userId}
          LIMIT 1
        `;
        balance = Number(rows[0]?.balance ?? params.creditAuthorization.initialCredits);
      }
      return {
        balance,
        jobId: existingJob.id,
        status: existingJob.status,
        shouldScheduleWorker: existingJob.status === "queued" || existingJob.status === "processing"
      };
    }
    const jobId = existing?.importJobId || randomUUID();
    const noteMutationId = randomUUID();

    const noteRows = await tx.$queryRaw<Array<{ version: number; serverUpdatedAt: Date }>>`
      INSERT INTO "Note" (
        "id", "userId", "content", "createdAt", "updatedAt", "serverUpdatedAt",
        "lastMutationId",
        "sourceURL", "sourceTitle", "sourcePlatformID", "sourcePlatformName", "sourceHost",
        "sourceAuthorName", "sourceAuthorHandle", "sourceCapturedAt",
        "section", "importStatus", "importJobId", "importErrorCode", "importStartedAt", "importCompletedAt"
      )
      VALUES (
        ${resolvedNoteId}, ${params.userId}, ${params.placeholderContent}, ${now}, ${now}, ${now},
        ${noteMutationId},
        ${params.source.url}, ${params.source.title}, ${params.source.platformID}, ${params.source.platformName}, ${params.source.host},
        ${params.source.authorName ?? null}, ${params.source.authorHandle ?? null}, ${now},
        ${params.section ?? "inbox"}, 'queued', ${jobId}, NULL, NULL, NULL
      )
      ON CONFLICT ("id") DO UPDATE SET
        "content" = EXCLUDED."content",
        "updatedAt" = EXCLUDED."updatedAt",
        "serverUpdatedAt" = EXCLUDED."serverUpdatedAt",
        "version" = "Note"."version" + 1,
        "lastMutationId" = EXCLUDED."lastMutationId",
        "sourceURL" = EXCLUDED."sourceURL",
        "sourceTitle" = EXCLUDED."sourceTitle",
        "sourcePlatformID" = EXCLUDED."sourcePlatformID",
        "sourcePlatformName" = EXCLUDED."sourcePlatformName",
        "sourceHost" = EXCLUDED."sourceHost",
        "sourceAuthorName" = EXCLUDED."sourceAuthorName",
        "sourceAuthorHandle" = EXCLUDED."sourceAuthorHandle",
        "sourceCapturedAt" = EXCLUDED."sourceCapturedAt",
        "section" = EXCLUDED."section",
        "importStatus" = 'queued',
        "importJobId" = ${jobId},
        "importErrorCode" = NULL,
        "importStartedAt" = NULL,
        "importCompletedAt" = NULL
      WHERE "Note"."userId" = EXCLUDED."userId"
      RETURNING "version", "serverUpdatedAt"
    `;
    if (!noteRows.length) throw new SyncOwnershipError();

    const jobRows = await tx.$queryRaw<Array<{ id: string; status: LinkImportJobStatus }>>`
      INSERT INTO "LinkImportJob" (
        "id", "userId", "noteId", "url", "status",
        "showDescription", "showAuthor", "showHook", "showTranscript",
        "contentLocale",
        "createdAt", "updatedAt"
      )
      VALUES (
        ${jobId}, ${params.userId}, ${resolvedNoteId}, ${params.url}, 'queued',
        ${mediaLinkSections.showDescription}, ${mediaLinkSections.showAuthor},
        ${mediaLinkSections.showHook}, ${mediaLinkSections.showTranscript},
        ${contentLocale},
        ${now}, ${now}
      )
      ON CONFLICT ("userId", "noteId") DO UPDATE SET
        "url" = EXCLUDED."url",
        "attempts" = CASE WHEN "LinkImportJob"."status" = 'failed' THEN 0 ELSE "LinkImportJob"."attempts" END,
        "status" = CASE
          WHEN "LinkImportJob"."status" = 'completed' THEN "LinkImportJob"."status"
          ELSE 'queued'
        END,
        "showDescription" = EXCLUDED."showDescription",
        "showAuthor" = EXCLUDED."showAuthor",
        "showHook" = EXCLUDED."showHook",
        "showTranscript" = EXCLUDED."showTranscript",
        "contentLocale" = EXCLUDED."contentLocale",
        "errorCode" = NULL,
        "updatedAt" = EXCLUDED."updatedAt"
      RETURNING "id", "status"
    `;
    const persistedJobId = jobRows[0]?.id ?? jobId;
    const persistedJobStatus = jobRows[0]?.status ?? "queued";

    // A concurrent request may have won the unique (userId, noteId) insert
    // with a different generated ID. Keep the note and API response aligned
    // with the single persisted job.
    if (persistedJobId !== jobId) {
      await tx.$executeRaw`
        UPDATE "Note"
        SET "importJobId" = ${persistedJobId}
        WHERE "id" = ${resolvedNoteId} AND "userId" = ${params.userId}
      `;
    }

    const authorizationRows = await tx.$queryRaw<Array<{
      creditAuthorizedAt: Date | null;
      creditRefundedAt: Date | null;
    }>>`
      SELECT "creditAuthorizedAt", "creditRefundedAt"
      FROM "LinkImportJob"
      WHERE "userId" = ${params.userId} AND "noteId" = ${resolvedNoteId}
      FOR UPDATE
    `;
    const isAlreadyAuthorized = isLinkImportCreditAlreadyAuthorized(authorizationRows[0]);
    let balance: number | null = null;
    let chargedAmount: number | null = null;

    if (params.creditAuthorization.tier === "free") {
      await tx.$executeRaw`
        INSERT INTO "UserCredits" ("userId", "balance", "initialGrantAmount", "createdAt", "updatedAt")
        VALUES (${params.userId}, ${params.creditAuthorization.initialCredits}, ${params.creditAuthorization.initialCredits}, NOW(), NOW())
        ON CONFLICT ("userId") DO NOTHING
      `;

      if (isAlreadyAuthorized) {
        const rows = await tx.$queryRaw<Array<{ balance: number }>>`
          SELECT "balance" FROM "UserCredits" WHERE "userId" = ${params.userId} LIMIT 1
        `;
        balance = Number(rows[0]?.balance ?? 0);
      } else {
        const updated = await tx.$queryRaw<Array<{ balance: number }>>`
          UPDATE "UserCredits"
          SET "balance" = "balance" - ${params.creditAuthorization.cost}, "updatedAt" = NOW()
          WHERE "userId" = ${params.userId}
            AND "balance" >= ${params.creditAuthorization.cost}
          RETURNING "balance"
        `;
        if (!updated.length) {
          const rows = await tx.$queryRaw<Array<{ balance: number }>>`
            SELECT "balance" FROM "UserCredits" WHERE "userId" = ${params.userId} LIMIT 1
          `;
          throw new LinkImportInsufficientCreditsError(
            Number(rows[0]?.balance ?? 0),
            params.creditAuthorization.cost
          );
        }
        balance = Number(updated[0].balance);
        chargedAmount = params.creditAuthorization.cost;
      }
    }

    if (!isAlreadyAuthorized) {
      await tx.$executeRaw`
        UPDATE "LinkImportJob"
        SET "creditAuthorizedAt" = ${now},
            "creditChargedAmount" = ${chargedAmount},
            "creditRefundedAt" = NULL,
            "updatedAt" = ${now}
        WHERE "userId" = ${params.userId} AND "noteId" = ${resolvedNoteId}
      `;
    }

    await logSyncChange({
      userId: params.userId,
      entityType: "note",
      entityId: resolvedNoteId,
      version: noteRows[0].version,
      serverUpdatedAt: noteRows[0].serverUpdatedAt,
      operation: "upsert"
    }, tx);

    return {
      balance,
      jobId: persistedJobId,
      status: persistedJobStatus,
      shouldScheduleWorker: true
    };
}

export function scheduleLinkImportWorker() {
  if (workerScheduled) return;
  workerScheduled = true;
  setTimeout(() => {
    workerScheduled = false;
    void runLinkImportWorker().catch(error => console.error("Import worker failed", error));
  }, 0);
}

export interface LinkImportExecutionHooks {
  maxAttempts?: number;
  leaseMs?: number;
  maxProcessingMs?: number;
  renewLease?: (job: LinkImportJobRow) => Promise<void>;
  processJob?: (job: LinkImportJobRow) => Promise<void>;
  failJob?: (job: LinkImportJobRow, errorCode: string) => Promise<void>;
}

export async function executeClaimedLinkImportJob(
  job: LinkImportJobRow,
  hooks: LinkImportExecutionHooks = {}
): Promise<"finalized_exhausted" | "processed" | "timed_out"> {
  const maxAttempts = hooks.maxAttempts ?? JOB_MAX_ATTEMPTS;
  const leaseMs = hooks.leaseMs ?? JOB_PROCESSING_LEASE_MS;
  const maxProcessingMs = hooks.maxProcessingMs ?? JOB_MAX_PROCESSING_MS;
  const fail = hooks.failJob ?? ((target, errorCode) => failJob(target, errorCode));

  if (job.attempts > maxAttempts) {
    // Finalize exhausted queued jobs and lost final leases without a new transcription.
    await fail(job, "import_failed");
    return "finalized_exhausted";
  }

  const renewLease = hooks.renewLease ?? (async (target: LinkImportJobRow) => {
    await prisma.linkImportJob.updateMany({
      where: { id: target.id, status: "processing", attempts: target.attempts },
      data: { updatedAt: new Date() }
    });
  });
  const runJob = hooks.processJob ?? ((target: LinkImportJobRow) =>
    withAIUsage({ userId: target.userId, requestId: target.id, feature: "link_import" }, () => processJob(target))
  );

  const deadlineMs = Date.now() + maxProcessingMs;
  let leaseActive = true;
  const heartbeatIntervalMs = Math.max(1, Math.min(Math.floor(leaseMs / 3), Math.max(1, Math.floor(maxProcessingMs / 2))));
  const heartbeat = setInterval(() => {
    if (!leaseActive || Date.now() >= deadlineMs) return;
    void renewLease(job).catch(error => console.warn("Import lease renewal failed", error));
  }, heartbeatIntervalMs);
  heartbeat.unref?.();

  let timeoutTimer: NodeJS.Timeout | undefined;
  const jobPromise = Promise.resolve().then(() => runJob(job));
  const timeoutPromise = new Promise<"timed_out">((resolve) => {
    timeoutTimer = setTimeout(() => resolve("timed_out"), maxProcessingMs);
    timeoutTimer.unref?.();
  });

  try {
    const outcome = await Promise.race([
      jobPromise.then(() => "processed" as const),
      timeoutPromise
    ]);

    if (outcome === "timed_out") {
      leaseActive = false;
      clearInterval(heartbeat);
      // Swallow any late rejection from the abandoned job promise so the process never crashes.
      void jobPromise.catch((error) => {
        console.warn("Timed-out link import job settled late:", {
          jobId: job.id,
          error: error instanceof Error ? error.message : String(error)
        });
      });
      console.error("❌ Link import job exceeded wall-clock timeout:", {
        jobId: job.id,
        noteId: job.noteId,
        userId: job.userId,
        attempts: job.attempts,
        maxProcessingMs
      });
      await fail(job, "transcription_timeout");
      return "timed_out";
    }

    return "processed";
  } finally {
    leaseActive = false;
    clearInterval(heartbeat);
    if (timeoutTimer) clearTimeout(timeoutTimer);
  }
}

export async function runLinkImportWorker(): Promise<void> {
  if (isWorkerRunning) return;
  isWorkerRunning = true;
  try {
    while (true) {
      const job = await claimNextJob();
      if (!job) break;
      await executeClaimedLinkImportJob(job);
    }
    await reconcileStuckImportNotes();
  } finally {
    isWorkerRunning = false;
  }
}

type StuckImportNoteCandidate = {
  noteId: string;
  userId: string;
  jobId: string | null;
  errorCode: string | null;
};

export async function reconcileStuckImportNotes(
  options: {
    now?: Date;
    staleBefore?: Date;
    findCandidates?: (staleBefore: Date) => Promise<StuckImportNoteCandidate[]>;
    reconcileOne?: (candidate: StuckImportNoteCandidate, now: Date) => Promise<boolean>;
  } = {}
): Promise<number> {
  const now = options.now ?? new Date();
  const staleBefore = options.staleBefore ?? new Date(now.getTime() - JOB_PROCESSING_LEASE_MS);
  const findCandidates = options.findCandidates ?? (async (cutoff: Date) =>
    prisma.$queryRaw<StuckImportNoteCandidate[]>`
      SELECT
        n."id" AS "noteId",
        n."userId" AS "userId",
        j."id" AS "jobId",
        j."errorCode" AS "errorCode"
      FROM "Note" n
      LEFT JOIN "LinkImportJob" j
        ON j."userId" = n."userId" AND j."noteId" = n."id"
      WHERE n."deletedAt" IS NULL
        AND n."importStatus" IN ('queued', 'processing')
        AND (
          j."status" = 'failed'
          OR (j."id" IS NULL AND n."updatedAt" <= ${cutoff})
        )
      ORDER BY n."updatedAt" ASC
      LIMIT 50
    `
  );

  const reconcileOne = options.reconcileOne ?? (async (candidate: StuckImportNoteCandidate, timestamp: Date) => {
    const noteMutationId = randomUUID();
    const errorCode = candidate.errorCode?.trim() || "import_failed";
    return prisma.$transaction(async (tx) => {
      await acquireUserSyncTransactionLock(candidate.userId, tx);
      const currentJob = await tx.linkImportJob.findUnique({
        where: {
          userId_noteId: {
            userId: candidate.userId,
            noteId: candidate.noteId
          }
        },
        select: { id: true, status: true, errorCode: true }
      });
      if (currentJob && (currentJob.status === "queued" || currentJob.status === "processing" || currentJob.status === "completed")) {
        return false;
      }

      if (currentJob && currentJob.status === "failed") {
        await refundLinkImportCredits(tx, {
          jobId: currentJob.id,
          userId: candidate.userId,
          now: timestamp
        });
      }

      const resolvedErrorCode = currentJob?.errorCode?.trim() || errorCode;
      const rows = await tx.$queryRaw<Array<{ version: number; serverUpdatedAt: Date }>>`
        UPDATE "Note"
        SET "updatedAt" = ${timestamp},
            "serverUpdatedAt" = ${timestamp},
            "version" = "version" + 1,
            "lastMutationId" = ${noteMutationId},
            "importStatus" = 'failed',
            "importErrorCode" = ${resolvedErrorCode},
            "importCompletedAt" = ${timestamp}
        WHERE "id" = ${candidate.noteId}
          AND "userId" = ${candidate.userId}
          AND "importStatus" IN ('queued', 'processing')
          AND "deletedAt" IS NULL
        RETURNING "version", "serverUpdatedAt"
      `;
      const updated = rows[0];
      if (!updated) return false;

      await logSyncChange({
        userId: candidate.userId,
        entityType: "note",
        entityId: candidate.noteId,
        version: updated.version,
        serverUpdatedAt: updated.serverUpdatedAt,
        operation: "upsert"
      }, tx);
      return true;
    }, { maxWait: 10_000, timeout: 30_000 });
  });

  const candidates = await findCandidates(staleBefore);
  let reconciledCount = 0;
  for (const candidate of candidates) {
    try {
      if (await reconcileOne(candidate, now)) {
        reconciledCount += 1;
      }
    } catch (error) {
      console.error("Failed to reconcile stuck import note:", {
        noteId: candidate.noteId,
        userId: candidate.userId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return reconciledCount;
}

async function claimNextJob(): Promise<LinkImportJobRow | null> {
  while (true) {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - JOB_PROCESSING_LEASE_MS);
    // Prisma DateTime columns store UTC without a timezone. Bind ISO UTC as
    // timestamp so the database session timezone cannot skip the retry delay.
    const utcNow = now.toISOString();
    const result = await prisma.$transaction(async (tx) => {
      // Claim exhausted queued rows too. The worker finalizes them without
      // another provider call, using the same guarded refund as a lost lease.
      // Do not hold a job row lock while waiting for the per-user advisory
      // lock: sync-driven hard deletes take the advisory lock first and may
      // cascade into this table. The guarded UPDATE below is the actual claim.
      const candidates = await tx.$queryRaw<Array<{ id: string; userId: string }>>`
        SELECT "id", "userId"
        FROM "LinkImportJob"
        WHERE (
            ("status" = 'queued' AND ("attempts" = 0 OR "updatedAt" <= ${utcNow}::timestamp))
            OR (
              "status" = 'processing'
              AND "updatedAt" <= ${staleBefore.toISOString()}::timestamp
            )
          )
        ORDER BY "createdAt" ASC
        LIMIT 1
      `;
      const candidate = candidates[0];
      if (!candidate) return { hadCandidate: false, job: null };

      await acquireUserSyncTransactionLock(candidate.userId, tx);
      const jobs = await tx.$queryRaw<LinkImportJobRow[]>`
        UPDATE "LinkImportJob"
        SET "status" = 'processing',
            "attempts" = "attempts" + 1,
            "startedAt" = ${utcNow}::timestamp,
            "updatedAt" = ${utcNow}::timestamp
        WHERE "id" = ${candidate.id}
          AND "userId" = ${candidate.userId}
          AND (
            ("status" = 'queued' AND ("attempts" = 0 OR "updatedAt" <= ${utcNow}::timestamp))
            OR (
              "status" = 'processing'
              AND "updatedAt" <= ${staleBefore.toISOString()}::timestamp
            )
          )
        RETURNING
          "id",
          "userId",
          "noteId",
          "url",
          "status",
          "attempts",
          "showDescription",
          "showAuthor",
          "showHook",
          "showTranscript",
          "contentLocale"
      `;
      return { hadCandidate: true, job: jobs[0] ?? null };
    }, {
      maxWait: 10_000,
      timeout: 30_000
    });

    if (result.job || !result.hadCandidate) return result.job;
    // Another worker claimed the same unlocked candidate first. Re-read the
    // queue so this worker can move on to a different account's job.
  }
}

export function shouldRetryMediaImport(url: string, followed: boolean, reason: string): boolean {
  const podcast = isPodcastURL(url);
  if (reason === "metadata_fetch_failed") return podcast;
  return (followed || podcast) && [
    "media_fetch_failed", "media_fetch_rate_limited", "transcription_failed", "transcription_timeout", "import_failed"
  ].includes(reason);
}

async function processJob(job: LinkImportJobRow): Promise<void> {
  let item: (FeedItemCandidate & { source: LinkImportSource }) | undefined;
  try {
    const record = await prisma.followedChannelItem.findUnique({ where: { noteId: job.noteId } });
    item = record?.payload as typeof item;
    const result = await buildImportedNote(job.url, {
      showDescription: job.showDescription,
      showAuthor: job.showAuthor,
      showHook: job.showHook,
      showTranscript: job.showTranscript
    }, job.contentLocale, item);
    await completeJob(job, result.content, item?.episode ? item.source : result.source);
  } catch (error) {
    const failure = await failureDetailsForError(job, error);
    if (job.attempts < JOB_MAX_ATTEMPTS && shouldRetryMediaImport(job.url, Boolean(item), failure.errorCode)) {
      const retryBackoffMs = Math.min(5 * 60_000, 30_000 * Math.max(1, job.attempts));
      await prisma.linkImportJob.updateMany({
        where: { id: job.id, attempts: job.attempts, status: "processing" },
        data: {
          status: "queued",
          errorCode: failure.errorCode,
          updatedAt: new Date(Date.now() + retryBackoffMs)
        }
      });
      const retryTimer = setTimeout(() => scheduleLinkImportWorker(), retryBackoffMs);
      retryTimer.unref?.();
      return;
    }
    console.error("❌ Link import job failed:", {
      jobId: job.id,
      noteId: job.noteId,
      userId: job.userId,
      errorCode: failure.errorCode,
      error
    });
    await failJob(job, failure.errorCode, {
      content: failure.content,
      source: item?.episode ? item.source : failure.source
    });
  }
}

async function completeJob(job: LinkImportJobRow, content: string, source: LinkImportSource): Promise<void> {
  const now = new Date();
  const noteMutationId = randomUUID();
  const updated = await prisma.$transaction(async (tx) => {
    await acquireUserSyncTransactionLock(job.userId, tx);
    const completedJobs = await tx.$executeRaw`
      UPDATE "LinkImportJob"
      SET "status" = 'completed',
          "errorCode" = NULL,
          "completedAt" = ${now},
          "updatedAt" = ${now}
      WHERE "id" = ${job.id}
        AND "userId" = ${job.userId}
        AND "status" = 'processing'
        AND "attempts" = ${job.attempts}
    `;
    if (completedJobs === 0) return null;
    const item = await tx.followedChannelItem.findUnique({ where: { noteId: job.noteId } });
    if (item) {
      await tx.followedChannelItem.update({ where: { id: item.id }, data: { status: "completed" } });
      await tx.followedChannel.updateMany({
        where: { userId: job.userId, channelKey: item.channelKey },
        data: { lastImportedAt: now }
      });
    }

    const rows = await tx.$queryRaw<Array<{ version: number; serverUpdatedAt: Date }>>`
      UPDATE "Note"
      SET "content" = ${content},
          "updatedAt" = ${now},
          "serverUpdatedAt" = ${now},
          "version" = "version" + 1,
          "lastMutationId" = ${noteMutationId},
          "sourceURL" = ${source.url},
          "sourceTitle" = ${source.title},
          "sourcePlatformID" = ${source.platformID},
          "sourcePlatformName" = ${source.platformName},
          "sourceHost" = ${source.host},
          "sourceAuthorName" = COALESCE(${source.authorName ?? null}, "sourceAuthorName"),
          "sourceAuthorHandle" = COALESCE(${source.authorHandle ?? null}, "sourceAuthorHandle"),
          "sourceCapturedAt" = COALESCE("sourceCapturedAt", ${now}),
          "importStatus" = 'completed',
          "importJobId" = ${job.id},
          "importErrorCode" = NULL,
          "importCompletedAt" = ${now}
      WHERE "id" = ${job.noteId}
        AND "userId" = ${job.userId}
      RETURNING "version", "serverUpdatedAt"
    `;

    const note = rows[0];
    if (note) {
      await logSyncChange({
        userId: job.userId,
        entityType: "note",
        entityId: job.noteId,
        version: note.version,
        serverUpdatedAt: note.serverUpdatedAt,
        operation: "upsert"
      }, tx);
    }
    return note;
  }, {
    maxWait: 10_000,
    timeout: 30_000
  });

  if (updated) {
    try {
      await scheduleImportCompletionNotifications({
        jobId: job.id,
        userId: job.userId,
        noteId: job.noteId
      });
    } catch (error) {
      // A notification problem must never turn a successfully imported note
      // into a failed import.
      console.error("Failed to schedule import completion notification:", {
        jobId: job.id,
        error
      });
    }
  }
}

export async function refundLinkImportCredits(
  tx: Pick<SyncDatabase, "$queryRaw">,
  params: { jobId: string; userId: string; now: Date }
): Promise<{ refundedAmount: number; balance: number | null }> {
  const refundedRows = await tx.$queryRaw<Array<{ creditChargedAmount: number | null }>>`
    UPDATE "LinkImportJob"
    SET "creditRefundedAt" = ${params.now},
        "updatedAt" = ${params.now}
    WHERE "id" = ${params.jobId}
      AND "userId" = ${params.userId}
      AND "status" = 'failed'
      AND "creditChargedAmount" IS NOT NULL
      AND "creditChargedAmount" > 0
      AND "creditRefundedAt" IS NULL
    RETURNING "creditChargedAmount"
  `;
  const refundedAmount = Number(refundedRows[0]?.creditChargedAmount ?? 0);
  if (!Number.isInteger(refundedAmount) || refundedAmount <= 0) {
    return { refundedAmount: 0, balance: null };
  }

  const creditRows = await tx.$queryRaw<Array<{ balance: number }>>`
    UPDATE "UserCredits"
    SET "balance" = "balance" + ${refundedAmount},
        "updatedAt" = ${params.now}
    WHERE "userId" = ${params.userId}
    RETURNING "balance"
  `;
  const balance = creditRows[0] ? Number(creditRows[0].balance) : null;
  console.log(
    `💳 Link import credit refunded: user=${params.userId} job=${params.jobId} amount=${refundedAmount} balance=${balance}`
  );
  return { refundedAmount, balance };
}

async function failJob(
  job: LinkImportJobRow,
  errorCode: string,
  fallback?: { content?: string; source?: LinkImportSource }
): Promise<void> {
  const now = new Date();
  const noteMutationId = randomUUID();
  await prisma.$transaction(async (tx) => {
    await acquireUserSyncTransactionLock(job.userId, tx);
    const failedJobs = await tx.$executeRaw`
      UPDATE "LinkImportJob"
      SET "status" = 'failed',
          "errorCode" = ${errorCode},
          "completedAt" = ${now},
          "updatedAt" = ${now}
      WHERE "id" = ${job.id}
        AND "userId" = ${job.userId}
        AND "status" = 'processing'
        AND "attempts" = ${job.attempts}
    `;
    if (failedJobs === 0) return;
    await refundLinkImportCredits(tx, { jobId: job.id, userId: job.userId, now });
    const followed = await tx.followedChannelItem.findUnique({ where: { noteId: job.noteId } });
    if (followed) {
      const skipped = errorCode === "episode_too_long";
      if (skipped) {
        await tx.followedImportUsage.deleteMany({ where: { userId: job.userId, noteId: job.noteId } });
      }
      await tx.followedChannelItem.update({
        where: { id: followed.id },
        data: { status: skipped ? "skipped" : "failed", ...(skipped ? { queuedAt: null } : {}) }
      });
      // The note carries the transcription error. Preserve the channel's feed status.
    }

    const rows = await tx.$queryRaw<Array<{ version: number; serverUpdatedAt: Date }>>`
      UPDATE "Note"
      SET "content" = COALESCE(${fallback?.content ?? null}, "content"),
          "updatedAt" = ${now},
          "serverUpdatedAt" = ${now},
          "version" = "version" + 1,
          "lastMutationId" = ${noteMutationId},
          "sourceURL" = COALESCE(${fallback?.source?.url ?? null}, "sourceURL"),
          "sourceTitle" = COALESCE(${fallback?.source?.title ?? null}, "sourceTitle"),
          "sourcePlatformID" = COALESCE(${fallback?.source?.platformID ?? null}, "sourcePlatformID"),
          "sourcePlatformName" = COALESCE(${fallback?.source?.platformName ?? null}, "sourcePlatformName"),
          "sourceHost" = COALESCE(${fallback?.source?.host ?? null}, "sourceHost"),
          "sourceAuthorName" = COALESCE(${fallback?.source?.authorName ?? null}, "sourceAuthorName"),
          "sourceAuthorHandle" = COALESCE(${fallback?.source?.authorHandle ?? null}, "sourceAuthorHandle"),
          "sourceCapturedAt" = COALESCE("sourceCapturedAt", ${now}),
          "importStatus" = 'failed',
          "importJobId" = ${job.id},
          "importErrorCode" = ${errorCode},
          "importCompletedAt" = ${now}
      WHERE "id" = ${job.noteId}
        AND "userId" = ${job.userId}
        AND "importJobId" = ${job.id}
        AND "importStatus" IN ('queued', 'processing')
        AND "deletedAt" IS NULL
      RETURNING "version", "serverUpdatedAt"
    `;

    const updated = rows[0];
    if (updated) {
      await logSyncChange({
        userId: job.userId,
        entityType: "note",
        entityId: job.noteId,
        version: updated.version,
        serverUpdatedAt: updated.serverUpdatedAt,
        operation: "upsert"
      }, tx);
    }
  }, {
    maxWait: 10_000,
    timeout: 30_000
  });
}

async function failureDetailsForError(
  job: LinkImportJobRow,
  error: unknown
): Promise<LinkImportFailureDetails> {
  if (error instanceof AutoEpisodeTooLongError) return { errorCode: "episode_too_long" };
  if (!isHandledTikTokTranscriptError(error)) {
    return { errorCode: "import_failed" };
  }

  const source = sourceFromTranscriptMetadata(job.url, error.metadata);
  const content = makeCreatorMediaUnavailableNote({
    description: source.title,
    author: creatorMediaAuthorLabel(source, job.contentLocale),
    mediaLinkSections: sectionsFromJob(job),
    contentLocale: job.contentLocale,
    reason: error.reason
  });

  return {
    errorCode: error.reason,
    content,
    source
  };
}

function isGracefulNoTextReason(reason: MediaLinkTranscriptReason | null | undefined): reason is "transcription_empty" | "photo_no_text" {
  return reason === "transcription_empty" || reason === "photo_no_text";
}

async function buildImportedNote(
  rawURL: string,
  mediaLinkSections: MediaLinkSections,
  contentLocale: LinkImportContentLocale,
  item?: FeedItemCandidate & { source: LinkImportSource }
): Promise<{ content: string; source: LinkImportSource }> {
  const source = makeInitialLinkSource(rawURL);

  if (item?.episode || isSupportedMediaLinkURL(rawURL)) {
    try {
      const transcript = await transcribeMediaLinkURL(rawURL, item?.episode, !!item);
      if (transcript.available && transcript.text?.trim()) {
        const updatedSource = item?.episode ? item.source : sourceFromTranscriptMetadata(rawURL, transcript.metadata);
        const transcriptText = transcript.text;
        const content = await withAIUsage({ mediaImportId: mediaImportUsageId(transcript), phase: "media_text_polish" }, () => makeCreatorMediaTranscriptNote({
          description: updatedSource.title,
          author: creatorMediaAuthorLabel(updatedSource, contentLocale),
          transcript: transcriptText,
          mediaLinkSections,
          contentLocale,
          skipAIPolish: updatedSource.platformID === "podcast"
        }));
        return { content, source: updatedSource };
      }

      const updatedSource = item?.episode ? item.source : sourceFromTranscriptMetadata(rawURL, transcript.metadata);
      if (isGracefulNoTextReason(transcript.reason)) {
        return {
          content: makeCreatorMediaNoTextFallbackNote({
            caption: transcript.metadata?.title?.trim() || "",
            author: creatorMediaAuthorLabel(updatedSource, contentLocale),
            mediaLinkSections,
            contentLocale,
            reason: transcript.reason
          }),
          source: updatedSource
        };
      }

      return {
        content: makeCreatorMediaUnavailableNote({
          description: updatedSource.title,
          author: creatorMediaAuthorLabel(updatedSource, contentLocale),
          mediaLinkSections,
          contentLocale,
          reason: transcript.reason
        }),
        source: updatedSource
      };
    } catch (error) {
      if (isHandledTikTokTranscriptError(error) && isGracefulNoTextReason(error.reason)) {
        const updatedSource = sourceFromTranscriptMetadata(rawURL, error.metadata);
        return {
          content: makeCreatorMediaNoTextFallbackNote({
            caption: error.metadata?.title?.trim() || "",
            author: creatorMediaAuthorLabel(updatedSource, contentLocale),
            mediaLinkSections,
            contentLocale,
            reason: error.reason
          }),
          source: updatedSource
        };
      }
      throw error;
    }
  }

  const web = await fetchWebPage(rawURL);
  const updatedSource = {
    ...source,
    title: web.title || source.title
  };
  const content = await organizeContent({
    url: rawURL,
    title: updatedSource.title,
    sourceText: [web.description, web.text].filter(Boolean).join("\n\n"),
    kind: "web page"
  });
  return { content, source: updatedSource };
}

export function makeCreatorMediaNoTextFallbackNote(params: {
  caption: string;
  author: string;
  mediaLinkSections: MediaLinkSections;
  contentLocale: LinkImportContentLocale;
  reason: "transcription_empty" | "photo_no_text";
}): string {
  const sections = normalizeMediaLinkSections(params.mediaLinkSections);
  const strings = linkImportContentStrings(params.contentLocale);
  const trimmedCaption = params.caption.trim();
  const content: string[] = [];

  if (trimmedCaption) {
    content.push(markdownSection(strings.descriptionHeading, trimmedCaption));
  }
  if (sections.showAuthor) {
    content.push(markdownSection(strings.authorHeading, params.author.trim() || strings.unknownAuthor));
  }

  const notice = params.reason === "photo_no_text"
    ? (trimmedCaption ? strings.photoNoTextNote : strings.photoNoTextNoCaptionNote)
    : (trimmedCaption ? strings.noSpeechSavedNote : strings.noSpeechNoCaptionNote);
  content.push(notice);

  return content.join("\n\n");
}

function localizedUnavailableMessage(
  reason: MediaLinkTranscriptReason | null | undefined,
  strings: ReturnType<typeof linkImportContentStrings>
): string {
  switch (reason) {
    case "media_fetch_login_required":
    case "private_or_unavailable_video":
      return strings.loginRequiredNote;
    case "live_stream_unavailable":
      return strings.liveStreamUnavailableNote;
    case "media_fetch_rate_limited":
    case "rate_limited":
      return strings.rateLimitedNote;
    case "media_too_large":
      return strings.mediaTooLargeNote;
    case "podcast_exclusive_unavailable":
      return strings.podcastExclusiveUnavailableNote;
    default:
      return strings.unavailable;
  }
}

export function makeCreatorMediaUnavailableNote(params: {
  description: string;
  author: string;
  mediaLinkSections: MediaLinkSections;
  contentLocale: LinkImportContentLocale;
  reason?: MediaLinkTranscriptReason | null;
}): string {
  const sections = normalizeMediaLinkSections(params.mediaLinkSections);
  const strings = linkImportContentStrings(params.contentLocale);
  const unavailableMessage = localizedUnavailableMessage(params.reason, strings);
  const content: string[] = [];

  if (sections.showDescription) {
    content.push(markdownSection(strings.descriptionHeading, params.description.trim() || strings.unavailable));
  }
  if (sections.showAuthor) {
    content.push(markdownSection(strings.authorHeading, params.author.trim() || strings.unknownAuthor));
  }
  if (sections.showHook) {
    content.push(markdownSection(strings.hookHeading, strings.unavailable));
  }
  if (sections.showTranscript) {
    content.push(markdownSection(strings.transcriptHeading, unavailableMessage));
  }

  return content.join("\n\n");
}

function sourceFromTranscriptMetadata(
  rawURL: string,
  metadata?: MediaLinkTranscriptMetadata
): LinkImportSource {
  const source = makeInitialLinkSource(rawURL);
  const title = metadata?.title?.trim();

  return {
    ...source,
    title: title || source.title,
    authorName: metadata?.authorName?.trim() || null,
    authorHandle: metadata?.authorHandle?.trim() || null
  };
}

async function makeCreatorMediaTranscriptNote(params: {
  description: string;
  author: string;
  transcript: string;
  mediaLinkSections: MediaLinkSections;
  contentLocale: LinkImportContentLocale;
  skipAIPolish?: boolean;
}): Promise<string> {
  const cleanedTranscript = params.transcript.trim();
  const sections = normalizeMediaLinkSections(params.mediaLinkSections);
  const strings = linkImportContentStrings(params.contentLocale);

  if (!cleanedTranscript) {
    return makeCreatorMediaUnavailableNote({
      description: params.description,
      author: params.author,
      mediaLinkSections: sections,
      contentLocale: params.contentLocale
    });
  }

  const polishedTranscript = sections.showTranscript
    ? (params.skipAIPolish
      ? cleanedTranscript.replace(/\r\n/g, "\n").replace(/\n{2,}/g, "\n").trim()
      : await polishCreatorMediaTranscript(cleanedTranscript))
    : cleanedTranscript;
  const content: string[] = [];

  if (sections.showDescription) {
    content.push(markdownSection(strings.descriptionHeading, params.description.trim() || strings.unavailable));
  }
  if (sections.showAuthor) {
    content.push(markdownSection(strings.authorHeading, params.author.trim() || strings.unknownAuthor));
  }
  if (sections.showHook) {
    content.push(markdownSection(strings.hookHeading, fallbackCreatorMediaHook(cleanedTranscript, strings.unavailable)));
  }
  if (sections.showTranscript) {
    content.push(markdownSection(strings.transcriptHeading, polishedTranscript));
  }

  return content.join("\n\n");
}

function sectionsFromJob(job: LinkImportJobRow): MediaLinkSections {
  return {
    showDescription: job.showDescription,
    showAuthor: job.showAuthor,
    showHook: job.showHook,
    showTranscript: job.showTranscript
  };
}

function creatorMediaAuthorLabel(
  source: LinkImportSource,
  contentLocale: LinkImportContentLocale
): string {
  const authorName = source.authorName?.trim();
  if (authorName) return authorName;

  const authorHandle = source.authorHandle?.trim().replace(/^@+/, "");
  return authorHandle ? `@${authorHandle}` : linkImportContentStrings(contentLocale).unknownAuthor;
}

function fallbackCreatorMediaHook(transcript: string, unavailable: string): string {
  const source = transcript.trim();
  const firstLine = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? source;

  const firstSentenceMatch = firstLine.match(/^.*?[.!?。！？]/u);
  const firstSentence = firstSentenceMatch?.[0] ?? firstLine;
  const collapsed = collapseWhitespace(firstSentence).trim();

  if (!collapsed) {
    return unavailable;
  }

  return collapsed.length <= 160 ? collapsed : `${collapsed.slice(0, 160).trim()}...`;
}

const MAX_POLISH_CHUNK_CHARS = 12_000;

function splitTranscriptForPolish(text: string, maxChars = MAX_POLISH_CHUNK_CHARS): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (cursor + maxChars >= text.length) {
      chunks.push(text.slice(cursor).trim());
      break;
    }
    const windowEnd = cursor + maxChars;
    const slice = text.slice(cursor, windowEnd);
    const minBreak = Math.floor(maxChars * 0.6);
    const paraIdx = slice.lastIndexOf("\n\n");
    const lineIdx = slice.lastIndexOf("\n");
    const sentenceMatch = Math.max(
      slice.lastIndexOf("。"),
      slice.lastIndexOf("！"),
      slice.lastIndexOf("？"),
      slice.lastIndexOf(". "),
      slice.lastIndexOf("! "),
      slice.lastIndexOf("? ")
    );
    const splitAt = paraIdx >= minBreak
      ? paraIdx + 2
      : lineIdx >= minBreak
        ? lineIdx + 1
        : sentenceMatch >= minBreak
          ? sentenceMatch + 1
          : maxChars;
    const piece = text.slice(cursor, cursor + splitAt).trim();
    if (piece) chunks.push(piece);
    cursor += splitAt;
  }
  return chunks.filter(Boolean);
}

async function polishCreatorMediaTranscript(transcript: string): Promise<string> {
  const trimmed = transcript.trim();
  if (!GEMINI_API_KEY || !trimmed) {
    return trimmed;
  }

  const systemInstruction = `
You clean up audio/video transcripts for a personal notes app.

Return only the cleaned transcript text.
Keep the speaker's original language, meaning, order, and wording.
Add helpful punctuation and paragraph breaks.
Separate paragraphs with single line breaks. Never insert blank lines.
Clean obvious transcription noise when needed.
`.trim();

  const chunks = splitTranscriptForPolish(trimmed);
  const polishedChunks: string[] = [];
  for (const chunk of chunks) {
    const prompt = `
Polish this media transcript for a personal quick-capture note.

Raw transcript:
${chunk}
`.trim();
    try {
      const result = await generateGeminiText(prompt, systemInstruction, 90_000);
      const cleaned = result.trim();
      polishedChunks.push(cleaned.length >= chunk.length * 0.8 ? cleaned : chunk);
    } catch {
      polishedChunks.push(chunk);
    }
  }
  return polishedChunks.join("\n") || trimmed;
}

async function generateGeminiText(
  prompt: string,
  systemInstruction: string,
  timeout: number
): Promise<string> {
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    }
  };

  const response = await fetch(buildGeminiGenerateContentURL(GEMINI_MODEL), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY
    },
    body: JSON.stringify(body),
    timeout
  });

  if (!response.ok) {
    throw new Error(`Gemini generate failed: ${response.status}`);
  }

  const data = await response.json() as any;
  const finishReason = geminiFinishReason(data);
  if (finishReason && finishReason !== "STOP") return "";
  return extractGeminiResponseText(data);
}

export function normalizeTranscriptParagraphs(body: string): string {
  return body
    .trim()
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/\n[\t ]*\n+/g, "\n");
}

function markdownSection(heading: string, body: string): string {
  const compactBody = normalizeTranscriptParagraphs(body);
  return `## ${heading}\n${compactBody}`;
}

const MAX_WEB_PAGE_BYTES = 2 * 1024 * 1024;
const WEB_FETCH_TIMEOUT_MS = 20_000;
const ALLOWED_WEB_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/xml",
  "text/xml"
]);

async function fetchWebPage(rawURL: string): Promise<{ title: string; description: string; text: string }> {
  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), WEB_FETCH_TIMEOUT_MS);
  timeoutId.unref();

  let html: string;
  try {
    const { response } = await fetchSafePublicResponse(rawURL, {
      headers: {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
      },
      signal: abortController.signal,
      maxRedirects: 5
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Web fetch failed: ${response.status}`);
    }

    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType && !ALLOWED_WEB_CONTENT_TYPES.has(contentType)) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Unsupported web content type: ${contentType}`);
    }

    html = await readResponseTextWithLimit(response, MAX_WEB_PAGE_BYTES, { throwOnExceed: false });
  } finally {
    clearTimeout(timeoutId);
  }
  const title = decodeEntities(firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i));
  const description = decodeEntities(
    firstMatch(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i)
      || firstMatch(html, /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i)
  );
  const text = decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_WEB_TEXT_CHARS)
  );

  if (!description && !text) {
    throw new Error("Web page did not contain readable text");
  }

  return { title, description, text };
}

async function organizeContent(params: {
  url: string;
  title: string;
  sourceText: string;
  kind: string;
}): Promise<string> {
  const trimmed = params.sourceText.trim();
  if (!GEMINI_API_KEY || !trimmed) {
    return fallbackNote(params.title, trimmed);
  }

  const prompt = `
Turn this ${params.kind} into a useful ChillScript note.

Source URL:
${params.url}

Title:
${params.title}

Source text:
${trimmed.slice(0, MAX_WEB_TEXT_CHARS)}
`.trim();

  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    systemInstruction: {
      parts: [{
        text: `
You organize saved links for a personal notes app.
Return only Markdown.
Rules:
- Preserve the original language of the source.
- Do not invent facts.
- Start with a concise title.
- Add a short summary when useful.
- Capture key points and action items when present.
- For transcripts, include a Transcript section with a readable transcript.
`.trim()
      }]
    }
  };

  const response = await fetch(buildGeminiGenerateContentURL(GEMINI_MODEL), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY
    },
    body: JSON.stringify(body),
    timeout: 90_000
  });

  if (!response.ok) {
    throw new Error(`Gemini organize failed: ${response.status}`);
  }

  const data = await response.json() as any;
  const finishReason = geminiFinishReason(data);
  if (finishReason && finishReason !== "STOP") {
    return fallbackNote(params.title, trimmed);
  }
  const content = extractGeminiResponseText(data).trim();
  return content || fallbackNote(params.title, trimmed);
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ");
}

function buildGeminiGenerateContentURL(model: string): string {
  const encodedModel = encodeURIComponent(model);
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`;
}

function fallbackNote(title: string, text: string): string {
  const safeTitle = title.trim() || "Imported Link";
  const excerpt = text.trim().slice(0, 4_000);
  return excerpt ? `# ${safeTitle}\n\n${excerpt}` : `# ${safeTitle}`;
}

function normalizedHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

function platformForURL(rawURL: string, host: string): { id: string; displayName: string } {
  if (isApplePodcastsHost(host) || isPodcastURL(rawURL)) {
    return { id: "podcast", displayName: "Podcast" };
  }
  return platformForHost(host);
}

function platformForHost(host: string): { id: string; displayName: string } {
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return { id: "tiktok", displayName: "TikTok" };
  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return { id: "youtube", displayName: "YouTube" };
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return { id: "instagram", displayName: "Instagram" };
  if (isApplePodcastsHost(host)) return { id: "podcast", displayName: "Podcast" };
  return { id: "web", displayName: host || "Web Link" };
}

function firstMatch(source: string, regex: RegExp): string {
  return source.match(regex)?.[1]?.trim() ?? "";
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
