import { randomUUID } from "node:crypto";
import fetch, { type RequestInit, type Response } from "node-fetch";
import { z } from "zod";

const APIFY_API_BASE_URL = "https://api.apify.com/v2";
const TERMINAL_RUN_STATUSES = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
const DEFAULT_MAX_SLIDESHOW_IMAGES = 10;
const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;

const apifyRunSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  defaultDatasetId: z.string().min(1).optional().nullable(),
  defaultKeyValueStoreId: z.string().min(1).optional().nullable(),
  defaultRequestQueueId: z.string().min(1).optional().nullable()
}).passthrough();

const apifyRunResponseSchema = z.object({
  data: apifyRunSchema
});

const apifySlideshowEntrySchema = z.union([
  z.string().url(),
  z.object({
    tiktokLink: z.string().url().optional().nullable(),
    downloadLink: z.string().url().optional().nullable(),
    url: z.string().url().optional().nullable()
  }).passthrough()
]);

const apifyTikTokItemSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().nullable(),
  text: z.string().optional().nullable(),
  webVideoUrl: z.string().url().optional().nullable(),
  error: z.string().optional().nullable(),
  errorCode: z.string().optional().nullable(),
  isSlideshow: z.boolean().optional().nullable(),
  slideshowImageLinks: z.array(apifySlideshowEntrySchema).optional().nullable(),
  mediaUrls: z.array(z.string().url()).optional().nullable(),
  authorMeta: z.object({
    name: z.string().optional().nullable(),
    nickName: z.string().optional().nullable()
  }).passthrough().optional().nullable(),
  videoMeta: z.object({
    duration: z.number().nonnegative().optional().nullable(),
    downloadAddr: z.string().url().optional().nullable()
  }).passthrough().optional().nullable()
}).passthrough();

const apifyStoreListSchema = z.object({
  data: z.object({
    items: z.array(z.object({
      id: z.string().min(1),
      name: z.string().optional().nullable()
    }).passthrough())
  }).passthrough()
});

type ApifyRun = z.infer<typeof apifyRunSchema>;

export type ApifyTikTokOptions = {
  token: string;
  actorID: string;
  timeoutMs: number;
  maxBytes: number;
  maxTotalChargeUSD: number;
  maxImages?: number;
};

export type ApifyTikTokMetadata = {
  resolvedURL?: string;
  videoID?: string;
  title?: string;
  authorName?: string;
  authorUniqueID?: string;
};

export type ApifyTikTokDatasetResult =
  | {
      kind: "images";
      imageURLs: string[];
      videoID?: string;
      metadata: ApifyTikTokMetadata;
    }
  | {
      kind: "video";
      mediaURL: string;
      videoID?: string;
      durationSec?: number;
      metadata: ApifyTikTokMetadata;
    };

export type ApifyTikTokMedia =
  | {
      kind: "images";
      images: Array<{ bytes: Buffer; mimeType: string }>;
      metadata: ApifyTikTokMetadata;
    }
  | {
      kind: "video";
      bytes: Buffer;
      mimeType: string;
      fileName?: string;
      durationSec?: number;
      metadata: ApifyTikTokMetadata;
    };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function collectUniqueURLs(candidates: Array<string | null | undefined>, maxCount: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= maxCount) break;
  }
  return result;
}

export function parseApifyTikTokDataset(
  payload: unknown,
  maxImages = DEFAULT_MAX_SLIDESHOW_IMAGES
): ApifyTikTokDatasetResult {
  const items = z.array(apifyTikTokItemSchema).parse(payload);
  const item = items[0];
  if (!item) {
    throw new Error("Apify returned no TikTok result");
  }
  if (item.error || item.errorCode) {
    throw new Error(`Apify TikTok result failed: ${item.errorCode || item.error || "unknown"}`);
  }

  const videoID = item.id == null ? undefined : normalizeOptionalString(String(item.id));
  const authorHandle = normalizeOptionalString(item.authorMeta?.name);
  const authorDisplayName = normalizeOptionalString(item.authorMeta?.nickName);
  const metadata: ApifyTikTokMetadata = {
    resolvedURL: normalizeOptionalString(item.webVideoUrl),
    videoID,
    title: normalizeOptionalString(item.text),
    authorName: authorDisplayName ?? authorHandle,
    authorUniqueID: authorHandle
  };

  const slideshowURLs = collectUniqueURLs(
    (item.slideshowImageLinks ?? []).map((entry) => {
      if (typeof entry === "string") return entry;
      return entry.downloadLink || entry.tiktokLink || entry.url;
    }),
    Math.max(1, maxImages)
  );
  if (slideshowURLs.length > 0) {
    return {
      kind: "images",
      imageURLs: slideshowURLs,
      videoID,
      metadata
    };
  }

  const mediaURL = item.mediaUrls?.[0] || item.videoMeta?.downloadAddr;
  if (mediaURL) {
    return {
      kind: "video",
      mediaURL,
      videoID,
      durationSec: item.videoMeta?.duration ?? undefined,
      metadata
    };
  }

  throw new Error("Apify TikTok result did not include downloadable media");
}

export function extractApifyStoreID(mediaURL: string): string | undefined {
  try {
    const parsed = new URL(mediaURL);
    if (parsed.protocol !== "https:" || parsed.hostname !== "api.apify.com") {
      return undefined;
    }
    const match = parsed.pathname.match(/^\/v2\/key-value-stores\/([^/]+)\/records\//);
    return match?.[1] ? decodeURIComponent(match[1]) : undefined;
  } catch {
    return undefined;
  }
}

export function shouldSendApifyTikTokAuthorization(mediaURL: string): boolean {
  try {
    const parsed = new URL(mediaURL);
    return parsed.protocol === "https:" && parsed.hostname === "api.apify.com";
  } catch {
    return false;
  }
}

export function isTrustedApifyTikTokMediaURL(mediaURL: string): boolean {
  try {
    const parsed = new URL(mediaURL);
    if (parsed.protocol !== "https:") {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return hostname === "api.apify.com" || [
      "tiktok.com",
      "tiktokcdn.com",
      "tiktokcdn-us.com",
      "tiktokcdn-eu.com",
      "tiktokv.com",
      "byteoversea.com",
      "ibytedtos.com",
      "ibyteimg.com",
      "muscdn.com"
    ].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function makeApifyTikTokRequestHeaders(
  mediaURL: string,
  token: string
): Record<string, string> {
  return {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    Accept: "*/*",
    ...(shouldSendApifyTikTokAuthorization(mediaURL)
      ? { Authorization: `Bearer ${token}` }
      : {})
  };
}

export async function fetchTikTokMediaWithApify(
  sourceURL: string,
  options: ApifyTikTokOptions,
  mode: "slideshow" | "video",
  fetchImpl: FetchLike = fetch
): Promise<ApifyTikTokMedia> {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Apify token is missing");
  }

  const storeName = `chillscript-tiktok-${randomUUID()}`;
  const deadline = Date.now() + Math.max(1_000, options.timeoutMs);
  let run: ApifyRun | undefined;
  let downloadedMediaURLs: string[] = [];

  try {
    run = await startApifyRun(sourceURL, storeName, mode, options, deadline, fetchImpl);
    run = await waitForApifyRun(run, options, deadline, fetchImpl);
    if (run.status !== "SUCCEEDED") {
      throw new Error(`Apify TikTok run ended with status ${run.status}`);
    }
    if (!run.defaultDatasetId) {
      throw new Error("Apify TikTok run did not provide a dataset");
    }

    const dataset = await apifyJSON(
      `/datasets/${encodeURIComponent(run.defaultDatasetId)}/items?clean=true&limit=1`,
      options,
      deadline,
      undefined,
      fetchImpl
    );
    const resolved = parseApifyTikTokDataset(dataset, options.maxImages ?? DEFAULT_MAX_SLIDESHOW_IMAGES);

    if (resolved.kind === "images") {
      downloadedMediaURLs = resolved.imageURLs;
      const images = await downloadApifyImages(resolved.imageURLs, options, deadline, fetchImpl);
      return {
        kind: "images",
        images,
        metadata: resolved.metadata
      };
    }

    downloadedMediaURLs = [resolved.mediaURL];
    const downloaded = await downloadApifyMedia(resolved.mediaURL, options, deadline, options.maxBytes, "video/mp4", fetchImpl);
    return {
      kind: "video",
      ...downloaded,
      fileName: fileNameFromMediaURL(resolved.mediaURL, resolved.videoID),
      durationSec: resolved.durationSec,
      metadata: resolved.metadata
    };
  } finally {
    await cleanupApifyRun(run, storeName, downloadedMediaURLs, mode === "video", options, fetchImpl);
  }
}

async function downloadApifyImages(
  imageURLs: string[],
  options: ApifyTikTokOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<Array<{ bytes: Buffer; mimeType: string }>> {
  const maxTotalBytes = Math.min(options.maxBytes, DEFAULT_MAX_TOTAL_IMAGE_BYTES);
  const maxSingleBytes = Math.min(options.maxBytes, DEFAULT_MAX_IMAGE_BYTES);
  const images: Array<{ bytes: Buffer; mimeType: string }> = [];
  let totalBytes = 0;
  let lastError: unknown;

  for (const imageURL of imageURLs) {
    if (totalBytes >= maxTotalBytes) break;
    try {
      const remaining = Math.min(maxSingleBytes, maxTotalBytes - totalBytes);
      const downloaded = await downloadApifyMedia(imageURL, options, deadline, remaining, "image/jpeg", fetchImpl);
      if (!downloaded.mimeType.startsWith("image/")) {
        continue;
      }
      totalBytes += downloaded.bytes.byteLength;
      images.push(downloaded);
    } catch (error) {
      lastError = error;
    }
  }

  if (images.length === 0) {
    throw new Error(`Apify TikTok slideshow images could not be downloaded: ${String(lastError ?? "no images")}`);
  }
  return images;
}

async function startApifyRun(
  sourceURL: string,
  storeName: string,
  mode: "slideshow" | "video",
  options: ApifyTikTokOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<ApifyRun> {
  const actorID = normalizeActorID(options.actorID);
  const query = new URLSearchParams({
    maxItems: "1",
    maxTotalChargeUsd: String(options.maxTotalChargeUSD),
    restartOnError: "false"
  });
  const body = mode === "video"
    ? {
        postURLs: [sourceURL],
        scrapeRelatedVideos: false,
        shouldDownloadVideos: true,
        shouldDownloadCovers: false,
        shouldDownloadSlideshowImages: false,
        downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES",
        videoKvStoreIdOrName: storeName
      }
    : {
        postURLs: [sourceURL],
        scrapeRelatedVideos: false,
        shouldDownloadVideos: false,
        shouldDownloadCovers: false,
        shouldDownloadSlideshowImages: false,
        downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES"
      };

  const payload = await apifyJSON(
    `/acts/${actorID}/runs?${query.toString()}`,
    options,
    deadline,
    {
      method: "POST",
      body: JSON.stringify(body)
    },
    fetchImpl
  );
  return apifyRunResponseSchema.parse(payload).data;
}

async function waitForApifyRun(
  initialRun: ApifyRun,
  options: ApifyTikTokOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<ApifyRun> {
  let run = initialRun;
  while (!TERMINAL_RUN_STATUSES.has(run.status)) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error("Apify TikTok run timed out");
    }

    const waitSeconds = Math.max(1, Math.min(30, Math.floor(remainingMs / 1_000)));
    const payload = await apifyJSON(
      `/actor-runs/${encodeURIComponent(run.id)}?waitForFinish=${waitSeconds}`,
      options,
      deadline,
      undefined,
      fetchImpl
    );
    run = apifyRunResponseSchema.parse(payload).data;
  }
  return run;
}

async function downloadApifyMedia(
  mediaURL: string,
  options: ApifyTikTokOptions,
  deadline: number,
  maxBytes: number,
  fallbackMimeType: string,
  fetchImpl: FetchLike
): Promise<{ bytes: Buffer; mimeType: string }> {
  if (!isTrustedApifyTikTokMediaURL(mediaURL)) {
    throw new Error("Apify returned an untrusted TikTok media URL");
  }

  const headers = makeApifyTikTokRequestHeaders(mediaURL, options.token);
  const response = await fetchWithDeadline(
    mediaURL,
    options,
    deadline,
    { headers, redirect: "follow" },
    false,
    fetchImpl
  );
  if (response.url && !isTrustedApifyTikTokMediaURL(response.url)) {
    throw new Error("Apify TikTok media redirected to an untrusted host");
  }
  if (!response.ok) {
    throw new Error(`Apify TikTok media HTTP ${response.status}`);
  }

  const declaredLength = Number(response.headers.get("content-length") || "0");
  if (declaredLength > maxBytes) {
    throw new Error(`Media exceeded ${maxBytes} bytes`);
  }

  const chunks: Buffer[] = [];
  let byteLength = 0;
  const responseBody = response.body as any;
  if (responseBody && typeof responseBody[Symbol.asyncIterator] === "function") {
    for await (const chunk of responseBody) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      byteLength += bytes.byteLength;
      if (byteLength > maxBytes) {
        responseBody.destroy?.();
        throw new Error(`Media exceeded ${maxBytes} bytes`);
      }
      chunks.push(bytes);
    }
    return {
      bytes: Buffer.concat(chunks, byteLength),
      mimeType: response.headers.get("content-type")?.split(";")[0]?.trim() || fallbackMimeType
    };
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) {
    throw new Error(`Media exceeded ${maxBytes} bytes`);
  }
  return {
    bytes,
    mimeType: response.headers.get("content-type")?.split(";")[0]?.trim() || fallbackMimeType
  };
}

async function cleanupApifyRun(
  run: ApifyRun | undefined,
  storeName: string,
  mediaURLs: string[],
  usedNamedKvStore: boolean,
  options: ApifyTikTokOptions,
  fetchImpl: FetchLike
): Promise<void> {
  if (!run) return;

  if (!TERMINAL_RUN_STATUSES.has(run.status)) {
    await bestEffortApifyRequest(
      `/actor-runs/${encodeURIComponent(run.id)}/abort`,
      options,
      { method: "POST" },
      fetchImpl
    );
  }

  const mediaStoreIDs = mediaURLs
    .map((url) => extractApifyStoreID(url))
    .filter((value): value is string => Boolean(value));
  if (usedNamedKvStore && mediaStoreIDs.length === 0) {
    const namedStoreID = await findApifyStoreID(storeName, options, fetchImpl);
    if (namedStoreID) mediaStoreIDs.push(namedStoreID);
  }

  const keyValueStoreIDs = new Set([
    ...mediaStoreIDs,
    run.defaultKeyValueStoreId ?? undefined
  ].filter((value): value is string => Boolean(value)));

  const cleanupRequests: Promise<void>[] = [];
  for (const storeID of keyValueStoreIDs) {
    cleanupRequests.push(bestEffortApifyRequest(
      `/key-value-stores/${encodeURIComponent(storeID)}`,
      options,
      { method: "DELETE" },
      fetchImpl
    ));
  }
  if (run.defaultDatasetId) {
    cleanupRequests.push(bestEffortApifyRequest(
      `/datasets/${encodeURIComponent(run.defaultDatasetId)}`,
      options,
      { method: "DELETE" },
      fetchImpl
    ));
  }
  if (run.defaultRequestQueueId) {
    cleanupRequests.push(bestEffortApifyRequest(
      `/request-queues/${encodeURIComponent(run.defaultRequestQueueId)}`,
      options,
      { method: "DELETE" },
      fetchImpl
    ));
  }
  await Promise.all(cleanupRequests);
  await bestEffortApifyRequest(
    `/actor-runs/${encodeURIComponent(run.id)}`,
    options,
    { method: "DELETE" },
    fetchImpl
  );
}

async function findApifyStoreID(
  storeName: string,
  options: ApifyTikTokOptions,
  fetchImpl: FetchLike
): Promise<string | undefined> {
  try {
    const payload = await apifyJSON(
      "/key-value-stores?limit=100&desc=1&ownership=ownedByMe",
      options,
      Date.now() + Math.min(15_000, options.timeoutMs),
      undefined,
      fetchImpl
    );
    const stores = apifyStoreListSchema.parse(payload).data.items;
    return stores.find((store) => store.name === storeName)?.id;
  } catch {
    return undefined;
  }
}

async function bestEffortApifyRequest(
  path: string,
  options: ApifyTikTokOptions,
  init: RequestInit | undefined,
  fetchImpl: FetchLike
): Promise<void> {
  try {
    await fetchWithDeadline(
      `${APIFY_API_BASE_URL}${path}`,
      options,
      Date.now() + Math.min(15_000, options.timeoutMs),
      init,
      true,
      fetchImpl
    );
  } catch {
    // Cleanup is best-effort and must never mask the transcription result.
  }
}

async function apifyJSON(
  path: string,
  options: ApifyTikTokOptions,
  deadline: number,
  init: RequestInit | undefined,
  fetchImpl: FetchLike
): Promise<unknown> {
  const response = await fetchWithDeadline(
    `${APIFY_API_BASE_URL}${path}`,
    options,
    deadline,
    {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {})
      }
    },
    true,
    fetchImpl
  );
  if (!response.ok) {
    throw new Error(`Apify HTTP ${response.status}`);
  }
  return await response.json();
}

async function fetchWithDeadline(
  url: string,
  options: ApifyTikTokOptions,
  deadline: number,
  init: RequestInit | undefined,
  includeAuthorization: boolean,
  fetchImpl: FetchLike
): Promise<Response> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    throw new Error("Apify TikTok request timed out");
  }

  return await fetchImpl(url, {
    ...init,
    headers: {
      ...(includeAuthorization ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(init?.headers || {})
    },
    timeout: remainingMs
  });
}

function normalizeActorID(actorID: string): string {
  const normalized = actorID.trim();
  if (!/^[A-Za-z0-9_-]+~[A-Za-z0-9_-]+$/.test(normalized)) {
    throw new Error("Apify actor ID is invalid");
  }
  return normalized;
}

function fileNameFromMediaURL(mediaURL: string, videoID?: string): string {
  try {
    const name = decodeURIComponent(new URL(mediaURL).pathname.split("/").pop() || "").trim();
    if (name && /\.[A-Za-z0-9]{2,5}$/.test(name)) {
      return name;
    }
  } catch {
    // Fall through to a stable local filename.
  }
  return `tiktok-${videoID || "video"}.mp4`;
}
