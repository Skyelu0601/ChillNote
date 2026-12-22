// Polyfill for Node.js 16 - provides minimal Headers API for jose library
if (typeof globalThis.Headers === 'undefined') {
  // @ts-ignore
  globalThis.Headers = class Headers {
    private headers: Record<string, string> = {};
    constructor(init?: Record<string, string>) {
      if (init) {
        Object.entries(init).forEach(([key, value]) => {
          this.headers[key.toLowerCase()] = value;
        });
      }
    }
    get(name: string): string | null {
      return this.headers[name.toLowerCase()] || null;
    }
    set(name: string, value: string): void {
      this.headers[name.toLowerCase()] = value;
    }
    has(name: string): boolean {
      return name.toLowerCase() in this.headers;
    }
    delete(name: string): void {
      delete this.headers[name.toLowerCase()];
    }
    *entries(): IterableIterator<[string, string]> {
      for (const [key, value] of Object.entries(this.headers)) {
        yield [key, value];
      }
    }
    *keys(): IterableIterator<string> {
      for (const key of Object.keys(this.headers)) {
        yield key;
      }
    }
    *values(): IterableIterator<string> {
      for (const value of Object.values(this.headers)) {
        yield value;
      }
    }
    forEach(callback: (value: string, key: string, parent: any) => void): void {
      for (const [key, value] of Object.entries(this.headers)) {
        callback(value, key, this);
      }
    }
  };
}

import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");

import "dotenv/config";
import { registerAppNotificationRoutes } from "./appNotifications.js";
import express from "express";
import { audioKey, voiceReceipts, type Claim } from "./voiceReceipts.js";
import compression from "compression";
import cors from "cors";
import { z } from "zod";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "crypto";
import { importPKCS8, SignJWT } from "jose";
import { applySync } from "./sync.js";
import {
  acquireUserSyncTransactionLock,
  getChangesSinceCursor,
  getLatestSyncLogId,
  hasActiveProSubscription,
  getEffectiveSubscription,
  upsertUser,
  deleteUser,
  updateCreemSubscriptionStatus
} from "./store.js";
import {
  revenueCatWebhookUserIds,
  canonicalRevenueCatUserId,
  verifyRevenueCatWebhookSignature,
  type RevenueCatCustomerResponse,
  type RevenueCatWebhook
} from "./revenueCat.js";
import {
  DURABLE_MUTATION_PROTOCOL_VERSION,
  AccountDeletedError,
  isAccountDeletedDatabaseError,
  isPrismaUniqueConstraintError,
  SyncOwnershipError,
  SyncReferenceError
} from "./syncPolicy.js";
import { prisma } from "./db.js"; // Import prisma for direct queries in index.ts if needed, though best to abstract
import type { SyncPayload } from "./types.js";
import { supabaseAdmin } from "./supabase.js";
import { createRequireAuth } from "./auth.js";
import { findActiveAuthUser } from "./authSession.js";
import { syncRevenueCatUsers } from "./revenueCatSync.js";
import { registerSubscriptionVerificationRoutes } from "./subscriptionVerification.js";
import { RevenueCatLookupError, subscriptionErrorDetails } from "./subscriptionDiagnostics.js";
import {
  extractGeminiResponseText,
  geminiFinishReason,
  isLikelyMalformedJsonOutput,
  summarizeEmptyGeminiResponse
} from "./geminiResponse.js";
import {
  isSupportedMediaLinkURL,
  isHandledTikTokTranscriptError,
  isTikTokURL,
  transcribeMediaLinkURL,
  transcribeTikTokURL
} from "./tiktokTranscript.js";
import {
  enqueueLinkImportJob,
  LinkImportInsufficientCreditsError,
  makeInitialLinkSource,
  scheduleLinkImportWorker
} from "./linkImportJobs.js";
import { preferredLanguageFromHeader } from "./linkImportLocalization.js";
import {
  deactivatePushDevice,
  registerPushDevice,
  scheduleNotificationWorker
} from "./pushNotifications.js";
import { pushDeviceDeleteSchema, pushDeviceSchema } from "./pushDeviceSchemas.js";
import { handleAccountDeletion } from "./accountDeletion.js";
import { createAccountAppleRevoker } from "./appleAuthRevocation.js";
import {
  GooglePlayPublisherError,
  verifyGooglePlayPurchase
} from "./googlePlayBilling.js";
import {
  createGooglePlayPublisher,
  createPrismaGooglePlayBillingStore,
  scheduleGooglePlayBillingWorker
} from "./googlePlayBillingRuntime.js";
import {
  getWeeklyTopicDashboard,
  getWeeklyTopicReport,
  listWeeklyTopicReports,
  markWeeklyTopicReportRead,
  regenerateWeeklyTopicReport,
  updateWeeklyTopicSettings,
  weeklyTopicSettingsInputSchema
} from "./weeklyTopics.js";
import { meteredFetch as fetch, withAIUsage } from "./aiUsage.js";
import { createFreeToolsRouter } from "./freeTools.js";
import { registerNoteChat } from "./noteChat.js";
import {
  positiveIntegerFromEnv,
  resolveCreditCosts,
  type CreditFeature
} from "./creditPolicy.js";
import { legacyContextGuard } from "./legacyChatContext.js";
import { registerChillo } from "./chillo.js";
import {
  registerFollowedChannelRoutes,
  scheduleFollowedChannelsWorker
} from "./followedChannels.js";
import {
  handleRevenueCatEmailLifecycle,
  registerEmailRoutes,
  scheduleEmailWorker,
  subscriptionReminderEmailConfigured
} from "./email.js";
import { registerSesEventRoute } from "./sesEvents.js";
import { assertSafePublicURL } from "./safeHttp.js";
import {
  createUserAIConcurrencyLimiter,
  createUserSlidingWindowLimiter
} from "./aiGuard.js";

const app = express();
app.disable("x-powered-by");
app.use("/free-tools", express.json({ limit: "8kb" }), createFreeToolsRouter());
app.use(compression());
app.use(cors());

const defaultJsonParser = express.json({ limit: process.env.DEFAULT_JSON_LIMIT ?? "1mb" });
const syncJsonParser = express.json({ limit: process.env.SYNC_JSON_LIMIT ?? "10mb" });
const defaultFormParser = express.urlencoded({
  limit: process.env.DEFAULT_FORM_LIMIT ?? "1mb",
  extended: true
});
const aiJsonParser = express.json({ limit: process.env.AI_JSON_LIMIT ?? "150mb" });
const mediaLinkJsonParser = express.json({ limit: process.env.MEDIA_LINK_JSON_LIMIT ?? "16kb" });

function normalizedRequestPath(rawPath: string): string {
  const trimmed = rawPath.replace(/\/+$/, "");
  return trimmed || "/";
}

function usesRouteSpecificBodyParser(rawPath: string): boolean {
  const path = normalizedRequestPath(rawPath);
  return (
    path === "/sync"
    || path.startsWith("/ai/")
    || path === "/webhooks/creem"
    || path === "/webhooks/revenuecat"
    || path === "/webhooks/ses"
  );
}

app.use((req, res, next) => {
  if (usesRouteSpecificBodyParser(req.path)) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

app.use((req, res, next) => {
  if (usesRouteSpecificBodyParser(req.path)) {
    next();
    return;
  }
  defaultFormParser(req, res, next);
});

const PORT = Number(process.env.PORT ?? 4000);
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || "";
const CREEM_API_KEY = process.env.CREEM_API_KEY?.trim() || "";
const CREEM_WEBHOOK_SECRET = process.env.CREEM_WEBHOOK_SECRET?.trim() || "";
const CREEM_API_BASE_URL = process.env.CREEM_API_BASE_URL?.trim()
  || (process.env.CREEM_TEST_MODE === "true" ? "https://test-api.creem.io" : "https://api.creem.io");
const CREEM_MONTHLY_PRODUCT_ID = process.env.CREEM_MONTHLY_PRODUCT_ID?.trim() || "";
const CREEM_YEARLY_PRODUCT_ID = process.env.CREEM_YEARLY_PRODUCT_ID?.trim() || "";
const REVENUECAT_API_KEY = process.env.REVENUECAT_API_KEY?.trim() || "";
const REVENUECAT_ENTITLEMENT_ID = process.env.REVENUECAT_ENTITLEMENT_ID?.trim() || "pro";
const REVENUECAT_WEBHOOK_AUTHORIZATION = process.env.REVENUECAT_WEBHOOK_AUTHORIZATION?.trim() || "";
const REVENUECAT_WEBHOOK_HMAC_SECRET = process.env.REVENUECAT_WEBHOOK_HMAC_SECRET?.trim() || "";
const REVENUECAT_ALLOWED_APP_IDS = new Set(
  (process.env.REVENUECAT_ALLOWED_APP_IDS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
);
const WEB_APP_BASE_URL = process.env.WEB_APP_BASE_URL?.trim() || "https://www.chillnoteai.com";
const GOOGLE_PLAY_PACKAGE_NAME = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || "com.sponteoai.chillscript";
const GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?.trim() || "";
const GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY = (process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
const GOOGLE_PLAY_PRODUCT_IDS = new Set([
  "com.chillnote.pro.weekly",
  "com.chillnote.pro.yearly",
  // Keep verifying renewals/restores for customers on the retired monthly plan.
  "com.chillnote.pro.monthly"
]);

let googlePlayAccessTokenCache: { token: string; expiresAt: number } | null = null;

async function googlePlayAccessToken(forceRefresh = false): Promise<string> {
  if (forceRefresh) googlePlayAccessTokenCache = null;
  const now = Date.now();
  if (googlePlayAccessTokenCache && googlePlayAccessTokenCache.expiresAt > now + 60_000) {
    return googlePlayAccessTokenCache.token;
  }
  if (!GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL || !GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw new GooglePlayPublisherError("PUBLISHER_AUTH", false);
  }
  let privateKey;
  try {
    privateKey = await importPKCS8(GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY, "RS256");
  } catch {
    throw new GooglePlayPublisherError("PUBLISHER_AUTH", false);
  }
  const issuedAt = Math.floor(now / 1000);
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/androidpublisher"
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 3600)
    .sign(privateKey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      }).toString(),
      signal: controller.signal
    });
  } catch (error) {
    throw new GooglePlayPublisherError(
      error instanceof Error && error.name === "AbortError" ? "TIMEOUT" : "NETWORK",
      true
    );
  } finally {
    clearTimeout(timeout);
  }
  const body = await response.json() as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !body.access_token) {
    if (response.status === 429 || response.status >= 500) {
      throw new GooglePlayPublisherError(
        response.status === 429 ? "RATE_LIMITED" : "PUBLISHER_UNAVAILABLE",
        true,
        response.status
      );
    }
    throw new GooglePlayPublisherError("PUBLISHER_AUTH", false, response.status);
  }
  googlePlayAccessTokenCache = {
    token: body.access_token,
    expiresAt: now + (body.expires_in ?? 3600) * 1000
  };
  return body.access_token;
}

function googlePlayAccountId(userId: string): string {
  return createHash("sha256").update(userId).digest("hex");
}

const googlePlayBillingDependencies = {
  publisher: createGooglePlayPublisher({
    packageName: GOOGLE_PLAY_PACKAGE_NAME,
    getAccessToken: googlePlayAccessToken,
    fetchImpl: fetch as unknown as typeof globalThis.fetch
  }),
  store: createPrismaGooglePlayBillingStore(),
  packageName: GOOGLE_PLAY_PACKAGE_NAME,
  accountIdForUser: googlePlayAccountId,
  onEntitlementChanged: invalidateUserTierCache
};

function buildGeminiGenerateContentURL(model: string): string {
  const encodedModel = encodeURIComponent(model);
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`;
}

const isoDateString = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: "Invalid date" });

const noteSchema = z.object({
  id: z.string().min(1),
  content: z.string(),
  createdAt: isoDateString,
  updatedAt: isoDateString.nullish().transform((value) => value ?? undefined),
  deletedAt: isoDateString.nullish(),
  pinnedAt: isoDateString.nullish(),
  tagIds: z.array(z.string().min(1)).nullish(),
  version: z.number().int().nullish().transform((value) => value ?? undefined),
  baseVersion: z.number().int().nullish().transform((value) => value ?? undefined),
  clientUpdatedAt: isoDateString.nullish(),
  lastModifiedByDeviceId: z.string().nullish(),
  mutationId: z.string().min(1).max(128).nullish(),
  previousMutationId: z.string().min(1).max(128).nullish(),
  sourceURL: z.string().nullish(),
  sourceTitle: z.string().nullish(),
  sourcePlatformID: z.string().nullish(),
  sourcePlatformName: z.string().nullish(),
  sourceHost: z.string().nullish(),
  sourceAuthorName: z.string().nullish(),
  sourceAuthorHandle: z.string().nullish(),
  sourceCapturedAt: isoDateString.nullish(),
  section: z.enum(["inbox", "drafts", "published"]).nullish(),
  importStatus: z.enum(["queued", "processing", "completed", "failed"]).nullish(),
  importJobId: z.string().nullish(),
  importErrorCode: z.string().nullish(),
  importStartedAt: isoDateString.nullish(),
  importCompletedAt: isoDateString.nullish()
});

const syncSchema = z.object({
  protocolVersion: z.number().int().nonnegative().nullish().transform((value) => value ?? undefined),
  cursor: z.string().nullish(),
  deviceId: z.string().nullish(),
  notes: z.array(noteSchema),
  tags: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      colorHex: z.string().min(1),
      createdAt: isoDateString,
      updatedAt: isoDateString.nullish().transform((value) => value ?? undefined),
      lastUsedAt: isoDateString.nullish(),
      sortOrder: z.number(),
      parentId: z.string().nullish(),
      deletedAt: isoDateString.nullish(),
      version: z.number().int().nullish().transform((value) => value ?? undefined),
      baseVersion: z.number().int().nullish().transform((value) => value ?? undefined),
      clientUpdatedAt: isoDateString.nullish(),
      lastModifiedByDeviceId: z.string().nullish(),
      mutationId: z.string().min(1).max(128).nullish(),
      previousMutationId: z.string().min(1).max(128).nullish()
    })
  ).optional(),
  hardDeletedNoteIds: z.array(z.string().min(1)).nullish(),
  hardDeletedTagIds: z.array(z.string().min(1)).nullish(),
  preferences: z.record(z.string(), z.string()).nullish().transform((value) => value ?? undefined)
}).superRefine((payload, context) => {
  if ((payload.protocolVersion ?? 0) < DURABLE_MUTATION_PROTOCOL_VERSION) return;
  payload.notes.forEach((note, index) => {
    if (!note.mutationId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["notes", index, "mutationId"],
        message: "protocol v4 requires mutationId"
      });
    }
  });
  (payload.tags ?? []).forEach((tag, index) => {
    if (!tag.mutationId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tags", index, "mutationId"],
        message: "protocol v4 requires mutationId"
      });
    }
  });
});

const linkImportJobSchema = z.object({
  noteId: z.string().min(1),
  url: z.string().url(),
  placeholderContent: z.string().min(1).max(10_000),
  source: z.object({
    url: z.string().url(),
    title: z.string().min(1),
    platformID: z.string().min(1),
    platformName: z.string().min(1),
    host: z.string(),
    authorName: z.string().nullish(),
    authorHandle: z.string().nullish()
  }).optional(),
  section: z.enum(["inbox", "drafts", "published"]).nullish(),
  contentLocale: z.string().trim().min(1).max(64).optional(),
  mediaLinkSections: z.object({
    showDescription: z.boolean(),
    showAuthor: z.boolean(),
    showHook: z.boolean(),
    showTranscript: z.boolean()
  }).optional()
});

const authenticate = createRequireAuth({
  issuer: `${process.env.SUPABASE_URL!.replace(/\/$/, "")}/auth/v1`,
  getClaims: token => supabaseAdmin.auth.getClaims(token),
  findActiveUser: (userId, sessionId) => findActiveAuthUser(prisma, userId, sessionId),
  onRejected: (reason, path, error) => {
    if (!["/subscription/status", "/subscription/verify", "/subscription/revenuecat/sync",
      "/subscription/google/verify", "/notifications"].includes(path)) return;
    console.warn(JSON.stringify({ event: "subscription_auth_rejected", path, reason,
      ...subscriptionErrorDetails(error) }));
  },
  onError: error => console.error("Auth verification failed:", {
    name: error instanceof Error ? error.name : "UnknownError",
    code: typeof error === "object" && error !== null && "code" in error ? error.code : undefined
  })
});

const requireAuth: express.RequestHandler = (req, res, next) => {
  void authenticate(req, res, error => {
    if (error) { next(error); return; }
    const usageType = isCreditFeature(req.body?.usageType) ? req.body.usageType : undefined;
    withAIUsage({ userId: req.userId, requestId: randomUUID(), feature: usageType ?? req.path }, next);
  });
};

const tagAIUsageFeature: express.RequestHandler = (req, _res, next) => {
  const usageType = isCreditFeature(req.body?.usageType) ? req.body.usageType : undefined;
  if (usageType) {
    withAIUsage({ feature: usageType }, next);
    return;
  }
  next();
};

const aiConcurrencyLimiter = createUserAIConcurrencyLimiter();
const aiRateLimiter = createUserSlidingWindowLimiter();

const AI_MAX_CONCURRENT_PER_USER = Math.max(1, Number(process.env.AI_MAX_CONCURRENT_PER_USER ?? 3) || 3);
const AI_MEDIA_LINK_MAX_CONCURRENT_PER_USER = Math.max(1, Number(process.env.AI_MEDIA_LINK_MAX_CONCURRENT_PER_USER ?? 1) || 1);
const AI_RATE_LIMIT_WINDOW_MS = 60_000;
const AI_RATE_LIMIT_FREE_PER_MIN = Math.max(1, Number(process.env.AI_RATE_LIMIT_FREE_PER_MIN ?? 30) || 30);
const AI_RATE_LIMIT_PRO_PER_MIN = Math.max(1, Number(process.env.AI_RATE_LIMIT_PRO_PER_MIN ?? 60) || 60);
const AI_MEDIA_LINK_WINDOW_MS = 10 * 60_000;
const AI_MEDIA_LINK_FREE_MAX_PER_10M = Math.max(1, Number(process.env.AI_MEDIA_LINK_FREE_MAX_PER_10M ?? 10) || 10);
const AI_MEDIA_LINK_PRO_MAX_PER_10M = Math.max(1, Number(process.env.AI_MEDIA_LINK_PRO_MAX_PER_10M ?? 40) || 40);
const AI_MEDIA_LINK_FREE_MAX_FAILURES_PER_10M = Math.max(1, Number(process.env.AI_MEDIA_LINK_FREE_MAX_FAILURES_PER_10M ?? 5) || 5);
const VOICE_TIMEOUT_MS = positiveIntegerFromEnv("VOICE_NOTE_TIMEOUT_MS", 180000);
const GEMINI_TIMEOUT_MS = Math.max(15_000, Number(process.env.GEMINI_TIMEOUT_MS ?? 120_000) || 120_000);

const geminiRequestSchema = z.object({
  prompt: z.string().min(1),
  systemPrompt: z.string().nullish(),
  audioBase64: z.string().nullish(),
  imageBase64: z.string().nullish(),
  mimeType: z.string().max(128).nullish(),
  imageMimeType: z.string().max(128).nullish(),
  jsonMode: z.boolean().optional(),
  usageType: z.string().max(64).nullish(),
  countUsage: z.boolean().optional()
});

async function refundCreditsForUser(userId: string, feature: CreditFeature): Promise<void> {
  const cost = CREDIT_COSTS[feature];
  try {
    await prisma.$executeRaw`
      UPDATE "UserCredits"
      SET "balance" = "balance" + ${cost}, "updatedAt" = NOW()
      WHERE "userId" = ${userId}
    `;
    console.log(`↩️ Credit refunded: user=${userId} feature=${feature} cost=${cost}`);
  } catch (error) {
    console.error("❌ Failed to refund credits:", { userId, feature, error });
  }
}

type UserTier = "free" | "pro";

const userTierCache = new Map<string, { tier: UserTier; expiresAt: number }>();
const USER_TIER_CACHE_TTL_MS = Number(process.env.AI_TIER_CACHE_TTL_MS ?? 60 * 1000);
const MAX_USER_TIER_CACHE_ENTRIES = 10_000;

async function resolveUserTier(userId?: string): Promise<UserTier> {
  if (!userId) return "free";

  const now = Date.now();
  const cached = userTierCache.get(userId);
  // Pro authorization must observe revocations committed by other processes.
  // Only cache the restrictive free tier; never authorize from a stale Pro cache.
  if (cached?.tier === "free" && cached.expiresAt > now) {
    return cached.tier;
  }

  const tier = (await getEffectiveSubscription(userId, new Date(now), REVENUECAT_ENTITLEMENT_ID)).tier;

  if (tier === "free") {
    userTierCache.delete(userId);
    userTierCache.set(userId, {
      tier,
      expiresAt: now + Math.max(1_000, USER_TIER_CACHE_TTL_MS)
    });
    if (userTierCache.size > MAX_USER_TIER_CACHE_ENTRIES) {
      const oldestKey = userTierCache.keys().next().value;
      if (oldestKey !== undefined) userTierCache.delete(oldestKey);
    }
  } else {
    userTierCache.delete(userId);
  }
  return tier;
}

function invalidateUserTierCache(userId: string): void {
  userTierCache.delete(userId);
}

const creemCheckoutSchema = z.object({
  plan: z.enum(["monthly", "yearly"]).default("monthly")
});

function verifyCreemSignature(payload: string, signature: string | string[] | undefined): boolean {
  if (!CREEM_WEBHOOK_SECRET || !signature || Array.isArray(signature)) {
    return false;
  }

  const computed = createHmac("sha256", CREEM_WEBHOOK_SECRET)
    .update(payload)
    .digest("hex");

  const received = signature.includes("=") ? signature.split("=").pop() ?? "" : signature;
  const computedBuffer = Buffer.from(computed, "hex");
  const receivedBuffer = Buffer.from(received, "hex");
  return computedBuffer.length === receivedBuffer.length
    && timingSafeEqual(computedBuffer, receivedBuffer);
}

function constantTimeStringEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

async function fetchRevenueCatCustomer(appUserId: string): Promise<RevenueCatCustomerResponse> {
  if (!REVENUECAT_API_KEY) throw new RevenueCatLookupError("not_configured");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`,
      {
        headers: {
          Authorization: `Bearer ${REVENUECAT_API_KEY}`,
          Accept: "application/json"
        },
        signal: controller.signal
      }
    );
    if (!response.ok) {
      throw new RevenueCatLookupError("http", response.status);
    }
    return await response.json() as RevenueCatCustomerResponse;
  } finally {
    clearTimeout(timeout);
  }
}

async function syncRevenueCatEntitlement(userId: string, lastEventId: string | null = null) {
  const snapshots = await syncRevenueCatUsers({
    userIds: [userId], entitlementId: REVENUECAT_ENTITLEMENT_ID, lastEventId,
    database: prisma, fetchCustomer: fetchRevenueCatCustomer,
    invalidate: invalidateUserTierCache
  });
  return snapshots.get(canonicalRevenueCatUserId(userId))!;
}

function creemProductIdForPlan(plan: "monthly" | "yearly"): string {
  return plan === "yearly" ? CREEM_YEARLY_PRODUCT_ID : CREEM_MONTHLY_PRODUCT_ID;
}

function creemSubscriptionExpiry(object: any): Date | null {
  const raw =
    object?.current_period_end_date
    ?? object?.current_period_end
    ?? object?.period_end_date
    ?? object?.subscription?.current_period_end_date
    ?? object?.subscription?.current_period_end
    ?? null;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function creemMetadata(object: any): Record<string, unknown> {
  return object?.metadata ?? object?.subscription?.metadata ?? object?.checkout?.metadata ?? {};
}

function creemCustomerId(object: any): string | null {
  return object?.customer?.id ?? object?.customer_id ?? object?.subscription?.customer?.id ?? null;
}

function creemSubscriptionId(object: any): string | null {
  return object?.subscription?.id ?? object?.subscription_id ?? object?.id ?? null;
}

type CreditConsumeResult = {
  allowed: boolean;
  balance: number | null;
  tier: UserTier;
  cost: number;
};

// Keep initial free balance at 50 while making each action cheaper so users
// can finish multiple full workflows without requiring a client update.
const CREDIT_COSTS: Record<CreditFeature, number> = resolveCreditCosts();

const INITIAL_CREDITS = positiveIntegerFromEnv("INITIAL_FREE_CREDITS", 50);

const receipts = voiceReceipts(prisma, INITIAL_CREDITS, CREDIT_COSTS.voice, process.env.SUPABASE_SERVICE_ROLE_KEY!);
setInterval(() => void receipts.prune().catch(() => console.error("Receipt cleanup failed")), 3600000).unref();

async function reserveVoice(userId: string): Promise<CreditConsumeResult> {
  const tier = (await getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID)).tier;
  const cost = CREDIT_COSTS.voice;
  if (tier === "pro") return { tier, cost, balance: null, allowed: true };
  await upsertUser(userId);
  return { tier, cost, ...await receipts.reserve(userId) };
}

async function startReceipt(userId: string, key: string, field: "content" | "text", res: express.Response) {
  const result = await receipts.claim(userId, key, field === "text" ? VOICE_TIMEOUT_MS : GEMINI_TIMEOUT_MS);
  switch (result.kind) {
    case "run": return result.claim;
    case "missing": return null;
    case "replay": res.json({ [field]: result.text }); break;
    case "busy": res.setHeader("Retry-After", "3"); res.status(429).json({ error: "Too many concurrent AI requests. Please wait a moment and try again." }); break;
    case "expired": res.status(409).json({ error: "VOICE_ALREADY_PROCESSED" }); break;
    case "denied": res.status(402).json({ error: "Insufficient credits", feature: "voice", tier: "free",
      balance: result.balance, cost: CREDIT_COSTS.voice }); break;
  }
  return undefined;
}

const creditFeatureSchema = z.object({
  feature: z.enum(["voice", "agent_recipe", "chat", "import"])
});

function isCreditFeature(value: unknown): value is CreditFeature {
  return typeof value === "string" && Object.hasOwn(CREDIT_COSTS, value);
}

async function getOrCreateCredits(userId: string): Promise<{ balance: number }> {
  return prisma.userCredits.upsert({
    where: { userId }, update: {},
    create: { userId, balance: INITIAL_CREDITS, initialGrantAmount: INITIAL_CREDITS }
  });
}

async function consumeCreditsForUser(userId: string, feature: CreditFeature): Promise<CreditConsumeResult> {
  const cost = CREDIT_COSTS[feature];
  const tier = await resolveUserTier(userId);
  if (tier === "pro") {
    return { allowed: true, balance: null, tier, cost };
  }

  await upsertUser(userId);

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "UserCredits" ("userId", "balance", "initialGrantAmount", "createdAt", "updatedAt")
      VALUES (${userId}, ${INITIAL_CREDITS}, ${INITIAL_CREDITS}, NOW(), NOW())
      ON CONFLICT ("userId") DO NOTHING
    `;

    const rows = await tx.$queryRaw<Array<{ balance: number }>>`
      SELECT "balance" FROM "UserCredits" WHERE "userId" = ${userId} LIMIT 1
    `;
    const balance = Number(rows[0]?.balance ?? 0);

    if (balance < cost) {
      return { allowed: false, balance };
    }

    const updated = await tx.$queryRaw<Array<{ balance: number }>>`
      UPDATE "UserCredits"
      SET "balance" = "balance" - ${cost}, "updatedAt" = NOW()
      WHERE "userId" = ${userId} AND "balance" >= ${cost}
      RETURNING "balance"
    `;

    if (!updated.length) {
      const current = await tx.$queryRaw<Array<{ balance: number }>>`
        SELECT "balance" FROM "UserCredits" WHERE "userId" = ${userId} LIMIT 1
      `;
      return { allowed: false, balance: Number(current[0]?.balance ?? 0) };
    }

    const newBalance = Number(updated[0].balance);
    console.log(
      `💳 Credit consumed: user=${userId} feature=${feature} cost=${cost} balance=${balance}->${newBalance}`
    );
    return { allowed: true, balance: newBalance };
  });

  return { ...result, tier, cost };
}

async function checkCreditsForUser(userId: string, feature: CreditFeature): Promise<CreditConsumeResult> {
  const cost = CREDIT_COSTS[feature];
  const tier = await resolveUserTier(userId);
  if (tier === "pro") {
    return { allowed: true, balance: null, tier, cost };
  }

  await upsertUser(userId);
  const record = await getOrCreateCredits(userId);
  return {
    allowed: record.balance >= cost,
    balance: record.balance,
    tier,
    cost
  };
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/version", (_req, res) => {
  res.json({ version: "1.1.4", updated: new Date().toISOString() });
});

app.post("/billing/creem/checkout", requireAuth, async (req, res) => {
  if (!CREEM_API_KEY) {
    res.status(500).json({ error: "CREEM_API_KEY is not configured" });
    return;
  }

  const parsed = creemCheckoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }

  const productId = creemProductIdForPlan(parsed.data.plan);
  if (!productId) {
    res.status(500).json({ error: "Creem product ID is not configured" });
    return;
  }

  const userId = req.userId as string;
  const successUrl = `${WEB_APP_BASE_URL.replace(/\/$/, "")}/app?checkout=success`;

  try {
    await upsertUser(userId);
    const response = await fetch(`${CREEM_API_BASE_URL.replace(/\/$/, "")}/v1/checkouts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": CREEM_API_KEY
      },
      body: JSON.stringify({
        product_id: productId,
        request_id: `chillnote-${userId}-${randomUUID()}`,
        units: 1,
        success_url: successUrl,
        customer: req.userEmail ? { email: req.userEmail } : undefined,
        metadata: {
          userId,
          plan: parsed.data.plan,
          provider: "creem"
        }
      })
    });

    const body = await response.json().catch(() => ({})) as any;
    if (!response.ok) {
      console.error("❌ Creem checkout failed:", body);
      res.status(response.status).json({ error: "Creem checkout failed" });
      return;
    }

    res.json({
      checkoutUrl: body.checkout_url ?? body.checkoutUrl,
      checkoutId: body.id ?? null
    });
  } catch (error) {
    console.error("❌ Creem Checkout Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/webhooks/creem", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  const signature = req.headers["creem-signature"];

  if (!verifyCreemSignature(rawBody, signature)) {
    res.status(401).json({ error: "Invalid signature" });
    return;
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ error: "Invalid JSON" });
    return;
  }

  const eventType = event.eventType ?? event.type;
  const object = event.object ?? event.data?.object ?? event.data ?? {};
  const metadata = creemMetadata(object);
  const userId = typeof metadata.userId === "string"
    ? metadata.userId
    : typeof metadata.referenceId === "string"
      ? metadata.referenceId
      : null;

  if (!userId) {
    console.warn("⚠️ Creem webhook missing userId metadata:", eventType);
    res.json({ received: true, ignored: true });
    return;
  }

  try {
    await upsertUser(userId);

    if (["subscription.active", "subscription.trialing", "subscription.paid", "checkout.completed"].includes(eventType)) {
      await updateCreemSubscriptionStatus({
        userId,
        tier: "pro",
        expiresAt: creemSubscriptionExpiry(object),
        customerId: creemCustomerId(object),
        subscriptionId: creemSubscriptionId(object)
      });
      invalidateUserTierCache(userId);
    } else if (["subscription.canceled", "subscription.expired"].includes(eventType)) {
      await updateCreemSubscriptionStatus({
        userId,
        tier: "free",
        expiresAt: creemSubscriptionExpiry(object),
        customerId: creemCustomerId(object),
        subscriptionId: creemSubscriptionId(object)
      });
      invalidateUserTierCache(userId);
    }

    res.json({ received: true });
  } catch (error) {
    console.error("❌ Creem Webhook Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/webhooks/revenuecat", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!REVENUECAT_WEBHOOK_AUTHORIZATION) {
    res.status(503).json({ error: "RevenueCat webhook authorization is not configured" });
    return;
  }
  const authorization = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  if (!constantTimeStringEqual(authorization, REVENUECAT_WEBHOOK_AUTHORIZATION)) {
    res.status(401).json({ error: "Invalid authorization" });
    return;
  }
  if (REVENUECAT_WEBHOOK_HMAC_SECRET && !verifyRevenueCatWebhookSignature(
    rawBody,
    req.headers["x-revenuecat-webhook-signature"],
    REVENUECAT_WEBHOOK_HMAC_SECRET
  )) {
    res.status(401).json({ error: "Invalid signature" });
    return;
  }

  let webhook: RevenueCatWebhook;
  try {
    webhook = JSON.parse(rawBody) as RevenueCatWebhook;
  } catch {
    res.status(400).json({ error: "Invalid JSON" });
    return;
  }
  const event = webhook.event;
  if (
    webhook.api_version !== "1.0" ||
    !event ||
    typeof event.id !== "string" ||
    typeof event.type !== "string" ||
    !Number.isFinite(event.event_timestamp_ms)
  ) {
    res.status(400).json({ error: "Invalid RevenueCat webhook" });
    return;
  }
  if (REVENUECAT_ALLOWED_APP_IDS.size > 0 && event.app_id && !REVENUECAT_ALLOWED_APP_IDS.has(event.app_id)) {
    res.status(403).json({ error: "Unexpected RevenueCat app" });
    return;
  }

  try {
    const existing = await prisma.revenueCatWebhookEvent.findUnique({ where: { id: event.id } });
    if (existing) {
      res.json({ received: true, duplicate: true });
      return;
    }
    if (event.type === "TEST") {
      await prisma.revenueCatWebhookEvent.create({
        data: {
          id: event.id,
          type: event.type,
          appUserId: event.app_user_id ?? null,
          environment: event.environment ?? null,
          eventTimestampAt: new Date(event.event_timestamp_ms)
        }
      });
      res.json({ received: true, test: true });
      return;
    }

    const candidateUserIds = revenueCatWebhookUserIds(event);
    const users = candidateUserIds.length > 0
      ? await prisma.user.findMany({ where: { id: { in: candidateUserIds } }, select: { id: true } })
      : [];
    if (!users.length) {
      console.warn(`RevenueCat webhook has no matching ChillScript user: event=${event.id}`);
      res.json({ received: true, ignored: true });
      return;
    }

    await syncRevenueCatUsers({
      userIds: users.map((user) => user.id), entitlementId: REVENUECAT_ENTITLEMENT_ID,
      lastEventId: event.id, database: prisma, fetchCustomer: fetchRevenueCatCustomer,
      invalidate: invalidateUserTierCache
    });
    await handleRevenueCatEmailLifecycle(event, users.map((user) => user.id));
    await prisma.revenueCatWebhookEvent.create({
      data: {
        id: event.id,
        type: event.type,
        appUserId: event.app_user_id ? canonicalRevenueCatUserId(event.app_user_id) : users[0].id,
        environment: event.environment ?? null,
        eventTimestampAt: new Date(event.event_timestamp_ms)
      }
    });
    res.json({ received: true });
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      try {
        const processed = await prisma.revenueCatWebhookEvent.findUnique({ where: { id: event.id } });
        if (processed) {
          res.json({ received: true, duplicate: true });
          return;
        }
      } catch (lookupError) {
        console.error(
          "RevenueCat webhook duplicate check failed:",
          lookupError instanceof Error ? lookupError.message : "UnknownError"
        );
      }
    }
    console.error("RevenueCat webhook processing failed:", error instanceof Error ? error.message : "UnknownError");
    res.status(503).json({ error: "RevenueCat webhook processing unavailable" });
  }
});

// Waitlist Signup
const waitlistSchema = z.object({
  email: z.string().email(),
  source: z.string().optional()
});

app.post("/waitlist", async (req, res) => {
  const parsed = waitlistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid email address." });
    return;
  }

  const { email, source } = parsed.data;

  try {
    const existing = await prisma.waitlist.findUnique({
      where: { email }
    });

    if (existing) {
      res.json({ success: true, alreadyExists: true });
      return;
    }

    await prisma.waitlist.create({
      data: {
        email,
        source: source || "website"
      }
    });

    console.log(`✨ New Waitlist Signup: ${email} (${source || "website"})`);
    res.json({ success: true });
  } catch (error) {
    console.error("❌ Waitlist Signup Error:", error);
    res.status(500).json({ error: "Failed to join waitlist. Please try again later." });
  }
});

// Delete Account: Revokes Sign in with Apple (when provided), then deletes from public DB and Supabase Auth.
app.delete("/auth/account", requireAuth, (req, res) => handleAccountDeletion(req, res, {
  revokeAppleAuthorization: createAccountAppleRevoker(
    userId => supabaseAdmin.auth.admin.getUserById(userId)
  ),
  deleteBusinessData: deleteUser,
  deleteAuthUser: (userId) => supabaseAdmin.auth.admin.deleteUser(userId),
  onBusinessDataDeleted: invalidateUserTierCache
}));

app.post("/sync", requireAuth, syncJsonParser, async (req, res) => {
  const parsed = syncSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }

  const userId = req.userId as string;
  const cursor = typeof parsed.data.cursor === "string" ? parsed.data.cursor : undefined;

  const incoming = parsed.data as SyncPayload;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      // Serialize sync batches for one account. READ COMMITTED is intentional:
      // a request waiting for the advisory lock must see the previous holder's
      // committed writes in the statements that follow this lock acquisition.
      await acquireUserSyncTransactionLock(userId, transaction);
      await upsertUser(userId, transaction);

      // Validate every client's cursor against this user's checkpoint before
      // this request appends its own logs; otherwise an old global/future cursor
      // could be made to look valid and permanently skip account history.
      const maximumAcceptedCursor = await getLatestSyncLogId(userId, transaction);
      const applied = await applySync(incoming, userId, transaction);
      const downloaded = await getChangesSinceCursor(userId, cursor, transaction, {
        protocolVersion: incoming.protocolVersion,
        maximumAcceptedCursor,
        forcedNoteIds: applied.forcedNoteIds,
        forcedTagIds: applied.forcedTagIds,
        forcedHardDeletedNoteIds: applied.forcedHardDeletedNoteIds,
        forcedHardDeletedTagIds: applied.forcedHardDeletedTagIds
      });
      return {
        ...downloaded,
        conflicts: applied.conflicts,
        forcedNoteIds: applied.forcedNoteIds,
        forcedTagIds: applied.forcedTagIds
      };
    }, {
      maxWait: 10_000,
      timeout: 30_000
    });

    res.json({
      cursor: result.cursor,
      changes: result.changes,
      conflicts: result.conflicts,
      forcedNoteIds: result.forcedNoteIds,
      forcedTagIds: result.forcedTagIds,
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    if (error instanceof AccountDeletedError || isAccountDeletedDatabaseError(error)) {
      res.status(410).json({ error: "sync.account_deleted" });
      return;
    }
    if (error instanceof SyncOwnershipError || isPrismaUniqueConstraintError(error)) {
      res.status(409).json({
        error: error instanceof SyncOwnershipError ? error.message : "sync.identity_unavailable"
      });
      return;
    }
    if (error instanceof SyncReferenceError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error("Sync transaction failed:", error);
    res.status(500).json({ error: "sync.failed" });
  }
});

app.post("/link-import-jobs", requireAuth, async (req, res) => {
  const parsed = linkImportJobSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }

  try {
    assertSafePublicURL(parsed.data.url);
    if (parsed.data.source?.url) {
      assertSafePublicURL(parsed.data.source.url);
    }
  } catch {
    res.status(400).json({ error: "Unsupported or unsafe URL" });
    return;
  }

  const userId = req.userId as string;

  try {
    const source = parsed.data.source ?? makeInitialLinkSource(parsed.data.url);
    const tier = await resolveUserTier(userId);
    const job = await enqueueLinkImportJob({
      userId,
      noteId: parsed.data.noteId,
      url: parsed.data.url,
      placeholderContent: parsed.data.placeholderContent,
      source,
      section: parsed.data.section,
      contentLocale: parsed.data.contentLocale
        ?? preferredLanguageFromHeader(req.headers["accept-language"]),
      mediaLinkSections: parsed.data.mediaLinkSections,
      creditAuthorization: {
        tier,
        cost: CREDIT_COSTS.import,
        initialCredits: INITIAL_CREDITS
      }
    });
    res.status(202).json(job);
  } catch (error) {
    if (error instanceof AccountDeletedError || isAccountDeletedDatabaseError(error)) {
      res.status(410).json({ error: "sync.account_deleted" });
      return;
    }
    if (error instanceof LinkImportInsufficientCreditsError) {
      res.status(402).json({
        error: "Insufficient credits",
        balance: error.balance,
        cost: error.cost,
        feature: "import"
      });
      return;
    }
    if (error instanceof SyncOwnershipError || isPrismaUniqueConstraintError(error)) {
      res.status(409).json({
        error: error instanceof SyncOwnershipError ? error.message : "sync.identity_unavailable"
      });
      return;
    }
    console.error("❌ Link Import Job Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/push-devices", requireAuth, async (req, res) => {
  const parsed = pushDeviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }

  const userId = req.userId as string;
  try {
    await upsertUser(userId);
    await registerPushDevice({ userId, ...parsed.data });
    res.status(204).send();
  } catch (error) {
    if (error instanceof AccountDeletedError || isAccountDeletedDatabaseError(error)) {
      res.status(410).json({ error: "sync.account_deleted" });
      return;
    }
    console.error("Push device registration failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.delete("/push-devices", requireAuth, async (req, res) => {
  const parsed = pushDeviceDeleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }

  try {
    await deactivatePushDevice(req.userId as string, parsed.data.token);
    res.status(204).send();
  } catch (error) {
    console.error("Push device deactivation failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.get("/weekly-topics/dashboard", requireAuth, async (req, res) => {
  try {
    res.json(await getWeeklyTopicDashboard(req.userId as string));
  } catch (error) {
    console.error("Weekly topics dashboard failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.put("/weekly-topics/settings", requireAuth, async (req, res) => {
  const parsed = weeklyTopicSettingsInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid payload" });
    return;
  }
  try {
    const userId = req.userId as string;
    await upsertUser(userId);
    if (parsed.data.enabled && !(await hasActiveProSubscription(userId))) {
      res.status(403).json({ error: "Pro subscription required" });
      return;
    }
    res.json(await updateWeeklyTopicSettings(userId, parsed.data));
  } catch (error) {
    console.error("Weekly topics settings update failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.get("/weekly-topics/reports", requireAuth, async (req, res) => {
  const rawLimit = Number(req.query.limit ?? 30);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 30;
  try {
    res.json({ reports: await listWeeklyTopicReports(req.userId as string, limit) });
  } catch (error) {
    console.error("Weekly topics history failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.get("/weekly-topics/reports/:reportId", requireAuth, async (req, res) => {
  try {
    const report = await getWeeklyTopicReport(req.userId as string, req.params.reportId);
    if (!report) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(report);
  } catch (error) {
    console.error("Weekly topics report failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/weekly-topics/reports/:reportId/read", requireAuth, async (req, res) => {
  try {
    await markWeeklyTopicReportRead(req.userId as string, req.params.reportId);
    res.status(204).send();
  } catch (error) {
    console.error("Weekly topics read receipt failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/weekly-topics/reports/:reportId/regenerate", requireAuth, async (req, res) => {
  try {
    const result = await regenerateWeeklyTopicReport(req.userId as string, req.params.reportId);
    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (result.kind === "limit_reached") {
      res.status(409).json({ error: "Regeneration limit reached" });
      return;
    }
    if (result.kind === "not_enough_sources") {
      res.status(409).json({ error: "Not enough source notes" });
      return;
    }
    if (result.kind === "forbidden") {
      res.status(403).json({ error: "Pro subscription required" });
      return;
    }
    res.json(result.report);
  } catch (error) {
    console.error("Weekly topics regeneration failed:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

const voiceNoteSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().optional(),
  locale: z.string().optional(),
  spokenLanguageMode: z.enum(["auto", "prefer"]).optional(),
  spokenLanguageHint: z.string().optional(),
  countUsage: z.boolean().optional()
});

const tiktokTranscriptSchema = z.object({
  url: z.string().url()
});

function extractFirstJSONObjectSnippet(raw: string): string | null {
  const start = raw.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }

    if (ch === "\"") {
      inString = true;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
      continue;
    }
  }
  return null;
}

function tryParseTranscriptText(candidate: string): string | null {
  try {
    const parsed = JSON.parse(candidate);
    if (
      parsed &&
      typeof parsed === "object" &&
      "text" in parsed &&
      typeof (parsed as any).text === "string"
    ) {
      return (parsed as any).text;
    }
  } catch { }
  return null;
}

function extractLooseTextField(raw: string): string | null {
  const match = raw.match(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/s);
  if (!match) return null;

  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return match[1];
  }
}

function parseVoiceNoteModelOutput(raw: string): { text: string; parsed: boolean } {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return { text: "", parsed: true };

  const direct = tryParseTranscriptText(trimmed);
  if (direct != null) return { text: direct.trim(), parsed: true };

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    const fencedParsed = tryParseTranscriptText(fenced[1].trim());
    if (fencedParsed != null) return { text: fencedParsed.trim(), parsed: true };
  }

  const firstJSONObject = extractFirstJSONObjectSnippet(trimmed);
  if (firstJSONObject) {
    const objectParsed = tryParseTranscriptText(firstJSONObject);
    if (objectParsed != null) return { text: objectParsed.trim(), parsed: true };
  }

  const loose = extractLooseTextField(trimmed);
  if (loose != null) return { text: loose.trim(), parsed: true };

  return { text: trimmed, parsed: false };
}

// Voice Note Endpoint: Audio -> Raw transcript only (no intent rewrite)
app.post("/ai/voice-note", requireAuth, aiJsonParser, async (req, res) => {
  if (!GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY is not configured");
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on server" });
    return;
  }

  const userId = req.userId as string;
  const slot = aiConcurrencyLimiter.tryAcquire(userId, "ai_general", AI_MAX_CONCURRENT_PER_USER);
  if (!slot.allowed) {
    res.status(429).json({ error: "Too many concurrent AI requests. Please wait a moment and try again." });
    return;
  }

  let ticket: Claim | null | undefined;
  const restoreChargeOnFailure = async () => {
    if (ticket) await receipts.fail(ticket).catch(() => console.error("Voice receipt release failed"));
    ticket = null;
  };

  try {
    const parsed = voiceNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const { audioBase64, mimeType, locale, spokenLanguageMode, spokenLanguageHint } = parsed.data;
    const tier = (await getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID)).tier;
    const rate = aiRateLimiter.check(
      userId,
      "ai_general",
      tier === "pro" ? AI_RATE_LIMIT_PRO_PER_MIN : AI_RATE_LIMIT_FREE_PER_MIN,
      AI_RATE_LIMIT_WINDOW_MS
    );
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ error: "Too many AI requests. Please try again shortly." });
      return;
    }

    const audioDecodedBytes = Buffer.byteLength(audioBase64, "base64");
    const audioDecodedMb = audioDecodedBytes / 1024 / 1024;

    const maxAudioMb = Number(process.env.MAX_VOICE_NOTE_AUDIO_MB ?? 100);
    if (Number.isFinite(maxAudioMb) && maxAudioMb > 0 && audioDecodedMb > maxAudioMb) {
      console.warn(
        `🗣️ VoiceNote Rejected: audioDecoded=${audioDecodedMb.toFixed(2)}MB > max=${maxAudioMb}MB`
      );
      res.status(413).json({
        error: "Voice note too large",
        details: { maxAudioMb, audioDecodedMb: Number(audioDecodedMb.toFixed(2)) }
      });
      return;
    }

    // Ensure the User row exists so AIUsage metrics always persist cleanly.
    await upsertUser(userId);

    if (tier !== "pro") {
      const key = audioKey(userId, audioBase64);
      if (!key) { res.status(400).json({ error: "Invalid payload" }); return; }
      ticket = await startReceipt(userId, key, "text", res);
      if (!ticket) return;
    }

    const audioBase64Kb = Math.round(audioBase64.length / 1024);
    const audioDecodedKb = Math.round(audioDecodedBytes / 1024);
    console.log(
      `🗣️ VoiceNote Request: audioBase64=${audioBase64Kb}KB, audioDecoded=${audioDecodedKb}KB`
    );

    const url = buildGeminiGenerateContentURL(GEMINI_MODEL);

    const normalizedLanguageHint = spokenLanguageHint?.trim();
    const hasPreferredLanguageHint =
      spokenLanguageMode === "prefer" && !!normalizedLanguageHint;

    const localeConstraint = hasPreferredLanguageHint
      ? `- Preferred primary language hint: "${normalizedLanguageHint}". Treat this as a soft preference only; preserve all spoken languages exactly as heard.`
      : (locale
        ? `- Optional hint: client locale is "${locale}". This may reflect UI/device settings and MAY NOT match spoken language. Use audio content as source of truth.`
        : "- No language hint provided. Infer language from audio only.");

    const systemInstruction = [
      "You are a professional voice transcription assistant. Your ONLY job is to transcribe audio faithfully in the ORIGINAL spoken language.",
      "",
      "STRICT RULES:",
      localeConstraint,
      "- CRITICAL: Keep transcript in the ORIGINAL spoken language(s). Do NOT translate to any other language.",
      "- Preserve multilingual/code-switched speech exactly (for example, mixed Spanish + English).",
      "- Do NOT transliterate or romanize. Keep native script when the speaker uses a native script.",
      "- Transcribe exactly what is said, word for word.",
      "- Keep fillers, repetitions, and self-corrections as spoken.",
      "- Do NOT include timestamps, speaker labels, or line numbers.",
      "- Do NOT summarize, rewrite, polish, or restructure the content.",
      "- Output format: STRICT JSON only, no extra keys.",
      "- JSON schema: {\"text\": string}"
    ].join("\n");

    const userPrompt = [
      "Transcribe the audio verbatim in the original spoken language(s). Do NOT translate. Do NOT include timestamps.",
      hasPreferredLanguageHint
        ? `Primary language is likely ${normalizedLanguageHint}, but keep words from all spoken languages exactly as heard.`
        : undefined,
      "Preserve code-switching and fillers exactly as spoken."
    ].filter(Boolean).join("\n");

    const body: any = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [
        {
          parts: [
            { inlineData: { mimeType: mimeType?.trim() || "audio/wav", data: audioBase64 } },
            { text: userPrompt }
          ]
        }
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          required: ["text"],
          properties: {
            text: { type: "STRING" }
          }
        }
      }
    };

    const abortController = new AbortController();
    const timeoutMs = VOICE_TIMEOUT_MS;
    const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify(body),
        signal: abortController.signal as any
      });

      if (!response.ok) {
        await response.text().catch(() => "");
        console.error("❌ Gemini API Error:", { status: response.status });
        await restoreChargeOnFailure();
        res.status(response.status).json({ error: "AI Provider Error" });
        return;
      }

      const data = await response.json() as any;
      const finishReason = geminiFinishReason(data);
      if (finishReason && finishReason !== "STOP") {
        console.warn("⚠️ VoiceNote incomplete Gemini finishReason:", { finishReason });
        await restoreChargeOnFailure();
        res.status(502).json({ error: "AI Provider returned incomplete response" });
        return;
      }
      const content = extractGeminiResponseText(data);
      const parsedResult = parseVoiceNoteModelOutput(content);
      const text = parsedResult.text;
      if (!parsedResult.parsed && isLikelyMalformedJsonOutput(content)) {
        console.warn("⚠️ VoiceNote received malformed JSON output; rejecting incomplete transcript.");
        await restoreChargeOnFailure();
        res.status(502).json({ error: "AI Provider returned invalid response" });
        return;
      }

      if (!text.trim()) {
        await restoreChargeOnFailure();
        res.status(502).json({ error: "AI Provider returned empty response" });
        return;
      }
      if (ticket) await receipts.finish(ticket, text, true);
      ticket = null;
      console.log(`✅ VoiceNote Success: ${text.length} chars`);
      res.json({ text });
    } catch (fetchError: any) {
      await restoreChargeOnFailure();
      if (fetchError?.name === "AbortError") {
        res.status(504).json({ error: "AI Service Timeout" });
      } else {
        throw fetchError;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (error) {
    await restoreChargeOnFailure();
    console.error("❌ VoiceNote Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    slot.release();
  }
});

app.post("/ai/media-link-transcript", requireAuth, mediaLinkJsonParser, async (req, res) => {
  if (!GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY is not configured");
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on server" });
    return;
  }

  const userId = req.userId as string;
  const slot = aiConcurrencyLimiter.tryAcquire(userId, "media_link_sync", AI_MEDIA_LINK_MAX_CONCURRENT_PER_USER);
  if (!slot.allowed) {
    res.status(429).json({ error: "Another media transcription is already in progress. Please wait." });
    return;
  }

  let debited = false;
  let settled = false;
  const refundIfUnsettled = async () => {
    if (settled) return;
    settled = true;
    if (debited) {
      await refundCreditsForUser(userId, "import");
    }
  };

  try {
    const parsed = tiktokTranscriptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const { url } = parsed.data;
    if (!isSupportedMediaLinkURL(url)) {
      res.status(400).json({ error: "Only TikTok, YouTube, Instagram, and Podcast URLs are supported" });
      return;
    }
    try {
      assertSafePublicURL(url);
    } catch {
      res.status(400).json({ error: "Unsupported or unsafe URL" });
      return;
    }

    const tier = await resolveUserTier(userId);
    const rate = aiRateLimiter.check(
      userId,
      "media_link_sync",
      tier === "pro" ? AI_MEDIA_LINK_PRO_MAX_PER_10M : AI_MEDIA_LINK_FREE_MAX_PER_10M,
      AI_MEDIA_LINK_WINDOW_MS
    );
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ error: "Too many media transcription requests. Please try again later." });
      return;
    }

    if (tier !== "pro") {
      const failureCap = aiRateLimiter.isExceeded(
        userId,
        "media_link_free_failures",
        AI_MEDIA_LINK_FREE_MAX_FAILURES_PER_10M,
        AI_MEDIA_LINK_WINDOW_MS
      );
      if (!failureCap.allowed) {
        res.setHeader("Retry-After", String(failureCap.retryAfterSeconds));
        res.status(429).json({ error: "Too many failed media link attempts. Please try again later." });
        return;
      }

      const debitState = await consumeCreditsForUser(userId, "import");
      if (!debitState.allowed) {
        console.warn(
          `🚫 Media Link Transcript Credits Denied: user=${userId}, ` +
          `tier=${debitState.tier}, balance=${debitState.balance}, cost=${debitState.cost}`
        );
        res.status(200).json({
          available: false,
          text: null,
          reason: "insufficient_credits"
        });
        return;
      }
      if (debitState.tier !== "pro") {
        debited = true;
      }
    } else {
      await upsertUser(userId);
    }

    const startedAt = Date.now();
    const result = await transcribeMediaLinkURL(url);
    if (result.available && result.text?.trim()) {
      if (tier !== "pro") await receipts.media(userId, result.text);
      settled = true;
    } else {
      await refundIfUnsettled();
      if (tier !== "pro") {
        aiRateLimiter.record(userId, "media_link_free_failures", AI_MEDIA_LINK_WINDOW_MS);
      }
    }
    console.log(
      `✅ Media Link Transcript: user=${userId}, available=${result.available}, ` +
      `elapsedMs=${Date.now() - startedAt}`
    );
    res.json(result);
  } catch (error) {
    await refundIfUnsettled();
    const tier = await resolveUserTier(userId).catch(() => "free" as const);
    if (tier !== "pro") {
      aiRateLimiter.record(userId, "media_link_free_failures", AI_MEDIA_LINK_WINDOW_MS);
    }
    if (isHandledTikTokTranscriptError(error)) {
      console.warn(
        `⚠️ Media Link Transcript Unavailable: user=${userId}, reason=${error.reason}`
      );
      res.status(200).json({
        available: false,
        text: null,
        reason: error.reason,
        metadata: error.metadata
      });
      return;
    }

    console.error("❌ Media Link Transcript Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    slot.release();
  }
});

app.post("/ai/tiktok-transcript", requireAuth, mediaLinkJsonParser, async (req, res) => {
  if (!GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY is not configured");
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on server" });
    return;
  }

  const userId = req.userId as string;
  const slot = aiConcurrencyLimiter.tryAcquire(userId, "media_link_sync", AI_MEDIA_LINK_MAX_CONCURRENT_PER_USER);
  if (!slot.allowed) {
    res.status(429).json({ error: "Another media transcription is already in progress. Please wait." });
    return;
  }

  let debited = false;
  let settled = false;
  const refundIfUnsettled = async () => {
    if (settled) return;
    settled = true;
    if (debited) {
      await refundCreditsForUser(userId, "import");
    }
  };

  try {
    const parsed = tiktokTranscriptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const { url } = parsed.data;
    if (!isTikTokURL(url)) {
      res.status(400).json({ error: "Only TikTok URLs are supported" });
      return;
    }
    try {
      assertSafePublicURL(url);
    } catch {
      res.status(400).json({ error: "Unsupported or unsafe URL" });
      return;
    }

    const tier = await resolveUserTier(userId);
    const rate = aiRateLimiter.check(
      userId,
      "media_link_sync",
      tier === "pro" ? AI_MEDIA_LINK_PRO_MAX_PER_10M : AI_MEDIA_LINK_FREE_MAX_PER_10M,
      AI_MEDIA_LINK_WINDOW_MS
    );
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ error: "Too many media transcription requests. Please try again later." });
      return;
    }

    if (tier !== "pro") {
      const failureCap = aiRateLimiter.isExceeded(
        userId,
        "media_link_free_failures",
        AI_MEDIA_LINK_FREE_MAX_FAILURES_PER_10M,
        AI_MEDIA_LINK_WINDOW_MS
      );
      if (!failureCap.allowed) {
        res.setHeader("Retry-After", String(failureCap.retryAfterSeconds));
        res.status(429).json({ error: "Too many failed media link attempts. Please try again later." });
        return;
      }

      const debitState = await consumeCreditsForUser(userId, "import");
      if (!debitState.allowed) {
        res.status(200).json({
          available: false,
          text: null,
          reason: "insufficient_credits"
        });
        return;
      }
      if (debitState.tier !== "pro") {
        debited = true;
      }
    } else {
      await upsertUser(userId);
    }

    const result = await transcribeTikTokURL(url);
    if (result.available && result.text?.trim()) {
      if (tier !== "pro") await receipts.media(userId, result.text);
      settled = true;
    } else {
      await refundIfUnsettled();
      if (tier !== "pro") {
        aiRateLimiter.record(userId, "media_link_free_failures", AI_MEDIA_LINK_WINDOW_MS);
      }
    }
    res.json(result);
  } catch (error) {
    await refundIfUnsettled();
    const tier = await resolveUserTier(userId).catch(() => "free" as const);
    if (tier !== "pro") {
      aiRateLimiter.record(userId, "media_link_free_failures", AI_MEDIA_LINK_WINDOW_MS);
    }
    if (isHandledTikTokTranscriptError(error)) {
      res.status(200).json({
        available: false,
        text: null,
        reason: error.reason
      });
      return;
    }

    console.error("❌ TikTok Transcript Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    slot.release();
  }
});

const googlePlayVerifySchema = z.object({
  productId: z.string().min(1),
  purchaseToken: z.string().min(20).max(2048)
});

app.post("/subscription/google/verify", requireAuth, async (req, res) => {
  const parsed = googlePlayVerifySchema.safeParse(req.body);
  if (!parsed.success || !GOOGLE_PLAY_PRODUCT_IDS.has(parsed.data.productId)) {
    res.status(400).json({ error: "Invalid Google Play purchase payload" });
    return;
  }
  const userId = req.userId as string;
  const { productId, purchaseToken } = parsed.data;
  try {
    await upsertUser(userId);
    const result = await verifyGooglePlayPurchase(
      { userId, productId, purchaseToken },
      googlePlayBillingDependencies
    );
    if (!result.ok) {
      res.status(result.httpStatus).json({
        error: "Google Play purchase could not be completed",
        code: result.code,
        retryable: result.retryable,
        subscriptionState: result.subscriptionState ?? null,
        expiresAt: result.expiresAt?.toISOString() ?? null
      });
      return;
    }
    invalidateUserTierCache(userId);
    console.log(`Google Play subscription activated: user=${userId}, product=${productId}`);
    res.json({
      success: true,
      tier: result.tier,
      expiresAt: result.expiresAt.toISOString(),
      activeProductId: productId
    });
  } catch (error) {
    console.error(
      "Google Play subscription verification internal failure:",
      error instanceof Error ? error.name : "UnknownError"
    );
    res.status(500).json({ error: "Google Play verification unavailable" });
  }
});

// Both URLs remain compatible with shipped clients. Neither accepts client
// metadata as proof of payment; RevenueCat is queried for the authenticated ID.
registerSubscriptionVerificationRoutes(app, requireAuth, {
  upsertUser,
  sync: syncRevenueCatEntitlement,
  effective: (userId) => getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID),
  billingIssue: getActiveBillingIssue
});

async function getActiveBillingIssue(userId: string): Promise<{ store: string; productId: string | null } | null> {
  const [preference, entitlement] = await Promise.all([
    prisma.emailPreference.findUnique({ where: { userId }, select: { billingIssueAt: true } }),
    prisma.revenueCatEntitlement.findUnique({
      where: { userId_entitlementId: { userId, entitlementId: REVENUECAT_ENTITLEMENT_ID } },
      select: { store: true, productId: true }
    })
  ]);
  const issueAt = preference?.billingIssueAt;
  if (!issueAt || Date.now() - issueAt.getTime() >= 60 * 24 * 60 * 60 * 1000) return null;
  const store = entitlement?.store;
  return store === "app_store" || store === "play_store" || store === "google_play"
    ? { store, productId: entitlement?.productId ?? null }
    : null;
}

app.get("/subscription/status", requireAuth, async (req, res) => {
  const userId = req.userId as string;
  try {
    await upsertUser(userId);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        subscriptionProvider: true,
        originalTransactionId: true,
        revenueCatEntitlements: {
          where: { entitlementId: REVENUECAT_ENTITLEMENT_ID },
          select: { userId: true },
          take: 1
        },
        googlePlayPurchases: {
          where: { status: "ENTITLED" },
          select: { productId: true },
          orderBy: { expiresAt: "desc" },
          take: 1
        }
      }
    });
    // Old clients may only call GET on launch. Hydrate an imported Apple
    // subscription instead of requiring a newer SDK or an explicit restore.
    if (user && (user.subscriptionProvider === "apple" ||
        (!user.subscriptionProvider && user.originalTransactionId)) &&
        user.revenueCatEntitlements.length === 0) {
      await syncRevenueCatEntitlement(userId);
    }
    const effective = await getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID);

    res.json({
      success: true,
      tier: effective.tier,
      expiresAt: effective.expiresAt?.toISOString() ?? null,
      activeProductId: effective.source === "revenuecat"
        ? effective.productId
        : effective.tier === "pro" && user?.subscriptionProvider === "google_play"
          ? user.googlePlayPurchases[0]?.productId ?? null
          : null,
      billingIssue: await getActiveBillingIssue(userId)
    });
  } catch (error) {
    console.error("❌ Subscription Status Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

registerNoteChat(app, requireAuth, { upsertUser, credits: checkCreditsForUser });

// Gemini Endpoint: Supports Multimodal (Audio/Image + Text)
app.post("/ai/gemini", requireAuth, aiJsonParser, tagAIUsageFeature, legacyContextGuard(), async (req, res) => {
  if (!GEMINI_API_KEY) {
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on server" });
    return;
  }

  const userId = req.userId as string;
  const slot = aiConcurrencyLimiter.tryAcquire(userId, "ai_general", AI_MAX_CONCURRENT_PER_USER);
  if (!slot.allowed) {
    res.status(429).json({ error: "Too many concurrent AI requests. Please wait a moment and try again." });
    return;
  }

  let debitedFeature: CreditFeature | null = null;
  let ticket: Claim | null | undefined;
  let settled = false;

  const restoreChargeOnFailure = async () => {
    if (settled) return;
    settled = true;
    if (ticket) {
      await receipts.fail(ticket).catch(() => console.error("AI receipt release failed"));
    } else if (debitedFeature) {
      await refundCreditsForUser(userId, debitedFeature);
    }
  };

  try {
    const parsed = geminiRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const { prompt, systemPrompt, audioBase64, imageBase64, mimeType, imageMimeType, jsonMode, usageType } = parsed.data;
    const cleanMimeType = mimeType?.trim() || undefined;
    const cleanImageMimeType = imageMimeType?.trim() || undefined;
    const tier = (await getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID)).tier;
    const rate = aiRateLimiter.check(
      userId,
      "ai_general",
      tier === "pro" ? AI_RATE_LIMIT_PRO_PER_MIN : AI_RATE_LIMIT_FREE_PER_MIN,
      AI_RATE_LIMIT_WINDOW_MS
    );
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ error: "Too many AI requests. Please try again shortly." });
      return;
    }

    // Ensure the User row exists so AIUsage ledger rows never fail on foreign key.
    await upsertUser(userId);

    if (tier !== "pro") {
      // Neither countUsage nor a client-supplied cheap feature can authorize audio.
      const audio = audioBase64 || (imageBase64 && /^(audio|video)\//i.test(cleanImageMimeType || cleanMimeType || "") ? imageBase64 : null);
      if (audio) {
        const key = audioKey(userId, audio);
        if (!key) { res.status(400).json({ error: "Invalid payload" }); return; }
        ticket = await startReceipt(userId, key, "content", res);
        if (!ticket) return;
      } else if (!imageBase64 && !usageType) {
        const key = receipts.followup(userId, prompt);
        if (key) {
          ticket = await startReceipt(userId, key, "content", res);
          if (ticket === undefined) return;
        }
      }
      if (!ticket) {
        const feature = isCreditFeature(usageType) ? usageType : "chat";
        const debit = await consumeCreditsForUser(userId, feature);
        if (!debit.allowed) {
          res.status(402).json({ error: "Insufficient credits", feature,
            tier: debit.tier, balance: debit.balance, cost: debit.cost });
          return;
        }
        if (debit.tier !== "pro") debitedFeature = feature;
      }
    }

    const usesImageOCRModel = Boolean(imageBase64) && !audioBase64;
    const url = buildGeminiGenerateContentURL(GEMINI_MODEL);

    const contentsParts: any[] = [];
    if (audioBase64) {
      contentsParts.push({
        inlineData: { mimeType: cleanMimeType || "audio/wav", data: audioBase64 }
      });
    }
    if (imageBase64) {
      contentsParts.push({
        inlineData: { mimeType: cleanImageMimeType || cleanMimeType || "image/jpeg", data: imageBase64 }
      });
    }
    contentsParts.push({ text: prompt });

    const generationConfig: any = { temperature: usesImageOCRModel ? 0.1 : 0.7 };
    if (jsonMode) generationConfig.responseMimeType = "application/json";

    const body: any = {
      contents: [{ role: "user", parts: contentsParts }],
      generationConfig
    };

    if (systemPrompt) body.systemInstruction = { parts: [{ text: systemPrompt }] };

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), GEMINI_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify(body),
        signal: abortController.signal as any
      });

      if (!response.ok) {
        await response.text().catch(() => "");
        console.error("❌ Gemini API Error:", {
          status: response.status,
          statusText: response.statusText,
          model: GEMINI_MODEL,
          hasAudio: Boolean(audioBase64),
          hasImage: Boolean(imageBase64),
          jsonMode: Boolean(jsonMode),
          usageType: typeof usageType === "string" ? usageType : undefined
        });
        await restoreChargeOnFailure();
        res.status(response.status).json({ error: "AI Provider Error" });
        return;
      }

      const data = await response.json() as any;
      const content = extractGeminiResponseText(data);
      if (!content.trim()) {
        console.warn("⚠️ Gemini returned empty visible content:", {
          model: GEMINI_MODEL,
          usageType: typeof usageType === "string" ? usageType : undefined,
          ...summarizeEmptyGeminiResponse(data)
        });
        await restoreChargeOnFailure();
        res.status(502).json({ error: "AI Provider returned empty response" });
        return;
      }
      if (ticket) await receipts.finish(ticket, content, Boolean(audioBase64));
      settled = true;
      res.json({ content });
    } catch (fetchError: any) {
      await restoreChargeOnFailure();
      if (fetchError?.name === "AbortError") {
        res.status(504).json({ error: "AI Service Timeout" });
      } else {
        throw fetchError;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (error) {
    await restoreChargeOnFailure();
    console.error("❌ Gemini Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    slot.release();
  }
});

registerAppNotificationRoutes(app, requireAuth, {
  prisma,
  upsertUser,
  // Do not use the AI tier cache when deciding whether to announce a free gift.
  resolveTier: async (userId) => (await getEffectiveSubscription(userId, new Date(), REVENUECAT_ENTITLEMENT_ID)).tier,
  initialCredits: INITIAL_CREDITS,
  emailConfigured: subscriptionReminderEmailConfigured,
  emailIdentity: async userId => {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (error || !data.user || data.user.id !== userId) return null;
    return { email: data.user.email ?? null, verified: Boolean(data.user.email_confirmed_at) };
  }
});
registerEmailRoutes(app, requireAuth);
registerSesEventRoute(app);

app.get("/credits/balance", requireAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const tier = await resolveUserTier(userId);
    if (tier === "pro") {
      res.json({ balance: null, tier: "pro" });
      return;
    }

    await upsertUser(userId);
    const record = await getOrCreateCredits(userId);
    res.json({ balance: record.balance });
  } catch (error) {
    console.error("❌ Credits Balance Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/credits/consume", requireAuth, async (req, res) => {
  try {
    const parsed = creditFeatureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid feature" });
      return;
    }

    const userId = req.userId as string;
    const { feature } = parsed.data;
    // Older app versions preflight link imports through this endpoint before
    // creating a job. The job endpoint is now the single place that actually
    // deducts import credits, which prevents old clients from being double charged.
    const result = feature === "import"
      ? await checkCreditsForUser(userId, feature)
      : feature === "voice" ? await reserveVoice(userId) : await consumeCreditsForUser(userId, feature);

    if (!result.allowed) {
      res.status(402).json({
        error: "Insufficient credits",
        balance: result.balance,
        cost: result.cost,
        feature
      });
      return;
    }

    res.json({ balance: result.balance, tier: result.tier });
  } catch (error) {
    console.error("❌ Credits Consume Error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

registerChillo(app, requireAuth, { credits: userId => checkCreditsForUser(userId, "chat") });
registerFollowedChannelRoutes(app, {
  requireAuth,
  resolveUserTier,
  importCreditCost: CREDIT_COSTS.import,
  initialCredits: INITIAL_CREDITS
});

app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err?.type === "entity.too.large" || err?.status === 413) {
    res.status(413).json({ error: "Payload too large" });
    return;
  }
  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && (err as { status?: number }).status === 400)) {
    res.status(400).json({ error: "Invalid JSON payload" });
    return;
  }
  console.error("❌ Unhandled Express Error:", {
    name: err instanceof Error ? err.name : "UnknownError",
    status: typeof err?.status === "number" ? err.status : 500
  });
  res.status(500).json({ error: "Internal Server Error" });
});

app.listen(PORT, () => {
  console.log(`ChillScript backend listening on :${PORT}`);
  scheduleLinkImportWorker();
  // A restart loses retry timers and the initial sweep can precede lease expiry.
  setInterval(scheduleLinkImportWorker, 60_000).unref();
  scheduleNotificationWorker();
  scheduleFollowedChannelsWorker({
    resolveUserTier,
    importCreditCost: CREDIT_COSTS.import,
    initialCredits: INITIAL_CREDITS
  });
  scheduleEmailWorker(REVENUECAT_API_KEY ? {
    entitlementId: REVENUECAT_ENTITLEMENT_ID,
    fetchCustomer: fetchRevenueCatCustomer
  } : undefined);
  scheduleGooglePlayBillingWorker(googlePlayBillingDependencies);
});
