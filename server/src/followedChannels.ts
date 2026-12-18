import type { Express, RequestHandler } from "express";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "./db.js";
import { acquireUserSyncTransactionLock, upsertUser } from "./store.js";
import {
  LinkImportInsufficientCreditsError,
  enqueueLockedLinkImport,
  scheduleLinkImportWorker,
  makeInitialLinkSource
} from "./linkImportJobs.js";
import {
  normalizeLinkImportContentLocale,
  preferredLanguageFromHeader
} from "./linkImportLocalization.js";
import {
  FOLLOWING_MAX_AUTO_EPISODE_SECONDS,
  FOLLOWING_RECENT_METADATA_LIMIT,
  PodcastFeedError,
  assertSafePublicURL,
  assertSafeYouTubeURL,
  extractYouTubeChannelIdFromURL,
  fetchRecentFeedItems,
  fetchRecentFeedWithMeta,
  formatFollowChannelError,
  resolveFollowChannelFromURL,
  sanitizeJsonValue,
  sanitizeUnicodeText,
  searchApplePodcasts,
  type FeedFetchMode,
  type FeedItemCandidate,
  type FetchRecentFeedResult,
  type ResolvedFollowChannel
} from "./podcast.js";

export const FREE_FOLLOW_CHANNEL_LIMIT = 0;
export const PRO_FOLLOW_CHANNEL_LIMIT = Math.max(
  1,
  Number(process.env.PRO_FOLLOW_CHANNEL_LIMIT ?? 5) || 5
);
export { FOLLOWING_MAX_AUTO_EPISODE_SECONDS, FOLLOWING_RECENT_METADATA_LIMIT };
export const FOLLOWING_MONTHLY_AUTO_IMPORT_LIMIT = Math.max(
  5,
  Number(process.env.FOLLOWING_MONTHLY_AUTO_IMPORT_LIMIT ?? 40) || 40
);
const FOLLOWING_POLL_INTERVAL_MS = Math.max(
  60_000,
  Number(process.env.FOLLOWING_POLL_INTERVAL_MS ?? 30 * 60_000) || 30 * 60_000
);
const FOLLOWING_CHANNEL_CHECK_INTERVAL_MS = Math.max(
  60_000,
  Number(process.env.FOLLOWING_CHANNEL_CHECK_INTERVAL_MS ?? 60 * 60_000) || 60 * 60_000
);
const FOLLOWING_WORKER_BATCH_SIZE = Math.max(
  1,
  Math.min(50, Number(process.env.FOLLOWING_WORKER_BATCH_SIZE ?? 10) || 10)
);
export const FOLLOWING_ERROR_DISPLAY_THRESHOLD = Math.max(
  1,
  Number(process.env.FOLLOWING_ERROR_DISPLAY_THRESHOLD ?? 2) || 2
);

export type FollowChannelDependencies = {
  requireAuth: RequestHandler;
  resolveUserTier: (userId: string) => Promise<"free" | "pro">;
  importCreditCost: number;
  initialCredits: number;
};

export function followLimitForTier(tier: "free" | "pro"): number {
  return tier === "pro" ? PRO_FOLLOW_CHANNEL_LIMIT : FREE_FOLLOW_CHANNEL_LIMIT;
}

const resolveBodySchema = z.object({
  url: z.string().url()
});

const directChannelSchema = z.object({
  platform: z.enum(["podcast", "youtube"]),
  channelKey: z.string().min(3).max(180),
  title: z.string().min(1).max(300),
  authorName: z.string().max(300).optional().nullable(),
  feedUrl: z.string().url(),
  sourceUrl: z.string().url(),
  artworkUrl: z.string().url().optional().nullable()
});

const createFollowSchema = z.object({
  url: z.string().url().optional(),
  channel: directChannelSchema.optional(),
  importLatest: z.boolean().optional(),
  contentLocale: z.string().optional()
}).refine((data) => Boolean(data.url || data.channel), {
  message: "Either url or channel is required"
});

const patchFollowSchema = z.object({
  enabled: z.boolean()
});

export type SerializedFollowedChannel = {
  id: string;
  platform: "podcast" | "youtube";
  channelKey: string;
  title: string;
  authorName: string | null;
  feedUrl: string;
  sourceUrl: string;
  artworkUrl: string | null;
  enabled: boolean;
  contentLocale: string;
  lastSeenItemTitle: string | null;
  lastSeenPublishedAt: string | null;
  lastCheckedAt: string | null;
  lastImportedAt: string | null;
  lastErrorCode: string | null;
  newEpisodeCount: number;
  createdAt: string;
  updatedAt: string;
};

export type SerializedFollowedEpisodeStatus = "available" | "transcribing" | "completed" | "failed";

export type SerializedFollowedEpisode = {
  id: string;
  itemKey: string;
  title: string;
  description: string | null;
  url: string;
  publishedAt: string | null;
  durationSec: number | null;
  thumbnailUrl: string | null;
  hasFreeTranscript: boolean;
  isNew: boolean;
  status: SerializedFollowedEpisodeStatus;
  noteId: string | null;
  errorCode: string | null;
};

type StoredFollowedItemPayload = FeedItemCandidate & {
  source: ReturnType<typeof makeFollowedImportSource>;
  isNew?: boolean;
  videosOnly?: boolean;
};

function serializeChannel(row: {
  id: string;
  platform: string;
  channelKey: string;
  title: string;
  authorName: string | null;
  feedUrl: string;
  sourceUrl: string;
  artworkUrl: string | null;
  enabled: boolean;
  contentLocale: string;
  lastSeenItemTitle: string | null;
  lastSeenPublishedAt: Date | null;
  lastCheckedAt: Date | null;
  lastImportedAt: Date | null;
  lastErrorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}, newEpisodeCount = 0): SerializedFollowedChannel {
  return {
    id: row.id,
    platform: row.platform === "youtube" ? "youtube" : "podcast",
    channelKey: row.channelKey,
    title: row.title,
    authorName: row.authorName,
    feedUrl: row.feedUrl,
    sourceUrl: row.sourceUrl,
    artworkUrl: row.artworkUrl,
    enabled: row.enabled,
    contentLocale: row.contentLocale,
    lastSeenItemTitle: row.lastSeenItemTitle,
    lastSeenPublishedAt: row.lastSeenPublishedAt?.toISOString() ?? null,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    lastImportedAt: row.lastImportedAt?.toISOString() ?? null,
    lastErrorCode: row.lastErrorCode,
    newEpisodeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

function makeFollowedImportSource(channel: {
  platform: string;
  title: string;
  authorName: string | null;
  sourceUrl: string;
  feedUrl: string;
}, item: { title: string; url: string; episode?: { resolvedURL?: string } }) {
  const podcastTargetUrl =
    item.episode?.resolvedURL && item.episode.resolvedURL !== channel.feedUrl
      ? item.episode.resolvedURL
      : (channel.sourceUrl || channel.feedUrl);
  const initial = makeInitialLinkSource(channel.platform === "podcast"
    ? podcastTargetUrl
    : item.url);
  if (channel.platform === "podcast") {
    return {
      ...initial,
      title: item.title || channel.title,
      platformID: "podcast",
      platformName: "Podcast",
      authorName: channel.authorName || channel.title
    };
  }
  return {
    ...initial,
    title: item.title || channel.title,
    platformID: "youtube",
    platformName: "YouTube",
    authorName: channel.authorName || channel.title
  };
}

function discoveryCursor(latest: ResolvedFollowChannel["latestItem"], now: Date) {
  return {
    lastSeenItemKey: latest?.key ? sanitizeUnicodeText(latest.key) : null,
    lastSeenItemTitle: latest?.title ? sanitizeUnicodeText(latest.title) : null,
    lastSeenPublishedAt: latest?.publishedAt ?? now,
    lastCheckedAt: now
  };
}

function toIsoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function publishedTimestampMs(payload: unknown): number {
  const iso = toIsoOrNull((payload as Partial<StoredFollowedItemPayload> | null)?.publishedAt);
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function serializeFollowedEpisode(
  row: { id: string; itemKey: string; status: string; noteId: string | null; payload: unknown },
  platform: "podcast" | "youtube",
  noteById: Map<string, { id: string; importStatus: string | null; importErrorCode: string | null; deletedAt: Date | null }>
): SerializedFollowedEpisode {
  const payload = (row.payload ?? {}) as Partial<StoredFollowedItemPayload>;
  const note = row.noteId ? noteById.get(row.noteId) : undefined;
  const activeNote = note && !note.deletedAt ? note : undefined;

  let status: SerializedFollowedEpisodeStatus = "available";
  let noteId: string | null = null;
  let errorCode: string | null = null;

  if (activeNote) {
    noteId = activeNote.id;
    if (activeNote.importStatus === "completed" || activeNote.importStatus === null) {
      status = "completed";
    } else if (activeNote.importStatus === "failed") {
      status = "failed";
      errorCode = activeNote.importErrorCode ?? "import_failed";
    } else {
      status = "transcribing";
    }
  } else if (row.status === "queued" && row.noteId && !note) {
    // Edge case: item was just queued before Note lookup or deleted.
    status = "available";
  }

  const resolvedUrl =
    payload.source?.url
    || payload.episode?.resolvedURL
    || payload.url
    || "";

  return {
    id: row.id,
    itemKey: row.itemKey,
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : "Episode",
    description: typeof payload.description === "string" && payload.description.trim()
      ? payload.description.trim()
      : null,
    url: resolvedUrl,
    publishedAt: toIsoOrNull(payload.publishedAt),
    durationSec: typeof payload.durationSec === "number" && Number.isFinite(payload.durationSec) && payload.durationSec > 0
      ? Math.round(payload.durationSec)
      : null,
    thumbnailUrl: typeof payload.thumbnailUrl === "string" && payload.thumbnailUrl.trim()
      ? payload.thumbnailUrl.trim()
      : (typeof payload.episode?.artworkUrl === "string" && payload.episode.artworkUrl.trim() ? payload.episode.artworkUrl.trim() : null),
    hasFreeTranscript: platform === "youtube" || Boolean(payload.episode?.transcriptUrl),
    isNew: Boolean(payload.isNew) && status === "available",
    status,
    noteId,
    errorCode
  };
}

async function channelSummaries(userId: string) {
  const rows = await prisma.followedChannelItem.findMany({
    where: {
      userId,
      OR: [{ status: { in: ["metadata", "pending"] } }, { position: 0, channelKey: { startsWith: "youtube:" } }]
    },
    select: { channelKey: true, position: true, status: true, payload: true }
  });
  const counts = new Map<string, number>();
  const latest = new Map<string, string>();
  for (const row of rows) {
    const payload = row.payload as Partial<StoredFollowedItemPayload> | null;
    if (row.channelKey.startsWith("youtube:")) {
      if (!payload?.videosOnly) continue;
      if (row.position === 0 && payload.title) latest.set(row.channelKey, payload.title);
    }
    if (payload?.isNew && ["metadata", "pending"].includes(row.status)) {
      counts.set(row.channelKey, (counts.get(row.channelKey) ?? 0) + 1);
    }
  }
  return (row: Parameters<typeof serializeChannel>[0]) => {
    const channel = serializeChannel(row, counts.get(row.channelKey) ?? 0);
    if (row.platform === "youtube") channel.lastSeenItemTitle = latest.get(row.channelKey) ?? null;
    return channel;
  };
}

async function syncChannelMetadataLocked(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  current: {
    id: string;
    userId: string;
    platform: string;
    channelKey: string;
    title: string;
    authorName: string | null;
    feedUrl: string;
    sourceUrl: string;
    lastSeenItemKey: string | null;
    lastSeenPublishedAt: Date | null;
    createdAt: Date;
  },
  recentItems: FeedItemCandidate[],
  options: {
    markNew: boolean;
    updateCursorAlways?: boolean;
    now?: Date;
    etag?: string;
    lastModified?: string;
    discoveredFeedUrl?: string;
  }
): Promise<{ newCount: number; latestTitle?: string }> {
  const now = options.now ?? new Date();
  const youtube = current.platform === "youtube";
  const directory = recentItems[0]?.fromDirectory === true;
  const top = [...new Map(recentItems.map(item => [item.key, item])).values()].slice(0, FOLLOWING_RECENT_METADATA_LIMIT);
  if (!top.length) throw new Error("empty_followed_feed");
  const scope = { userId: current.userId, channelKey: current.channelKey };

  const existingRows = await tx.followedChannelItem.findMany({
    where: scope,
    select: { id: true, itemKey: true, status: true, noteId: true, payload: true }
  });
  const existingByKey = new Map(existingRows.map((row) => [row.itemKey, row]));
  // Directory data may lag behind the publisher. Keep the cached RSS window
  // and merge by GUID instead of replacing richer rows with a partial list.
  if (directory) {
    const known = new Set(top.map(item => item.key));
    for (const row of existingRows) {
      if (known.has(row.itemKey) || row.noteId || !publishedTimestampMs(row.payload)) continue;
      const cached = row.payload as unknown as FeedItemCandidate;
      if (!cached.episode || !cached.key) continue;
      top.push({ ...cached, publishedAt: new Date(publishedTimestampMs(row.payload)) });
    }
    top.sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
    top.splice(FOLLOWING_RECENT_METADATA_LIMIT);
  }

  // Older clients cached a mixture of uploads and live streams. Establish a
  // Videos-only baseline without announcing the whole back catalogue as new.
  const legacy = youtube && !existingRows.some(row => (row.payload as { videosOnly?: boolean })?.videosOnly);
  const discoveredKeys = new Set<string>();
  if (options.markNew && !legacy && current.lastSeenItemKey) {
    const boundary = top.findIndex((item) => item.key === current.lastSeenItemKey);
    const since = current.lastSeenPublishedAt ?? current.createdAt;
    const overlap = youtube ? top.findIndex(item => existingByKey.has(item.key)) : -1;
    const cutoff = boundary >= 0 ? boundary : overlap;
    const discovered = cutoff >= 0
      ? top.slice(0, cutoff)
      : top.filter(item => item.publishedAt ? item.publishedAt > since : youtube);
    for (const item of discovered) {
      if ((!youtube && !directory) || !existingByKey.has(item.key)) discoveredKeys.add(item.key);
    }
  }

  let newCount = 0;
  const topKeys = new Set<string>();
  for (let position = 0; position < top.length; position += 1) {
    const item = top[position];
    const prior = existingByKey.get(item.key)?.payload as Partial<StoredFollowedItemPayload> | undefined;
    // Videos pages only provide relative dates. Keep exact RSS metadata if known.
    const metadata = youtube ? {
      ...item, videosOnly: true, publishedAt: item.publishedAt ?? prior?.publishedAt,
      description: item.description ?? prior?.description
    } : item.fromDirectory && prior?.episode && item.episode ? {
      ...item, description: prior.description, thumbnailUrl: prior.thumbnailUrl ?? item.thumbnailUrl,
      episode: {
        ...item.episode, transcriptUrl: prior.episode.transcriptUrl, transcriptType: prior.episode.transcriptType,
        durationSec: item.durationSec ?? prior.durationSec
      },
      durationSec: item.durationSec ?? prior.durationSec
    } : item;
    topKeys.add(item.key);
    const source = makeFollowedImportSource(current, item);
    const existingRow = existingByKey.get(item.key);

    if (existingRow) {
      const prevPayload = (existingRow.payload ?? {}) as { isNew?: boolean };
      const isUntranscribed = !existingRow.noteId && ["metadata", "pending", "skipped"].includes(existingRow.status);
      const isNew = isUntranscribed && ((!legacy && Boolean(prevPayload.isNew)) || discoveredKeys.has(item.key));
      if (isUntranscribed && !prevPayload.isNew && discoveredKeys.has(item.key)) {
        newCount += 1;
      }
      const nextPayload = JSON.parse(JSON.stringify(sanitizeJsonValue({ ...metadata, source, isNew })));
      await tx.followedChannelItem.update({
        where: { id: existingRow.id },
        data: {
          position,
          payload: nextPayload,
          ...(isUntranscribed && existingRow.status !== "metadata" ? { status: "metadata" } : {})
        }
      });
    } else {
      const isNew = discoveredKeys.has(item.key);
      if (isNew) newCount += 1;
      const nextPayload = JSON.parse(JSON.stringify(sanitizeJsonValue({ ...metadata, source, isNew })));
      await tx.followedChannelItem.create({
        data: {
          ...scope,
          itemKey: sanitizeUnicodeText(item.key),
          position,
          payload: nextPayload,
          status: "metadata"
        }
      });
    }
  }

  // Keep only the latest N untranscribed metadata items; retain transcribed rows for history & dedupe.
  const staleMetadataIds = existingRows
    .filter(row => !directory || publishedTimestampMs(row.payload) > 0)
    .filter((row) => !row.noteId && ["metadata", "pending", "skipped"].includes(row.status) && !topKeys.has(row.itemKey))
    .map((row) => row.id);
  if (staleMetadataIds.length > 0) {
    await tx.followedChannelItem.deleteMany({
      where: { id: { in: staleMetadataIds } }
    });
  }

  if (youtube) {
    // Keep note associations for deduplication, outside the current Videos grid.
    await tx.followedChannelItem.updateMany({
      where: { ...scope, itemKey: { notIn: [...topKeys] }, position: { lt: FOLLOWING_RECENT_METADATA_LIMIT } },
      data: { position: FOLLOWING_RECENT_METADATA_LIMIT }
    });
  }
  const latest = top[0];
  const shouldAdvanceCursor = Boolean(
    latest && (youtube || options.updateCursorAlways || discoveredKeys.size > 0 || !current.lastSeenItemKey)
  );
  const migratedFeedUrl =
    options.discoveredFeedUrl && options.discoveredFeedUrl !== current.feedUrl
      ? options.discoveredFeedUrl
      : undefined;
  const cacheHeaderUpdate = directory
    ? { feedEtag: null, feedLastModified: null }
    : options.etag !== undefined || options.lastModified !== undefined || migratedFeedUrl
      ? { feedEtag: options.etag ?? null, feedLastModified: options.lastModified ?? null }
      : {};
  await tx.followedChannel.update({
    where: { id: current.id },
    data: {
      ...(shouldAdvanceCursor && latest ? {
        lastSeenItemKey: sanitizeUnicodeText(latest.key),
        lastSeenItemTitle: sanitizeUnicodeText(latest.title),
        lastSeenPublishedAt: latest.publishedAt ?? (latest.key === current.lastSeenItemKey ? current.lastSeenPublishedAt : null) ?? now
      } : {}),
      ...(migratedFeedUrl ? { feedUrl: migratedFeedUrl } : {}),
      ...cacheHeaderUpdate,
      lastCheckedAt: now,
      lastErrorCode: null,
      consecutiveFailures: 0
    }
  });

  return { newCount, latestTitle: latest?.title };
}

export class FollowedEpisodeTranscribeError extends Error {
  constructor(
    readonly statusCode: number,
    readonly errorCode: string,
    message: string
  ) {
    super(message);
    this.name = "FollowedEpisodeTranscribeError";
  }
}

export async function transcribeFollowedChannelItem(params: {
  userId: string;
  channelId: string;
  itemId: string;
  resolveUserTier: (userId: string) => Promise<"free" | "pro">;
  importCreditCost: number;
  initialCredits: number;
  contentLocale?: string;
}): Promise<{
  episode: SerializedFollowedEpisode;
  noteId: string;
  queued: boolean;
  alreadyExists: boolean;
}> {
  const tier = await params.resolveUserTier(params.userId);
  if (tier !== "pro") {
    throw new FollowedEpisodeTranscribeError(403, "pro_required", "ChillScript Pro is required");
  }

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    await acquireUserSyncTransactionLock(params.userId, tx);
    const channel = await tx.followedChannel.findFirst({
      where: { id: params.channelId, userId: params.userId }
    });
    if (!channel) {
      throw new FollowedEpisodeTranscribeError(404, "channel_not_found", "Channel not found");
    }
    const row = await tx.followedChannelItem.findFirst({
      where: { id: params.itemId, userId: params.userId, channelKey: channel.channelKey }
    });
    if (!row) {
      throw new FollowedEpisodeTranscribeError(404, "episode_not_found", "Episode not found");
    }

    const platform: "podcast" | "youtube" = channel.platform === "youtube" ? "youtube" : "podcast";
    const saved = row.payload as unknown as StoredFollowedItemPayload;
    const existingNote = row.noteId
      ? await tx.note.findFirst({
          where: { id: row.noteId, userId: params.userId },
          select: { id: true, importStatus: true, importErrorCode: true, deletedAt: true }
        })
      : null;

    if (platform === "youtube" && !saved.videosOnly) {
      throw new FollowedEpisodeTranscribeError(404, "episode_not_found", "Episode not found");
    }

    if (existingNote && !existingNote.deletedAt && existingNote.importStatus !== "failed") {
      const noteMap = new Map([[existingNote.id, existingNote]]);
      return {
        episode: serializeFollowedEpisode(row, platform, noteMap),
        noteId: existingNote.id,
        queued: false,
        alreadyExists: true
      };
    }

    if (platform === "podcast" && (saved.durationSec ?? 0) > FOLLOWING_MAX_AUTO_EPISODE_SECONDS) {
      throw new FollowedEpisodeTranscribeError(
        422,
        "episode_too_long",
        "This episode exceeds the maximum transcription duration."
      );
    }

    const isRetryOfFailedNote = Boolean(existingNote && !existingNote.deletedAt && existingNote.importStatus === "failed");
    if (!isRetryOfFailedNote) {
      const used = await tx.followedImportUsage.count({
        where: { userId: params.userId, queuedAt: { gte: new Date(now.getTime() - 30 * 86400000) } }
      });
      if (used >= FOLLOWING_MONTHLY_AUTO_IMPORT_LIMIT) {
        throw new FollowedEpisodeTranscribeError(
          403,
          "monthly_auto_limit_reached",
          "Monthly channel transcription limit reached."
        );
      }
    }

    const noteId = isRetryOfFailedNote ? existingNote!.id : randomUUID();
    const contentLocale = normalizeLinkImportContentLocale(params.contentLocale ?? channel.contentLocale);
    const cleanedPayload = JSON.parse(JSON.stringify(sanitizeJsonValue({ ...saved, isNew: false })));

    await enqueueLockedLinkImport(tx, {
      userId: params.userId,
      noteId,
      url: saved.url,
      placeholderContent: saved.title,
      source: saved.source ?? makeFollowedImportSource(channel, saved),
      section: "inbox",
      contentLocale,
      mediaLinkSections: { showDescription: false, showAuthor: false, showHook: false, showTranscript: true },
      creditAuthorization: { tier, cost: params.importCreditCost, initialCredits: params.initialCredits }
    });

    await tx.followedImportUsage.upsert({
      where: { noteId },
      create: { userId: params.userId, noteId, queuedAt: now },
      update: { queuedAt: now }
    });

    const updatedRow = await tx.followedChannelItem.update({
      where: { id: row.id },
      data: {
        status: "queued",
        noteId,
        queuedAt: now,
        payload: cleanedPayload
      }
    });

    const noteMap = new Map([[noteId, { id: noteId, importStatus: "queued", importErrorCode: null, deletedAt: null }]]);
    return {
      episode: serializeFollowedEpisode(updatedRow, platform, noteMap),
      noteId,
      queued: true,
      alreadyExists: false
    };
  }, { maxWait: 10000, timeout: 30000 });

  if (result.queued) {
    scheduleLinkImportWorker();
  }
  return result;
}

export async function checkSingleFollowedChannel(params: {
  channelId: string;
  userId: string;
  resolveUserTier: (userId: string) => Promise<"free" | "pro">;
  importCreditCost: number;
  initialCredits: number;
  forceImportLatest?: boolean;
  trigger?: FeedFetchMode;
  loadItems?: typeof fetchRecentFeedItems;
  loadFeed?: typeof fetchRecentFeedWithMeta;
}): Promise<{
  checked: boolean;
  imported: boolean;
  newCount?: number;
  noteId?: string;
  latestTitle?: string;
  errorCode?: string;
}> {
  const channel = await prisma.followedChannel.findFirst({
    where: { id: params.channelId, userId: params.userId }
  });
  if (!channel) {
    throw new Error("Channel not found");
  }

  if (!channel.enabled) return { checked: false, imported: false, newCount: 0 };
  const trigger: FeedFetchMode = params.trigger ?? "interactive";
  const now = new Date();
  // A delayed failure must not overwrite a newer success or a pause/removal.
  const failureScope = {
    id: channel.id, enabled: true, feedUrl: channel.feedUrl,
    lastCheckedAt: channel.lastCheckedAt
  };
  const tier = await params.resolveUserTier(channel.userId);
  if (tier !== "pro") {
    await prisma.followedChannel.updateMany({
      where: failureScope,
      data: { lastCheckedAt: now, lastErrorCode: "pro_required" }
    });
    return { checked: true, imported: false, newCount: 0, errorCode: "pro_required" };
  }

  const platform: "podcast" | "youtube" = channel.platform === "youtube" ? "youtube" : "podcast";

  let feedResult: FetchRecentFeedResult;
  try {
    if (params.loadItems) {
      const items = await params.loadItems({
        platform,
        feedUrl: channel.feedUrl,
        channelKey: channel.channelKey,
        sourceUrl: channel.sourceUrl,
        limit: FOLLOWING_RECENT_METADATA_LIMIT,
        mode: trigger
      });
      feedResult = { items };
    } else {
      const canUseConditionalGet =
        platform === "podcast"
        && !params.forceImportLatest
        && channel.lastErrorCode === null
        && Boolean(channel.feedEtag || channel.feedLastModified)
        && Boolean(channel.lastSeenItemKey)
        && Boolean(await prisma.followedChannelItem.findFirst({
          where: { userId: channel.userId, channelKey: channel.channelKey },
          select: { id: true }
        }));
      feedResult = await (params.loadFeed ?? fetchRecentFeedWithMeta)({
        platform,
        feedUrl: channel.feedUrl,
        channelKey: channel.channelKey,
        sourceUrl: channel.sourceUrl,
        limit: FOLLOWING_RECENT_METADATA_LIMIT,
        mode: trigger,
        etag: canUseConditionalGet ? (channel.feedEtag ?? undefined) : undefined,
        lastModified: canUseConditionalGet ? (channel.feedLastModified ?? undefined) : undefined
      });
    }
    if (feedResult.notModified) {
      await prisma.followedChannel.updateMany({
        where: failureScope,
        data: {
          lastCheckedAt: now,
          lastErrorCode: null,
          consecutiveFailures: 0,
          ...(feedResult.etag ? { feedEtag: feedResult.etag } : {}),
          ...(feedResult.lastModified ? { feedLastModified: feedResult.lastModified } : {})
        }
      });
      return { checked: true, imported: false, newCount: 0 };
    }
    if (!feedResult.items.length) throw new Error("empty_followed_feed");
  } catch (error) {
    const nextFailures = channel.consecutiveFailures + 1;
    const suppressTransientError =
      trigger === "background"
      && channel.lastErrorCode === null
      && nextFailures < FOLLOWING_ERROR_DISPLAY_THRESHOLD
      && Boolean(channel.lastSeenItemKey);
    console.warn("⚠️ Followed channel feed check failed:", {
      channelId: channel.id,
      title: channel.title,
      feedUrl: channel.feedUrl,
      trigger,
      consecutiveFailures: nextFailures,
      suppressed: suppressTransientError,
      error: String(error)
    });
    await prisma.followedChannel.updateMany({
      where: failureScope,
      data: suppressTransientError
        ? { consecutiveFailures: nextFailures }
        : {
            lastCheckedAt: now,
            lastErrorCode: "feed_fetch_failed",
            consecutiveFailures: nextFailures
          }
    });
    return {
      checked: true,
      imported: false,
      newCount: 0,
      ...(suppressTransientError ? {} : { errorCode: "feed_fetch_failed" })
    };
  }

  const recentItems = feedResult.items;

  try {
    const syncOutcome = await prisma.$transaction(async (tx) => {
      await acquireUserSyncTransactionLock(channel.userId, tx);
      const current = await tx.followedChannel.findUnique({ where: { id: channel.id } });
      if (!current?.enabled || current.feedUrl !== channel.feedUrl ||
          (current.lastCheckedAt && current.lastCheckedAt > now)) {
        return { checked: false, newCount: 0, latestTitle: undefined as string | undefined, latestItemId: undefined as string | undefined };
      }
      const synced = await syncChannelMetadataLocked(tx, current, recentItems, {
        markNew: Boolean(current.lastSeenItemKey),
        now,
        etag: feedResult.etag,
        lastModified: feedResult.lastModified,
        discoveredFeedUrl: feedResult.discoveredFeedUrl
      });
      let latestItemId: string | undefined;
      if (params.forceImportLatest && recentItems[0]) {
        const latestRow = await tx.followedChannelItem.findUnique({
          where: {
            userId_channelKey_itemKey: {
              userId: current.userId,
              channelKey: current.channelKey,
              itemKey: recentItems[0].key
            }
          },
          select: { id: true }
        });
        latestItemId = latestRow?.id;
      }
      return { checked: true, newCount: synced.newCount, latestTitle: synced.latestTitle, latestItemId };
    }, { maxWait: 10000, timeout: 30000 });

    if (!syncOutcome.checked) {
      return { checked: false, imported: false, newCount: 0 };
    }

    if (params.forceImportLatest && syncOutcome.latestItemId) {
      try {
        const queued = await transcribeFollowedChannelItem({
          userId: channel.userId,
          channelId: channel.id,
          itemId: syncOutcome.latestItemId,
          resolveUserTier: params.resolveUserTier,
          importCreditCost: params.importCreditCost,
          initialCredits: params.initialCredits,
          contentLocale: channel.contentLocale
        });
        return {
          checked: true,
          imported: queued.queued,
          newCount: syncOutcome.newCount,
          noteId: queued.noteId,
          latestTitle: syncOutcome.latestTitle
        };
      } catch (error) {
        const errorCode = error instanceof FollowedEpisodeTranscribeError
          ? error.errorCode
          : (error instanceof LinkImportInsufficientCreditsError ? "insufficient_credits" : "import_enqueue_failed");
        await prisma.followedChannel.updateMany({
          where: { id: channel.id },
          data: { lastCheckedAt: now, lastErrorCode: errorCode }
        });
        return {
          checked: true,
          imported: false,
          newCount: syncOutcome.newCount,
          latestTitle: syncOutcome.latestTitle,
          errorCode
        };
      }
    }

    return {
      checked: true,
      imported: false,
      newCount: syncOutcome.newCount,
      latestTitle: syncOutcome.latestTitle
    };
  } catch (error) {
    const errorCode = error instanceof LinkImportInsufficientCreditsError
      ? "insufficient_credits"
      : "metadata_sync_failed";
    console.warn("Failed to sync followed channel metadata", {
      channelId: channel.id,
      title: channel.title,
      feedUrl: channel.feedUrl,
      error
    });
    await prisma.followedChannel.updateMany({
      where: failureScope, data: { lastCheckedAt: now, lastErrorCode: errorCode }
    });
    return { checked: true, imported: false, newCount: 0, errorCode };
  }
}

let isPollingFollowedChannels = false;
let followedChannelsPollTimer: NodeJS.Timeout | null = null;

export async function runFollowedChannelsPollOnce(deps: {
  resolveUserTier: (userId: string) => Promise<"free" | "pro">;
  importCreditCost: number;
  initialCredits: number;
}): Promise<number> {
  if (isPollingFollowedChannels) return 0;
  isPollingFollowedChannels = true;
  let checkedCount = 0;
  try {
    const staleBefore = new Date(Date.now() - FOLLOWING_CHANNEL_CHECK_INTERVAL_MS);
    const cache = new Map<string, Promise<FetchRecentFeedResult>>();
    const loadFeed: typeof fetchRecentFeedWithMeta = args => {
      const key = JSON.stringify([
        args.platform,
        args.feedUrl,
        args.channelKey,
        args.sourceUrl,
        args.etag ?? "",
        args.lastModified ?? ""
      ]);
      const hit = cache.get(key);
      if (hit) return hit;
      const request = fetchRecentFeedWithMeta(args).catch((error) => {
        if (cache.get(key) === request) cache.delete(key);
        throw error;
      });
      if (cache.size >= 50) cache.delete(cache.keys().next().value!);
      cache.set(key, request);
      return request;
    };
    let after: string | undefined;
    while (true) {
      const batch: { id: string; userId: string }[] = await prisma.followedChannel.findMany({
        where: {
          enabled: true, id: { gt: after },
          OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: staleBefore } }]
        },
        select: { id: true, userId: true },
        orderBy: { id: "asc" }, take: FOLLOWING_WORKER_BATCH_SIZE
      });
      if (!batch.length) break;
      after = batch[batch.length - 1].id;
      for (let i = 0; i < batch.length; i += 4) {
        await Promise.all(batch.slice(i, i + 4).map(async channel => {
          try {
            await checkSingleFollowedChannel({
              ...deps,
              channelId: channel.id,
              userId: channel.userId,
              trigger: "background",
              loadFeed
            });
            checkedCount++;
          } catch (error) {
            console.warn("Channel check failed", channel.id, error);
          }
        }));
      }
    }
  } catch (error) {
    console.warn("Following poll failed", error);
  } finally {
    isPollingFollowedChannels = false;
  }
  return checkedCount;
}

export function scheduleFollowedChannelsWorker(deps: {
  resolveUserTier: (userId: string) => Promise<"free" | "pro">;
  importCreditCost: number;
  initialCredits: number;
}): void {
  if (process.env.NODE_ENV === "test") return;
  if (followedChannelsPollTimer) return;
  followedChannelsPollTimer = setInterval(() => {
    void runFollowedChannelsPollOnce(deps);
    scheduleLinkImportWorker();
  }, FOLLOWING_POLL_INTERVAL_MS);
  followedChannelsPollTimer.unref?.();
}

export function registerFollowedChannelRoutes(app: Express, deps: FollowChannelDependencies): void {
  app.get("/following", deps.requireAuth, async (req, res) => {
    const userId = req.userId as string;
    try {
      const [tier, rows, summarize] = await Promise.all([
        deps.resolveUserTier(userId),
        prisma.followedChannel.findMany({
          where: { userId },
          orderBy: [{ enabled: "desc" }, { lastSeenPublishedAt: "desc" }, { createdAt: "desc" }]
        }),
        channelSummaries(userId)
      ]);
      const activeCount = rows.filter((row) => row.enabled).length;
      res.json({
        channels: rows.map(summarize),
        limit: followLimitForTier(tier),
        activeCount,
        tier
      });
    } catch (error) {
      console.error("❌ List followed channels error:", error);
      res.status(500).json({ error: "Failed to load followed channels" });
    }
  });

  app.get("/following/search", deps.requireAuth, async (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length < 1 || query.length > 120) {
      res.json({ results: [] });
      return;
    }
    try {
      const results = await searchApplePodcasts(query, 15);
      res.json({ results });
    } catch (error) {
      console.error("❌ Podcast search error:", error);
      res.status(502).json({ error: "Podcast search temporarily unavailable" });
    }
  });

  app.post("/following/resolve", deps.requireAuth, async (req, res) => {
    const parsed = resolveBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid channel URL" });
      return;
    }

    const userId = req.userId as string;
    try {
      const resolved = await resolveFollowChannelFromURL(parsed.data.url);
      const existing = await prisma.followedChannel.findUnique({
        where: {
          userId_channelKey: {
            userId,
            channelKey: resolved.channelKey
          }
        }
      });

      res.json({
        channel: {
          platform: resolved.platform,
          channelKey: resolved.channelKey,
          title: resolved.title,
          authorName: resolved.authorName ?? null,
          feedUrl: resolved.feedUrl,
          sourceUrl: resolved.sourceUrl,
          artworkUrl: resolved.artworkUrl ?? null,
          latestItemTitle: resolved.latestItem?.title ?? null
        },
        isFollowing: Boolean(existing?.enabled),
        existingChannelId: existing?.id ?? null
      });
    } catch (error) {
      const formatted = formatFollowChannelError(error);
      res.status(422).json({
        error: "unsupported_channel_url",
        ...(formatted.reason ? { reason: formatted.reason } : {}),
        message: formatted.message
      });
    }
  });

  app.post("/following", deps.requireAuth, async (req, res) => {
    const parsed = createFollowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const userId = req.userId as string;
    const contentLocale = normalizeLinkImportContentLocale(
      parsed.data.contentLocale ?? preferredLanguageFromHeader(req.headers["accept-language"])
    );

    try {
      const tier = await deps.resolveUserTier(userId);
      if (tier !== "pro") {
        res.status(403).json({
          error: "pro_required",
          limit: 0,
          activeCount: 0,
          tier
        });
        return;
      }

      await upsertUser(userId);
      const limit = followLimitForTier(tier);

      let resolved: ResolvedFollowChannel;
      if (parsed.data.channel) {
        const safeFeedUrl = parsed.data.channel.platform === "youtube"
          ? assertSafeYouTubeURL(parsed.data.channel.feedUrl).toString()
          : assertSafePublicURL(parsed.data.channel.feedUrl).toString();
        const safeSourceUrl = parsed.data.channel.platform === "youtube"
          ? assertSafeYouTubeURL(parsed.data.channel.sourceUrl).toString()
          : assertSafePublicURL(parsed.data.channel.sourceUrl).toString();
        const rawArtwork = parsed.data.channel.artworkUrl?.trim();
        const safeArtworkUrl = rawArtwork ? assertSafePublicURL(rawArtwork).toString() : undefined;
        const youtubeId = parsed.data.channel.platform === "youtube" ? extractYouTubeChannelIdFromURL(safeFeedUrl) : undefined;
        const rawKey = youtubeId ? "youtube:" + youtubeId : parsed.data.channel.channelKey.trim();
        const validKeyPrefix = parsed.data.channel.platform === "youtube" ? "youtube:" : "podcast:";
        const normalizedChannelKey =
          rawKey.startsWith(validKeyPrefix) && /^[a-z0-9:._-]{6,120}$/i.test(rawKey)
            ? rawKey
            : `${validKeyPrefix}rss:${createHash("sha256").update(safeFeedUrl.toLowerCase()).digest("hex").slice(0, 24)}`;

        // Fast-fail when the user is already at their active follow limit before fetching the remote RSS feed.
        const [preExisting, preActiveCount] = await Promise.all([
          prisma.followedChannel.findUnique({
            where: {
              userId_channelKey: {
                userId,
                channelKey: normalizedChannelKey
              }
            },
            select: { enabled: true }
          }),
          prisma.followedChannel.count({
            where: { userId, enabled: true }
          })
        ]);
        if ((!preExisting || !preExisting.enabled) && preActiveCount >= limit) {
          res.status(403).json({ error: "follow_limit_reached", limit, activeCount: preActiveCount, tier });
          return;
        }

        const recentItems = await fetchRecentFeedItems({
          platform: parsed.data.channel.platform,
          feedUrl: safeFeedUrl,
          channelKey: normalizedChannelKey,
          sourceUrl: safeSourceUrl,
          limit: FOLLOWING_RECENT_METADATA_LIMIT
        });
        const latestItem = recentItems[0];
        if (parsed.data.channel.platform === "podcast" && !latestItem) {
          throw new PodcastFeedError(
            "feed_no_audio_episodes",
            "This podcast’s public RSS feed doesn’t include playable audio episodes. It may be platform-exclusive or require a paid subscription."
          );
        }
        resolved = {
          platform: parsed.data.channel.platform,
          channelKey: normalizedChannelKey,
          title: parsed.data.channel.title.trim(),
          authorName: parsed.data.channel.authorName?.trim() || undefined,
          feedUrl: safeFeedUrl,
          sourceUrl: safeSourceUrl,
          artworkUrl: safeArtworkUrl,
          latestItem: latestItem ?? undefined,
          recentItems
        };
      } else {
        resolved = await resolveFollowChannelFromURL(parsed.data.url!);
      }

      const outcome = await prisma.$transaction(async tx => {
        await acquireUserSyncTransactionLock(userId, tx);
        const existing = await tx.followedChannel.findUnique({
          where: {
            userId_channelKey: {
              userId,
              channelKey: resolved.channelKey
            }
          }
        });

        if (!existing || !existing.enabled) {
          const activeCount = await tx.followedChannel.count({
            where: { userId, enabled: true }
          });
          if (activeCount >= limit) {
            return { activeCount };
          }
        }

        const now = new Date();
        const saved = await tx.followedChannel.upsert({
          where: {
            userId_channelKey: {
              userId,
              channelKey: resolved.channelKey
            }
          },
          create: {
            userId,
            platform: resolved.platform,
            channelKey: resolved.channelKey,
            title: sanitizeUnicodeText(resolved.title),
            authorName: resolved.authorName ? sanitizeUnicodeText(resolved.authorName) : null,
            feedUrl: resolved.feedUrl,
            sourceUrl: resolved.sourceUrl,
            artworkUrl: resolved.artworkUrl ?? null,
            enabled: true,
            contentLocale,
            ...discoveryCursor(resolved.latestItem, now)
          },
          update: {
            title: sanitizeUnicodeText(resolved.title),
            authorName: resolved.authorName ? sanitizeUnicodeText(resolved.authorName) : null,
            feedUrl: resolved.feedUrl,
            sourceUrl: resolved.sourceUrl,
            artworkUrl: resolved.artworkUrl ?? null,
            enabled: true,
            contentLocale,
            ...(!existing?.enabled ? {
              ...discoveryCursor(resolved.latestItem, now),
              lastErrorCode: null,
              consecutiveFailures: 0,
              feedEtag: null,
              feedLastModified: null
            } : {})
          }
        });

        if (resolved.recentItems?.length) {
          await syncChannelMetadataLocked(tx, saved, resolved.recentItems, {
            markNew: Boolean(existing?.enabled),
            updateCursorAlways: !existing?.enabled,
            now
          });
        }

        return { existing, saved };
      }, { maxWait: 10000, timeout: 30000 });
      if (!outcome.saved) {
        res.status(403).json({ error: "follow_limit_reached", limit, activeCount: outcome.activeCount, tier });
        return;
      }
      const { existing, saved } = outcome;
      let importResult: { imported: boolean; noteId?: string; errorCode?: string } | undefined;
      if (parsed.data.importLatest) {
        importResult = await checkSingleFollowedChannel({
          channelId: saved.id,
          userId,
          resolveUserTier: deps.resolveUserTier,
          importCreditCost: deps.importCreditCost,
          initialCredits: deps.initialCredits,
          loadItems: async () => resolved.recentItems ?? [],
          forceImportLatest: true
        });
      }

      const refreshed = await prisma.followedChannel.findUnique({ where: { id: saved.id } });
      res.status(existing ? 200 : 201).json({
        channel: serializeChannel(refreshed ?? saved),
        importedLatest: importResult?.imported ?? false,
        noteId: importResult?.noteId ?? null,
        importErrorCode: importResult?.errorCode ?? null
      });
    } catch (error) {
      const targetHost = (() => {
        try { return new URL(parsed.data.url ?? parsed.data.channel?.feedUrl ?? "").hostname; } catch { return "unknown"; }
      })();
      console.error("❌ Follow channel error:", { host: targetHost, error });
      const formatted = formatFollowChannelError(error);
      res.status(422).json({
        error: "follow_channel_failed",
        ...(formatted.reason ? { reason: formatted.reason } : {}),
        message: formatted.message
      });
    }
  });

  app.patch("/following/:id", deps.requireAuth, async (req, res) => {
    const parsed = patchFollowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    const userId = req.userId as string;
    const channelId = req.params.id;
    try {
      const tier = parsed.data.enabled ? await deps.resolveUserTier(userId) : undefined;
      // Read the feed outside the user lock, then recheck its identity inside the transaction.
      const paused = tier === "pro" ? await prisma.followedChannel.findFirst({
        where: { id: channelId, userId, enabled: false }
      }) : null;
      const resumedItems = paused ? await fetchRecentFeedItems({
        platform: paused.platform === "youtube" ? "youtube" : "podcast",
        feedUrl: paused.feedUrl,
        channelKey: paused.channelKey,
        sourceUrl: paused.sourceUrl,
        limit: FOLLOWING_RECENT_METADATA_LIMIT
      }) : null;
      const latest = resumedItems?.[0] ?? null;
      if (paused?.platform === "podcast" && !latest) {
        res.status(422).json({ error: "feed_fetch_failed" });
        return;
      }
      const outcome = await prisma.$transaction(async tx => {
        await acquireUserSyncTransactionLock(userId, tx);
        const existing = await tx.followedChannel.findFirst({ where: { id: channelId, userId } });
        if (!existing) return { status: 404, body: { error: "Channel not found" } };
        if (tier && !existing.enabled) {
          const limit = followLimitForTier(tier);
          const activeCount = await tx.followedChannel.count({ where: { userId, enabled: true } });
          if (activeCount >= limit) {
            const error = tier === "pro" ? "follow_limit_reached" : "pro_required";
            return { status: 403, body: { error, activeCount, limit, tier } };
          }
        }
        const resuming = parsed.data.enabled && !existing.enabled;
        if (resuming && (!paused || paused.feedUrl !== existing.feedUrl || paused.updatedAt.getTime() !== existing.updatedAt.getTime())) {
          return { status: 409, body: { error: "channel_changed" } };
        }
        const now = new Date();
        const updated = await tx.followedChannel.update({
          where: { id: existing.id },
          data: {
            enabled: parsed.data.enabled,
            ...(resuming ? {
              ...discoveryCursor(latest ?? undefined, now),
              lastErrorCode: null,
              consecutiveFailures: 0,
              feedEtag: null,
              feedLastModified: null
            } : {})
          }
        });
        if (resuming && resumedItems?.length) {
          await syncChannelMetadataLocked(tx, updated, resumedItems, {
            markNew: false,
            updateCursorAlways: true,
            now
          });
        }
        const result = serializeChannel(updated);
        if (!updated.enabled && updated.platform === "youtube") {
          const latestVideo = await tx.followedChannelItem.findFirst({
            where: { userId, channelKey: updated.channelKey, position: 0, payload: { path: ["videosOnly"], equals: true } }
          });
          if (!latestVideo) result.lastSeenItemTitle = null;
        }
        return { status: 200, body: { channel: result } };
      }, { maxWait: 10000, timeout: 30000 });
      res.status(outcome.status).json(outcome.body);
    } catch (error) {
      console.error("❌ Toggle followed channel error:", error);
      res.status(500).json({ error: "Failed to update followed channel" });
    }
  });

  app.delete("/following/:id", deps.requireAuth, async (req, res) => {
    const userId = req.userId as string;
    const channelId = req.params.id;
    try {
      const removed = await prisma.$transaction(async tx => {
        await acquireUserSyncTransactionLock(userId, tx);
        const channel = await tx.followedChannel.findFirst({ where: { id: channelId, userId } });
        if (!channel) return false;
        await tx.followedChannelItem.deleteMany({
          where: { userId, channelKey: channel.channelKey, status: { in: ["pending", "metadata", "skipped"] } }
        });
        await tx.followedChannel.delete({ where: { id: channel.id } });
        return true;
      });
      if (!removed) {
        res.status(404).json({ error: "Channel not found" });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      console.error("❌ Delete followed channel error:", error);
      res.status(500).json({ error: "Failed to delete followed channel" });
    }
  });

  app.post("/following/:id/check", deps.requireAuth, async (req, res) => {
    const userId = req.userId as string;
    const channelId = req.params.id;
    try {
      const existing = await prisma.followedChannel.findFirst({
        where: { id: channelId, userId }
      });
      if (!existing) {
        res.status(404).json({ error: "Channel not found" });
        return;
      }

      const tier = await deps.resolveUserTier(userId);
      if (tier !== "pro") {
        res.status(403).json({
          error: "pro_required",
          limit: 0,
          tier
        });
        return;
      }

      const result = await checkSingleFollowedChannel({
        channelId: existing.id,
        userId,
        resolveUserTier: deps.resolveUserTier,
        importCreditCost: deps.importCreditCost,
        initialCredits: deps.initialCredits
      });
      const [refreshed, summarize] = await Promise.all([
        prisma.followedChannel.findUnique({ where: { id: existing.id } }),
        channelSummaries(userId)
      ]);
      res.json({
        ...result,
        channel: refreshed ? summarize(refreshed) : null
      });
    } catch (error) {
      console.error("❌ Check followed channel error:", error);
      res.status(500).json({ error: "Failed to check followed channel" });
    }
  });

  app.get("/following/:id/episodes", deps.requireAuth, async (req, res) => {
    const userId = req.userId as string;
    const channelId = req.params.id;
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";

    try {
      let channel = await prisma.followedChannel.findFirst({
        where: { id: channelId, userId }
      });
      if (!channel) {
        res.status(404).json({ error: "Channel not found" });
        return;
      }

      const platform = channel.platform === "youtube" ? "youtube" : "podcast";
      const visible = {
        userId, channelKey: channel.channelKey,
        ...(platform === "youtube" ? {
          payload: { path: ["videosOnly"], equals: true },
          position: { lt: FOLLOWING_RECENT_METADATA_LIMIT }
        } : {})
      };
      let refreshErrorCode: string | null = null;
      if (forceRefresh || !(await prisma.followedChannelItem.findFirst({ where: visible, select: { id: true } }))) {
        if (channel.enabled) {
          const result = await checkSingleFollowedChannel({
            channelId, userId, resolveUserTier: deps.resolveUserTier,
            importCreditCost: deps.importCreditCost, initialCredits: deps.initialCredits
          });
          refreshErrorCode = result.errorCode ?? null;
          const updated = await prisma.followedChannel.findFirst({ where: { id: channelId, userId } });
          if (!updated) {
            res.status(404).json({ error: "Channel not found" });
            return;
          }
          channel = updated;
        }
      }

      const storedRows = await prisma.followedChannelItem.findMany({ where: visible });
      if (refreshErrorCode && !storedRows.length) {
        res.status(refreshErrorCode === "pro_required" ? 403 : 503).json({ error: refreshErrorCode });
        return;
      }
      if (platform === "youtube" && !storedRows.length) channel.lastSeenItemTitle = null;
      const sortedRows = storedRows
        .sort((a, b) => {
          if (platform === "youtube") return a.position - b.position;
          return publishedTimestampMs(b.payload) - publishedTimestampMs(a.payload) || a.position - b.position;
        })
        .slice(0, FOLLOWING_RECENT_METADATA_LIMIT);

      const noteIds = sortedRows
        .map((row) => row.noteId)
        .filter((id): id is string => typeof id === "string" && id.length > 0);
      const notes = noteIds.length > 0
        ? await prisma.note.findMany({
            where: { userId, id: { in: noteIds } },
            select: { id: true, importStatus: true, importErrorCode: true, deletedAt: true }
          })
        : [];
      const noteById = new Map(notes.map((note) => [note.id, note]));

      const episodes = sortedRows.map((row) => serializeFollowedEpisode(row, platform, noteById));

      // Mark viewed items as no longer new so the channel badge clears after visiting.
      const newlyViewed = sortedRows.filter((row) => Boolean((row.payload as { isNew?: boolean } | null)?.isNew));
      if (newlyViewed.length > 0) {
        await Promise.all(
          newlyViewed.map((row) => {
            const payload = (row.payload ?? {}) as Record<string, unknown>;
            return prisma.followedChannelItem.updateMany({
              where: { id: row.id, payload: { equals: row.payload! } },
              data: { payload: JSON.parse(JSON.stringify(sanitizeJsonValue({ ...payload, isNew: false }))) }
            });
          })
        );
      }

      res.json({
        channel: serializeChannel(channel, 0),
        episodes,
        ...(refreshErrorCode ? { refreshErrorCode } : {})
      });
    } catch (error) {
      console.error("❌ List followed channel episodes error:", error);
      res.status(500).json({ error: "Failed to load channel episodes" });
    }
  });

  app.post("/following/:id/episodes/:itemId/transcribe", deps.requireAuth, async (req, res) => {
    const userId = req.userId as string;
    const channelId = req.params.id;
    const itemId = req.params.itemId;
    const contentLocale = normalizeLinkImportContentLocale(
      typeof req.body?.contentLocale === "string"
        ? req.body.contentLocale
        : preferredLanguageFromHeader(req.headers["accept-language"])
    );

    try {
      const outcome = await transcribeFollowedChannelItem({
        userId,
        channelId,
        itemId,
        resolveUserTier: deps.resolveUserTier,
        importCreditCost: deps.importCreditCost,
        initialCredits: deps.initialCredits,
        contentLocale
      });
      res.json(outcome);
    } catch (error) {
      if (error instanceof FollowedEpisodeTranscribeError) {
        res.status(error.statusCode).json({
          error: error.errorCode,
          reason: error.errorCode,
          message: error.message
        });
        return;
      }
      if (error instanceof LinkImportInsufficientCreditsError) {
        res.status(402).json({
          error: "insufficient_credits",
          reason: "insufficient_credits",
          message: "Not enough credits to transcribe this episode."
        });
        return;
      }
      console.error("❌ Transcribe followed episode error:", error);
      res.status(500).json({ error: "Failed to start transcription" });
    }
  });
}
