import fetch, { type RequestInit, type Response } from "node-fetch";
import { z } from "zod";

const APIFY_API_BASE_URL = "https://api.apify.com/v2";
const TERMINAL_RUN_STATUSES = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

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

const apifyYouTubeSubtitleTrackSchema = z.object({
  language: z.string().optional().nullable(),
  lang: z.string().optional().nullable(),
  type: z.string().optional().nullable(),
  plaintext: z.string().optional().nullable(),
  srt: z.string().optional().nullable(),
  vtt: z.string().optional().nullable(),
  xml: z.string().optional().nullable(),
  text: z.string().optional().nullable()
}).passthrough();

const apifyYouTubeItemSchema = z.object({
  id: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  url: z.string().url().optional().nullable(),
  channelName: z.string().optional().nullable(),
  channelUsername: z.string().optional().nullable(),
  channelUrl: z.string().url().optional().nullable(),
  duration: z.union([z.string(), z.number()]).optional().nullable(),
  subtitles: z.union([
    z.string(),
    z.array(apifyYouTubeSubtitleTrackSchema)
  ]).optional().nullable(),
  transcript: z.union([
    z.string(),
    z.array(apifyYouTubeSubtitleTrackSchema)
  ]).optional().nullable(),
  text: z.string().optional().nullable(),
  error: z.string().optional().nullable(),
  errorMessage: z.string().optional().nullable()
}).passthrough();

type ApifyRun = z.infer<typeof apifyRunSchema>;
type ApifySubtitleTrack = z.infer<typeof apifyYouTubeSubtitleTrackSchema>;

export type ApifyYouTubeOptions = {
  token: string;
  actorID: string;
  timeoutMs: number;
  maxTotalChargeUSD: number;
  preferredLanguages?: string[];
};

export type ApifyYouTubeMetadata = {
  resolvedURL?: string;
  videoID?: string;
  title?: string;
  authorName?: string;
  authorUniqueID?: string;
  durationSec?: number;
};

export type ApifyYouTubeSubtitleResult = {
  text: string;
  language?: string;
  mimeType: string;
  metadata: ApifyYouTubeMetadata;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeLanguageTag(language?: string | null): string {
  return language?.trim().replace(/_/g, "-").toLowerCase().replace(/-orig$/u, "") ?? "";
}

function baseLanguage(language: string): string {
  return language.split("-")[0] ?? language;
}

function parseDurationSeconds(value: string | number | null | undefined): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parts = trimmed.split(":").map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) {
    return undefined;
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function decodeHTMLEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, "\"");
}

function stripSrtOrVtt(raw: string): string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (line === "WEBVTT") return false;
      if (/^\d+$/.test(line)) return false;
      if (line.includes("-->")) return false;
      return true;
    })
    .map((line) => decodeHTMLEntities(line).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  return dedupeAdjacentLines(lines).join(" ");
}

function stripXmlCaptions(raw: string): string {
  const matches = Array.from(raw.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi))
    .map((match) => decodeHTMLEntities(match[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (matches.length > 0) {
    return dedupeAdjacentLines(matches).join(" ");
  }
  return decodeHTMLEntities(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function dedupeAdjacentLines(lines: string[]): string[] {
  const result: string[] = [];
  let prevKey = "";
  for (const line of lines) {
    const key = line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || key === prevKey) continue;
    result.push(line);
    prevKey = key;
  }
  return result;
}

function cleanPlainSubtitleText(raw: string): string {
  const cleaned = decodeHTMLEntities(raw)
    .replace(/\[Music\]/gi, "[music]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 2 ? cleaned : "";
}

function extractTextFromTrack(track: ApifySubtitleTrack): string {
  if (track.plaintext?.trim()) {
    return cleanPlainSubtitleText(track.plaintext);
  }
  if (track.srt?.trim()) {
    return cleanPlainSubtitleText(stripSrtOrVtt(track.srt));
  }
  if (track.vtt?.trim()) {
    return cleanPlainSubtitleText(stripSrtOrVtt(track.vtt));
  }
  if (track.xml?.trim()) {
    return cleanPlainSubtitleText(stripXmlCaptions(track.xml));
  }
  if (track.text?.trim()) {
    return cleanPlainSubtitleText(track.text);
  }
  return "";
}

function inferLanguageFromMetadataText(title?: string, description?: string): string[] {
  const titleText = (title ?? "").trim();
  const combined = [titleText, (description ?? "").trim()].filter(Boolean).join(" ");
  if (!combined) return [];

  if (/[\u3040-\u30FF]/u.test(combined)) return ["ja"];
  if (/[\uAC00-\uD7AF]/u.test(combined)) return ["ko"];
  if (/[\u4E00-\u9FFF]/u.test(combined)) return ["zh", "zh-hans", "zh-hant", "zh-cn", "zh-tw", "zh-hk"];
  if (/[\u0600-\u06FF]/u.test(combined)) return ["ar"];
  if (/[\u0400-\u04FF]/u.test(combined)) return ["ru"];
  if (/[\u0900-\u097F]/u.test(combined)) return ["hi"];
  if (/[\u0E00-\u0E7F]/u.test(combined)) return ["th"];

  const lower = combined.toLowerCase();
  const score = (patterns: RegExp[]) => patterns.reduce((acc, re) => acc + (re.test(lower) ? 1 : 0), 0);
  const candidates: Array<{ lang: string; pts: number }> = [
    { lang: "es", pts: score([/[¿¡ñáéíóú]/u, /\b(el|la|los|las|que|para|con|por|como|más|este|esta|todos|hoy|aquí)\b/u]) },
    { lang: "fr", pts: score([/[çœêëîïùûàèé]/u, /\b(le|la|les|des|pour|avec|dans|sur|est|une|mais|vous|nous|cette)\b/u]) },
    { lang: "de", pts: score([/[äöüß]/u, /\b(der|die|das|und|ist|nicht|mit|für|auf|eine|ich|wie|wir|sind)\b/u]) },
    { lang: "pt", pts: score([/[ãõç]/u, /\b(não|para|com|você|uma|mais|como|isso|aqui|muito|também|está)\b/u]) },
    { lang: "it", pts: score([/\b(che|non|per|una|sono|con|della|questo|come|tutti|anche|più)\b/u]) },
    { lang: "en", pts: score([/\b(the|and|with|from|this|that|what|how|why|into|about|my|our|your|in|to|of|for)\b/u]) }
  ];
  candidates.sort((a, b) => b.pts - a.pts);
  if (candidates[0] && candidates[0].pts > 0) {
    return [candidates[0].lang];
  }
  // Latin-script title with no strong non-English cues (e.g. "I RACED USAIN BOLT!"):
  // strongly prefer English over alphabetically-first non-Latin translations like Arabic ("ar").
  if (/[a-zA-Z]{2,}/.test(titleText || combined)) {
    return ["en"];
  }
  return [];
}

function selectBestApifySubtitleTrack(
  tracks: ApifySubtitleTrack[],
  preferredLanguages: string[] = [],
  metadataHint?: { title?: string; description?: string }
): { text: string; language?: string } | null {
  const isCueSegmentArray = tracks.length > 0
    && tracks.every((entry) => Boolean(entry.text) && !entry.plaintext && !entry.srt && !entry.vtt && !entry.xml);

  if (isCueSegmentArray) {
    const joined = cleanPlainSubtitleText(
      dedupeAdjacentLines(
        tracks
          .map((entry) => decodeHTMLEntities(entry.text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
          .filter(Boolean)
      ).join(" ")
    );
    return joined ? { text: joined, language: normalizeOptionalString(tracks[0]?.language ?? tracks[0]?.lang) } : null;
  }

  const parsedTracks = tracks
    .map((track) => {
      const rawLang = (track.language ?? track.lang ?? "").trim().toLowerCase();
      return {
        language: normalizeLanguageTag(rawLang),
        isOrig: /(?:^|[-_])orig$/u.test(rawLang),
        isAuto: (track.type ?? "").toLowerCase().includes("auto"),
        type: (track.type ?? "").toLowerCase(),
        text: extractTextFromTrack(track)
      };
    })
    .filter((track) => track.text.length >= 2);

  if (parsedTracks.length === 0) {
    return null;
  }

  const pickMatchingLanguage = (prefs: string[]) => {
    const normalizedPrefs = prefs.map(normalizeLanguageTag).filter(Boolean);
    for (const preferred of normalizedPrefs) {
      const exactMatches = parsedTracks.filter((track) => track.language === preferred);
      if (exactMatches.length > 0) {
        const best = exactMatches.find((t) => !t.isAuto) ?? exactMatches[0];
        return { text: best.text, language: best.language || undefined };
      }
    }
    for (const preferred of normalizedPrefs) {
      const prefBase = baseLanguage(preferred);
      const relatedMatches = parsedTracks.filter((track) => track.language && baseLanguage(track.language) === prefBase);
      if (relatedMatches.length > 0) {
        const best = relatedMatches.find((t) => !t.isAuto) ?? relatedMatches[0];
        return { text: best.text, language: best.language || undefined };
      }
    }
    return null;
  };

  // 1. Caller-supplied preferred languages (e.g. from yt-dlp / explicit metadata)
  const fromPreferred = pickMatchingLanguage(preferredLanguages);
  if (fromPreferred) return fromPreferred;

  // 2. Explicit *-orig track from YouTube
  const origTrack = parsedTracks.find((track) => track.isOrig && track.language);
  if (origTrack) {
    const fromOrig = pickMatchingLanguage([origTrack.language]);
    if (fromOrig) return fromOrig;
  }

  // 3. Single auto-generated track language identifies the video's original spoken language
  const autoBaseLangs = [...new Set(
    parsedTracks
      .filter((track) => track.isAuto && track.language)
      .map((track) => baseLanguage(track.language))
  )];
  if (autoBaseLangs.length === 1) {
    const fromAutoOrig = pickMatchingLanguage([autoBaseLangs[0]]);
    if (fromAutoOrig) return fromAutoOrig;
  }

  // 4. Infer original language from Apify's returned video title / description
  const inferredFromMeta = inferLanguageFromMetadataText(metadataHint?.title, metadataHint?.description);
  if (inferredFromMeta.length > 0) {
    const fromMeta = pickMatchingLanguage(inferredFromMeta);
    if (fromMeta) return fromMeta;
  }

  // 5. Fallback: prefer English manual track before arbitrary alphabetical first track (e.g. "ar")
  const fallbackEnglish = pickMatchingLanguage(["en"]);
  if (fallbackEnglish) return fallbackEnglish;

  const manual = parsedTracks.find((track) => track.type && !track.isAuto);
  const chosen = manual ?? parsedTracks[0];
  return { text: chosen.text, language: chosen.language || undefined };
}

export function parseApifyYouTubeDataset(
  payload: unknown,
  preferredLanguages: string[] = []
): ApifyYouTubeSubtitleResult {
  const items = z.array(apifyYouTubeItemSchema).parse(payload);
  const item = items[0];
  if (!item) {
    throw new Error("Apify returned no YouTube result");
  }
  if (item.error || item.errorMessage) {
    const detail = [item.error, item.errorMessage].filter(Boolean).join(": ");
    throw new Error(`Apify YouTube result failed: ${detail || "unknown"}`);
  }

  const channelHandle = normalizeOptionalString(item.channelUsername)?.replace(/^@+/, "");
  const channelName = normalizeOptionalString(item.channelName);
  const metadata: ApifyYouTubeMetadata = {
    resolvedURL: normalizeOptionalString(item.url),
    videoID: normalizeOptionalString(item.id),
    title: normalizeOptionalString(item.title),
    authorName: channelName ?? channelHandle,
    authorUniqueID: channelHandle,
    durationSec: parseDurationSeconds(item.duration)
  };

  const candidates = [item.subtitles, item.transcript, item.text];
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const cleaned = cleanPlainSubtitleText(candidate);
      if (cleaned) {
        return { text: cleaned, mimeType: "text/plain", metadata };
      }
    } else if (Array.isArray(candidate) && candidate.length > 0) {
      const selected = selectBestApifySubtitleTrack(candidate, preferredLanguages, {
        title: metadata.title,
        description: normalizeOptionalString(item.text)
      });
      if (selected) {
        return {
          text: selected.text,
          language: selected.language,
          mimeType: "text/plain",
          metadata
        };
      }
    }
  }

  throw new Error("Apify YouTube result did not include subtitles");
}

export async function fetchYouTubeSubtitlesWithApify(
  sourceURL: string,
  options: ApifyYouTubeOptions,
  fetchImpl: FetchLike = fetch
): Promise<ApifyYouTubeSubtitleResult> {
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
      throw new Error(`Apify YouTube run ended with status ${run.status}`);
    }
    if (!run.defaultDatasetId) {
      throw new Error("Apify YouTube run did not provide a dataset");
    }

    const dataset = await apifyJSON(
      `/datasets/${encodeURIComponent(run.defaultDatasetId)}/items?clean=true&limit=1`,
      options,
      deadline,
      undefined,
      fetchImpl
    );
    return parseApifyYouTubeDataset(dataset, options.preferredLanguages);
  } finally {
    await cleanupApifyRun(run, options, fetchImpl);
  }
}

async function startApifyRun(
  sourceURL: string,
  options: ApifyYouTubeOptions,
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
        startUrls: [{ url: sourceURL }],
        maxResults: 1,
        maxResultsShorts: 1,
        maxResultStreams: 1,
        downloadSubtitles: true,
        transcriptionAndSubtitle: "ALWAYS_SUBTITLES",
        subtitlesLanguage: "any",
        subtitlesFormat: "plaintext",
        preferAutoGeneratedSubtitles: false
      })
    },
    fetchImpl
  );
  return apifyRunResponseSchema.parse(payload).data;
}

async function waitForApifyRun(
  initialRun: ApifyRun,
  options: ApifyYouTubeOptions,
  deadline: number,
  fetchImpl: FetchLike
): Promise<ApifyRun> {
  let run = initialRun;
  while (!TERMINAL_RUN_STATUSES.has(run.status)) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error("Apify YouTube run timed out");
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

async function cleanupApifyRun(
  run: ApifyRun | undefined,
  options: ApifyYouTubeOptions,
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
  options: ApifyYouTubeOptions,
  init: RequestInit | undefined,
  fetchImpl: FetchLike
): Promise<void> {
  try {
    await fetchWithDeadline(
      `${APIFY_API_BASE_URL}${path}`,
      options,
      Date.now() + Math.min(15_000, options.timeoutMs),
      init,
      fetchImpl
    );
  } catch {
    // Cleanup is best-effort and must never mask the transcription result.
  }
}

async function apifyJSON(
  path: string,
  options: ApifyYouTubeOptions,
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
    fetchImpl
  );
  if (!response.ok) {
    throw new Error(`Apify HTTP ${response.status}`);
  }
  return await response.json();
}

async function fetchWithDeadline(
  url: string,
  options: ApifyYouTubeOptions,
  deadline: number,
  init: RequestInit | undefined,
  fetchImpl: FetchLike
): Promise<Response> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    throw new Error("Apify YouTube request timed out");
  }

  return await fetchImpl(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${options.token}`,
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
