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

const apifyInstagramChildPostSchema = z.object({
  type: z.string().optional().nullable(),
  videoUrl: z.string().url().optional().nullable(),
  videoDuration: z.number().nonnegative().optional().nullable(),
  displayUrl: z.string().url().optional().nullable()
}).passthrough();

const apifyInstagramItemSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().nullable(),
  shortCode: z.string().optional().nullable(),
  type: z.string().optional().nullable(),
  url: z.string().url().optional().nullable(),
  caption: z.string().optional().nullable(),
  ownerFullName: z.string().optional().nullable(),
  ownerUsername: z.string().optional().nullable(),
  videoUrl: z.string().url().optional().nullable(),
  videoDuration: z.number().nonnegative().optional().nullable(),
  displayUrl: z.string().url().optional().nullable(),
  images: z.array(z.string().url()).optional().nullable(),
  childPosts: z.array(apifyInstagramChildPostSchema).optional().nullable(),
  error: z.string().optional().nullable(),
  errorDescription: z.string().optional().nullable()
}).passthrough();

type ApifyRun = z.infer<typeof apifyRunSchema>;

export type ApifyInstagramOptions = {
  token: string;
  actorID: string;
  timeoutMs: number;
  maxBytes: number;
  maxTotalChargeUSD: number;
  maxImages?: number;
};

export type ApifyInstagramMetadata = {
  resolvedURL?: string;
  videoID?: string;
  title?: string;
  authorName?: string;
  authorUniqueID?: string;
};

export type ApifyInstagramDatasetResult =
  | {
      kind: "video";
      mediaURL: string;
      videoID?: string;
      durationSec?: number;
      metadata: ApifyInstagramMetadata;
    }
  | {
      kind: "images";
      imageURLs: string[];
      videoID?: string;
      metadata: ApifyInstagramMetadata;
    };

export type ApifyInstagramVideoMedia = {
  kind: "video";
  bytes: Buffer;
  mimeType: string;
  fileName?: string;
  durationSec?: number;
  metadata: ApifyInstagramMetadata;
};

export type ApifyInstagramImageMedia = {
  kind: "images";
  images: Array<{ bytes: Buffer; mimeType: string }>;
  metadata: ApifyInstagramMetadata;
};

export type ApifyInstagramMedia = ApifyInstagramVideoMedia | ApifyInstagramImageMedia;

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

export function parseApifyInstagramDataset(
  payload: unknown,
  maxImages = DEFAULT_MAX_SLIDESHOW_IMAGES
): ApifyInstagramDatasetResult {
  const items = z.array(apifyInstagramItemSchema).parse(payload);
  const item = items[0];
  if (!item) {
    throw new Error("Apify returned no Instagram result");
  }
  if (item.error || item.errorDescription) {
    const detail = [item.error, item.errorDescription].filter(Boolean).join(": ");
    throw new Error(`Apify Instagram result failed: ${detail || "unknown"}`);
  }

  const shortCode = normalizeOptionalString(item.shortCode);
  const videoID = shortCode ?? (item.id == null ? undefined : normalizeOptionalString(String(item.id)));
  const ownerUsername = normalizeOptionalString(item.ownerUsername);
  const ownerFullName = normalizeOptionalString(item.ownerFullName);
  const metadata: ApifyInstagramMetadata = {
    resolvedURL: normalizeOptionalString(item.url),
    videoID,
    title: normalizeOptionalString(item.caption),
    authorName: ownerFullName ?? ownerUsername,
    authorUniqueID: ownerUsername
  };

  const childVideo = item.childPosts?.find((child) => Boolean(child.videoUrl));
  const mediaURL = item.videoUrl || childVideo?.videoUrl;
  if (mediaURL) {
    return {
      kind: "video",
      mediaURL,
      videoID,
      durationSec: item.videoDuration ?? childVideo?.videoDuration ?? undefined,
      metadata
    };
  }

  const imageURLs = collectUniqueURLs(
    [
      ...(item.images ?? []),
      ...(item.childPosts?.map((child) => child.displayUrl) ?? []),
      item.displayUrl
    ],
    Math.max(1, maxImages)
  );
  if (imageURLs.length > 0) {
    return {
      kind: "images",
      imageURLs,
      videoID,
      metadata
    };
  }

  throw new Error("Apify Instagram result did not include downloadable media");
}

export function shouldSendApifyAuthorization(mediaURL: string): boolean {
  try {
    const parsed = new URL(mediaURL);
    return parsed.protocol === "https:" && parsed.hostname === "api.apify.com";
  } catch {
    return false;
  }
}

export function isTrustedApifyInstagramMediaURL(mediaURL: string): boolean {
  try {
    const parsed = new URL(mediaURL);
    if (parsed.protocol !== "https:") {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return hostname === "api.apify.com" || [
      "cdninstagram.com",
      "fbcdn.net",
      "instagram.com"
    ].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function makeApifyMediaRequestHeaders(
  mediaURL: string,
  token: string
): Record<string, string> {
  return {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    Accept: "*/*",
    ...(shouldSendApifyAuthorization(mediaURL)
      ? { Authorization: `Bearer ${token}` }
      : {})
  };
}

export async function fetchInstagramMediaWithApify(
  sourceURL: string,
  options: ApifyInstagramOptions,
  fetchImpl: FetchLike = fetch
): Promise<ApifyInstagramMedia> {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Apify token is missing");
  }

  const deadline = Date.now() + Math.max(1_000, options.timeoutMs);
  let run: ApifyRun | undefined;

  try {
    run = await startApifyRun(sourceURL, options, deadline, fetchImpl);
    run = await waitForApifyRun(run, options, deadline, fetchImpl);
    if (run.status !== "SUCCEEDED") {
      throw new Error(`Apify Instagram run ended with status ${run.status}`);
    }
    if (!run.defaultDatasetId) {
      throw new Error("Apify Instagram run did not provide a dataset");
    }

    const dataset = await apifyJSON(
      `/datasets/${encodeURIComponent(run.defaultDatasetId)}/items?clean=true&limit=1`,
      options,
      deadline,
      undefined,
      fetchImpl
    );
    const resolved = parseApifyInstagramDataset(dataset, options.maxImages ?? DEFAULT_MAX_SLIDESHOW_IMAGES);

    if (resolved.kind === "video") {
      const downloaded = await downloadApifyMedia(resolved.mediaURL, options, deadline, options.maxBytes, "video/mp4", fetchImpl);
      return {
        kind: "video",
        ...downloaded,
        fileName: fileNameFromMediaURL(resolved.mediaURL, resolved.videoID),
        durationSec: resolved.durationSec,
        metadata: resolved.metadata
      };
    }

    const images = await downloadApifyImages(resolved.imageURLs, options, deadline, fetchImpl);
    return {
      kind: "images",
      images,
      metadata: resolved.metadata
    };
  } finally {
    await cleanupApifyRun(run, options, fetchImpl);
  }
}

export async function downloadInstagramVideoWithApify(
  sourceURL: string,
  options: ApifyInstagramOptions,
  fetchImpl: FetchLike = fetch
): Promise<ApifyInstagramVideoMedia> {
  const result = await fetchInstagramMediaWithApify(sourceURL, options, fetchImpl);
  if (result.kind !== "video") {
    throw new Error("Apify Instagram result did not include a downloadable video");
  }
  return result;
}

async function downloadApifyImages(
  imageURLs: string[],
  options: ApifyInstagramOptions,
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
    throw new Error(`Apify Instagram images could not be downloaded: ${String(lastError ?? "no images")}`);
  }
  return images;
}

async function startApifyRun(
  sourceURL: string,
  options: ApifyInstagramOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<ApifyRun> {
  const actorID = normalizeActorID(options.actorID);
  const query = new URLSearchParams({
    maxItems: "1",
    maxTotalChargeUsd: String(options.maxTotalChargeUSD),
    restartOnError: "false"
  });
  const payload = await apifyJSON(
    `/acts/${actorID}/runs?${query.toString()}`,
    options,
    deadline,
    {
      method: "POST",
      body: JSON.stringify({
        directUrls: [sourceURL],
        resultsType: "posts",
        resultsLimit: 1
      })
    },
    fetchImpl
  );
  return apifyRunResponseSchema.parse(payload).data;
}

async function waitForApifyRun(
  initialRun: ApifyRun,
  options: ApifyInstagramOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<ApifyRun> {
  let run = initialRun;
  while (!TERMINAL_RUN_STATUSES.has(run.status)) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error("Apify Instagram run timed out");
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
  options: ApifyInstagramOptions,
  deadline: number,
  maxBytes: number,
  fallbackMimeType: string,
  fetchImpl: FetchLike
): Promise<{ bytes: Buffer; mimeType: string }> {
  if (!isTrustedApifyInstagramMediaURL(mediaURL)) {
    throw new Error("Apify returned an untrusted Instagram media URL");
  }

  const headers = makeApifyMediaRequestHeaders(mediaURL, options.token);
  const response = await fetchWithDeadline(
    mediaURL,
    options,
    deadline,
    { headers, redirect: "follow" },
    false,
    fetchImpl
  );
  if (response.url && !isTrustedApifyInstagramMediaURL(response.url)) {
    throw new Error("Apify Instagram media redirected to an untrusted host");
  }
  if (!response.ok) {
    throw new Error(`Apify Instagram media HTTP ${response.status}`);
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
  options: ApifyInstagramOptions,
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

  const cleanupRequests: Promise<void>[] = [];
  if (run.defaultKeyValueStoreId) {
    cleanupRequests.push(bestEffortApifyRequest(
      `/key-value-stores/${encodeURIComponent(run.defaultKeyValueStoreId)}`,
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

async function bestEffortApifyRequest(
  path: string,
  options: ApifyInstagramOptions,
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
  options: ApifyInstagramOptions,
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
  options: ApifyInstagramOptions,
  deadline: number,
  init: RequestInit | undefined,
  includeAuthorization: boolean,
  fetchImpl: FetchLike
): Promise<Response> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    throw new Error("Apify Instagram request timed out");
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
  return `instagram-${videoID || "video"}.mp4`;
}
