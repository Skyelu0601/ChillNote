import { parseVideosPage } from "./youtubeVideos.js";
import { createHash } from "node:crypto";
import {
  assertSafePublicURL,
  assertSafeYouTubeURL,
  fetchSafePublicResponse
} from "./safeHttp.js";
export { assertSafePublicURL, assertSafeYouTubeURL, fetchSafePublicResponse };

export const FOLLOWING_MAX_AUTO_EPISODE_SECONDS = Math.max(
  600,
  Number(process.env.FOLLOWING_MAX_AUTO_EPISODE_SECONDS ?? 7200) || 7200
);
export const FOLLOWING_RECENT_METADATA_LIMIT = Math.max(
  1,
  Math.min(25, Number(process.env.FOLLOWING_RECENT_METADATA_LIMIT ?? 10) || 10)
);

const PODCAST_FETCH_TIMEOUT_MS = Number(process.env.PODCAST_FETCH_TIMEOUT_MS ?? 10_000) || 10_000;
const PODCAST_BACKGROUND_FETCH_TIMEOUT_MS = Math.max(
  PODCAST_FETCH_TIMEOUT_MS,
  Number(process.env.PODCAST_BACKGROUND_FETCH_TIMEOUT_MS ?? 15_000) || 15_000
);
const PODCAST_USER_AGENT = "ChillScript/1.0 (+https://www.chillnoteai.com)";
const PODCAST_PLAYER_USER_AGENT = "AppleCoreMedia/1.0.0.21F79 (iPhone; U; CPU OS 17_5 like Mac OS X; en_us)";
const BROWSER_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type FeedFetchMode = "interactive" | "background";

export type PodcastFeedErrorCode =
  | "feed_access_restricted"
  | "feed_too_large"
  | "feed_no_audio_episodes"
  | "feed_unavailable"
  | "podcast_exclusive_unavailable"
  | "unsupported_channel_url";

export class PodcastFeedError extends Error {
  readonly code: PodcastFeedErrorCode;
  readonly retryable: boolean;
  readonly httpStatus?: number;

  constructor(code: PodcastFeedErrorCode, message: string, retryable = false, httpStatus?: number) {
    super(message);
    this.name = "PodcastFeedError";
    this.code = code;
    this.retryable = retryable;
    this.httpStatus = httpStatus;
  }
}

export class PodcastExclusiveUnavailableError extends Error {
  readonly code = "podcast_exclusive_unavailable" as const;

  constructor(message = "This podcast doesn’t provide a public RSS feed outside its original app, so third-party apps can’t follow it automatically.") {
    super(message);
    this.name = "PodcastExclusiveUnavailableError";
  }
}

export function looksLikeHtmlInsteadOfFeed(text: string, mime?: string): boolean {
  const head = text.trimStart().slice(0, 4096);
  if (/<rss\b|<feed\b|<channel\b/i.test(head)) return false;
  return /text\/html/i.test(mime ?? "") || /^<!doctype\s+html\b|^<html\b/i.test(head);
}

function assertFeedXmlResponse(text: string, mime?: string): void {
  if (looksLikeHtmlInsteadOfFeed(text, mime)) {
    throw new PodcastFeedError(
      "feed_access_restricted",
      "This podcast’s host restricts external RSS access, so third-party apps can’t follow it automatically. Try another show or paste an episode link directly."
    );
  }
}

export function formatFollowChannelError(error: unknown): {
  reason?: PodcastFeedErrorCode;
  message: string;
} {
  if (error instanceof PodcastFeedError) {
    return { reason: error.code, message: error.message };
  }
  if (error instanceof PodcastExclusiveUnavailableError) {
    return {
      reason: "podcast_exclusive_unavailable",
      message: "This podcast doesn’t provide a public RSS feed outside its original app, so third-party apps can’t follow it automatically."
    };
  }
  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (
      error.name === "AbortError"
      || error.name === "TimeoutError"
      || lower.includes("aborted")
      || lower.includes("timed out")
      || lower.includes("fetch failed")
      || lower.includes("enotfound")
      || lower.includes("econnreset")
      || lower.includes("econnrefused")
    ) {
      return {
        reason: "feed_unavailable",
        message: "The podcast’s host didn’t respond in time or its RSS feed is temporarily unavailable. Please try again later."
      };
    }
    return { message: error.message };
  }
  return { message: "Failed to follow channel" };
}

export type ApplePodcastURLInfo = {
  collectionId: string;
  episodeId?: string;
  country?: string;
};

export type SpotifyPodcastURLInfo = {
  kind: "show" | "episode" | "short";
  id?: string;
};

export type PodcastFeedItem = {
  key: string;
  title: string;
  audioUrl: string;
  link?: string;
  publishedAt?: Date;
  durationSec?: number;
  description?: string;
  transcriptUrl?: string;
  transcriptType?: string;
};

export type ParsedPodcastFeed = {
  fromDirectory?: boolean;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
  discoveredFeedUrl?: string;
  title: string;
  authorName?: string;
  artworkUrl?: string;
  link?: string;
  items: PodcastFeedItem[];
};

export type YouTubeAtomEntry = {
  key: string;
  videoId: string;
  title: string;
  link: string;
  isShort: boolean;
  publishedAt?: Date;
  description?: string;
  thumbnailUrl?: string;
};

export type ParsedYouTubeAtomFeed = {
  channelId?: string;
  title: string;
  authorName?: string;
  link?: string;
  entries: YouTubeAtomEntry[];
};

export type ResolvedPodcastEpisode = {
  platform: "podcast";
  resolvedURL: string;
  audioUrl: string;
  title: string;
  showTitle?: string;
  authorName?: string;
  artworkUrl?: string;
  feedUrl?: string;
  episodeKey?: string;
  collectionId?: string;
  durationSec?: number;
  publishedAt?: Date;
  transcriptUrl?: string;
  transcriptType?: string;
};

export type FeedItemCandidate = {
  fromDirectory?: boolean;
  key: string;
  title: string;
  url: string;
  publishedAt?: Date;
  durationSec?: number;
  description?: string;
  thumbnailUrl?: string;
  episode?: ResolvedPodcastEpisode;
};

export type ResolvedFollowChannel = {
  platform: "podcast" | "youtube";
  channelKey: string;
  title: string;
  authorName?: string;
  feedUrl: string;
  sourceUrl: string;
  artworkUrl?: string;
  latestItem?: {
    key: string;
    title: string;
    url: string;
    publishedAt?: Date;
  };
  recentItems?: FeedItemCandidate[];
};

export type PodcastSearchCandidate = {
  platform: "podcast";
  channelKey: string;
  collectionId: string;
  title: string;
  authorName?: string;
  feedUrl: string;
  sourceUrl: string;
  artworkUrl?: string;
};

const AUDIO_FILE_EXTENSIONS = [".mp3", ".m4a", ".aac", ".wav", ".ogg", ".opus", ".mp4a"];
const KNOWN_PODCAST_FEED_HOSTS = [
  "feeds.transistor.fm",
  "feeds.simplecast.com",
  "feeds.megaphone.fm",
  "feeds.buzzsprout.com",
  "feeds.fireside.fm",
  "feeds.captivate.fm",
  "feeds.acast.com",
  "feeds.libsyn.com",
  "feeds.npr.org",
  "feeds.redcircle.com",
  "feeds.soundcloud.com",
  "rss.art19.com",
  "omnycontent.com",
  "anchor.fm"
];

const KNOWN_PODCAST_PAGE_HOSTS = [
  "pca.st",
  "pocketcasts.com",
  "play.pocketcasts.com",
  "overcast.fm",
  "castro.fm",
  "xiaoyuzhoufm.com",
  "podbean.com",
  "castbox.fm",
  "share.transistor.fm",
  "episodes.fm",
  "pod.link",
  "listennotes.com"
];

export function isApplePodcastsHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^www\./, "");
  return normalized === "podcasts.apple.com" || normalized === "itunes.apple.com";
}

export function parseSpotifyPodcastURL(rawURL: string): SpotifyPodcastURLInfo | null {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "spotify.link" || host === "spoti.fi") {
      return url.pathname.length > 1 ? { kind: "short" } : null;
    }
    if (host !== "open.spotify.com" && host !== "play.spotify.com" && host !== "spotify.com") {
      return null;
    }
    const match = url.pathname.match(/^(?:\/intl-[a-z-]+)?\/(show|episode)\/([a-zA-Z0-9]+)/i);
    if (!match?.[1] || !match?.[2]) return null;
    return {
      kind: match[1].toLowerCase() === "show" ? "show" : "episode",
      id: match[2]
    };
  } catch {
    return null;
  }
}

export function isKnownPodcastPageURL(rawURL: string): boolean {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!KNOWN_PODCAST_PAGE_HOSTS.some((known) => host === known || host.endsWith(`.${known}`))) {
      return false;
    }
    return url.pathname.length > 1;
  } catch {
    return false;
  }
}

export function parseApplePodcastsURL(rawURL: string): ApplePodcastURLInfo | null {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (!isApplePodcastsHost(url.hostname)) return null;

    const pathMatch = url.pathname.match(/^(?:\/([a-z]{2}))?\/podcast(?:\/[^/]+)?\/id(\d+)/i);
    if (!pathMatch?.[2]) return null;

    const country = pathMatch[1]?.toLowerCase();
    const collectionId = pathMatch[2];
    const episodeParam = url.searchParams.get("i")?.trim();
    const episodeId = episodeParam && /^\d+$/.test(episodeParam) ? episodeParam : undefined;

    return {
      collectionId,
      episodeId,
      country
    };
  } catch {
    return null;
  }
}

export function isDirectAudioURL(rawURL: string): boolean {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const lowerPath = url.pathname.toLowerCase();
    return AUDIO_FILE_EXTENSIONS.some((ext) => lowerPath.endsWith(ext));
  } catch {
    return false;
  }
}

export function isPodcastFeedURL(rawURL: string): boolean {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const lowerPath = url.pathname.toLowerCase();

    if (host.startsWith("feeds.") || host.startsWith("rss.")) return true;
    if (KNOWN_PODCAST_FEED_HOSTS.some((known) => host === known || host.endsWith(`.${known}`))) {
      return lowerPath.includes("rss") || lowerPath.includes("feed") || host.startsWith("feeds.") || host.startsWith("rss.");
    }
    return (
      lowerPath.endsWith(".rss")
      || lowerPath.endsWith("/rss")
      || lowerPath.endsWith("/rss/")
      || lowerPath.endsWith("/rss.xml")
      || lowerPath.endsWith("/podcast.xml")
      || lowerPath.endsWith("/feed")
      || lowerPath.endsWith("/feed/")
      || lowerPath.endsWith("/feed.xml")
      || lowerPath.endsWith("/atom.xml")
    );
  } catch {
    return false;
  }
}

export function isPodcastURL(rawURL: string): boolean {
  return parseApplePodcastsURL(rawURL) !== null
    || parseSpotifyPodcastURL(rawURL) !== null
    || isKnownPodcastPageURL(rawURL)
    || isDirectAudioURL(rawURL)
    || isPodcastFeedURL(rawURL);
}

const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

// Strip NUL bytes and unpaired UTF-16 surrogates so PostgreSQL JSONB / Prisma never reject strings.
export function sanitizeUnicodeText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(LONE_SURROGATE_RE, "");
}

// Truncate by Unicode code points so multi-unit characters (e.g. emoji) are never split mid-pair.
export function truncateUnicodeSafe(text: string, maxCodePoints: number): string {
  const clean = sanitizeUnicodeText(text);
  if (maxCodePoints <= 0) return "";
  if (clean.length <= maxCodePoints) return clean;
  return Array.from(clean).slice(0, maxCodePoints).join("");
}

export function sanitizeJsonValue<T>(value: T): T {
  if (typeof value === "string") {
    return sanitizeUnicodeText(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item)) as T;
  }
  if (value instanceof Date) {
    return value;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== undefined) {
        out[sanitizeUnicodeText(key)] = sanitizeJsonValue(entry);
      }
    }
    return out as T;
  }
  return value;
}

function safeFromCodePoint(code: number): string {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

function decodeHtmlTypographyEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&ldquo;/gi, "“")
    .replace(/&rdquo;/gi, "”")
    .replace(/&hellip;/gi, "…");
}

function decodeXmlEntities(text: string): string {
  return sanitizeUnicodeText(
    decodeHtmlTypographyEntities(
      text
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => safeFromCodePoint(parseInt(dec, 10)))
        .replace(/&amp;/g, "&")
    )
  );
}

function stripHtmlTags(text: string, decodeEntities = true): string {
  const normalized = decodeEntities ? decodeXmlEntities(text) : sanitizeUnicodeText(text);
  return decodeHtmlTypographyEntities(normalized.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extractTagText(xml: string, tagNames: string[]): string | undefined {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const match = xml.match(regex);
    if (match?.[1] !== undefined) {
      const cleaned = decodeXmlEntities(match[1]).trim();
      if (cleaned) return cleaned;
    }
  }
  return undefined;
}

function extractTagAttribute(xml: string, tagName: string, attrName: string): string | undefined {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedAttr = attrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tagRegex = new RegExp(`<${escapedTag}\\s+([^>]+?)(?:\\/?)>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xml)) !== null) {
    const attrs = match[1];
    const attrMatch = attrs.match(new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
    const value = (attrMatch?.[1] ?? attrMatch?.[2] ?? "").trim();
    if (value) return decodeXmlEntities(value);
  }
  return undefined;
}

export function parseDurationToSeconds(raw?: string): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Math.round(Number(trimmed));
    return Number.isFinite(sec) && sec > 0 ? sec : undefined;
  }
  const parts = trimmed.split(":").map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) {
    return parts[0] * 60 + Math.round(parts[1]);
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + Math.round(parts[2]);
  }
  return undefined;
}

function parseDateSafe(raw?: string): Date | undefined {
  if (!raw) return undefined;
  const parsed = new Date(raw.trim());
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function extractPodcastTranscriptLink(itemXml: string): { url: string; type?: string } | undefined {
  const tagRegex = /<podcast:transcript\s+([^>]+?)(?:\/?)>/gi;
  const candidates: Array<{ url: string; type: string; rank: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(itemXml)) !== null) {
    const attrs = match[1];
    const urlMatch = attrs.match(/(?:^|\s)url\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const typeMatch = attrs.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawUrl = decodeXmlEntities((urlMatch?.[1] ?? urlMatch?.[2] ?? "").trim());
    const rawType = decodeXmlEntities((typeMatch?.[1] ?? typeMatch?.[2] ?? "").trim()).toLowerCase();
    if (!rawUrl) continue;
    try {
      assertSafePublicURL(rawUrl);
    } catch {
      continue;
    }
    let rank = 99;
    if (rawType.includes("text/plain")) rank = 1;
    else if (rawType.includes("vtt")) rank = 2;
    else if (rawType.includes("srt") || rawType.includes("subrip")) rank = 3;
    else if (rawType.includes("json")) rank = 4;
    else if (rawType.includes("html")) continue;
    else if (/\.(txt|vtt|srt|json)(?:\?|$)/i.test(rawUrl)) rank = 5;
    else continue;

    candidates.push({ url: rawUrl, type: rawType, rank });
  }
  candidates.sort((a, b) => a.rank - b.rank);
  const best = candidates[0];
  return best ? { url: best.url, type: best.type || undefined } : undefined;
}

export function parsePodcastTranscriptContent(raw: string, contentType?: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /<(?:!doctype|html|body|head|script)\b/i.test(trimmed)) return "";
  const type = (contentType ?? "").toLowerCase();

  // Podcasting 2.0 JSON transcript format: { segments: [{ body: "..." }] }
  if (type.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[{")) {
    try {
      const parsed = JSON.parse(trimmed) as { segments?: Array<{ body?: string; text?: string }> };
      if (Array.isArray(parsed.segments)) {
        const lines = parsed.segments
          .map((seg) => stripHtmlTags(String(seg.body ?? seg.text ?? "")))
          .filter(Boolean);
        if (lines.length > 0) {
          return formatCleanTranscriptParagraphs(lines);
        }
      }
    } catch {
      return "";
    }
    return "";
  }

  // WebVTT or SRT subtitle files
  if (type.includes("vtt") || type.includes("srt") || type.includes("subrip") || /^WEBVTT\b/i.test(trimmed) || /-->/.test(trimmed)) {
    if (!trimmed.includes("-->")) return "";
    const lines = trimmed
      .replace(/^WEBVTT[^\n]*\n?/i, "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .filter((line) => !/^\d+$/.test(line))
      .filter((line) => !line.includes("-->"))
      .filter((line) => !/^(NOTE|STYLE|REGION)\b/i.test(line))
      .map((line) => stripHtmlTags(line))
      .filter(Boolean);

    // Deduplicate adjacent identical cues
    const deduped: string[] = [];
    for (const line of lines) {
      if (deduped[deduped.length - 1] !== line) {
        deduped.push(line);
      }
    }
    return formatCleanTranscriptParagraphs(deduped);
  }

  // Plain text transcript
  return trimmed
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatCleanTranscriptParagraphs(chunks: string[]): string {
  const paragraphs: string[] = [];
  let buffer = "";
  for (const chunk of chunks) {
    const piece = chunk.replace(/\s+/g, " ").trim();
    if (!piece) continue;
    buffer = buffer ? `${buffer} ${piece}` : piece;
    if (buffer.length >= 260 && /[.!?。！？]["”’']?$/.test(buffer)) {
      paragraphs.push(buffer);
      buffer = "";
    }
  }
  if (buffer) paragraphs.push(buffer);
  return paragraphs.join("\n").trim();
}

function newestFirst<T extends { publishedAt?: Date }>(items: T[]): T[] {
  const hasAnyDate = items.some((item) => item.publishedAt !== undefined);
  if (!hasAnyDate) return items;
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aTime = a.item.publishedAt?.getTime();
      const bTime = b.item.publishedAt?.getTime();
      if (aTime !== undefined && bTime !== undefined && aTime !== bTime) {
        return bTime - aTime;
      }
      if (aTime !== undefined && bTime === undefined) return -1;
      if (aTime === undefined && bTime !== undefined) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

const NON_AUDIO_URL_EXTENSION_RE = /\.(?:jpe?g|png|gif|webp|svg|bmp|ico|avif|pdf|html?|css|js)(?:\?|$)/i;

function extractAudioUrlFromTag(itemXml: string, tagName: string, requireAudioSignalWhenUntyped: boolean): string | undefined {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tagRegex = new RegExp(`<${escapedTag}\\s+([^>]+?)(?:\\/?)>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(itemXml)) !== null) {
    const attrs = match[1];
    if (tagName === "link" && !/(?:^|\s)rel\s*=\s*["']enclosure["']/i.test(attrs)) continue;
    const urlMatch = attrs.match(/(?:^|\s)(?:url|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const typeMatch = attrs.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const mediumMatch = attrs.match(/(?:^|\s)medium\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawUrl = decodeXmlEntities((urlMatch?.[1] ?? urlMatch?.[2] ?? "").trim());
    if (!rawUrl) continue;
    const rawType = decodeXmlEntities((typeMatch?.[1] ?? typeMatch?.[2] ?? "").trim()).toLowerCase();
    const rawMedium = decodeXmlEntities((mediumMatch?.[1] ?? mediumMatch?.[2] ?? "").trim()).toLowerCase();

    if (rawType) {
      if (rawType.startsWith("audio/")) {
        return rawUrl;
      }
      if (
        rawType === "application/octet-stream"
        && (rawMedium === "audio" || isDirectAudioURL(rawUrl))
      ) {
        return rawUrl;
      }
      continue;
    }

    if (rawMedium) {
      if (rawMedium === "audio" && !NON_AUDIO_URL_EXTENSION_RE.test(rawUrl)) {
        return rawUrl;
      }
      continue;
    }

    if (NON_AUDIO_URL_EXTENSION_RE.test(rawUrl)) {
      continue;
    }
    if (!requireAudioSignalWhenUntyped || isDirectAudioURL(rawUrl)) {
      return rawUrl;
    }
  }
  return undefined;
}

function extractPodcastItemAudioUrl(itemXml: string): string | undefined {
  return (
    extractAudioUrlFromTag(itemXml, "enclosure", false)
    ?? extractAudioUrlFromTag(itemXml, "media:content", true)
  );
}

function atomPageURL(xml: string): string | undefined {
  for (const [tag] of xml.matchAll(/<link\s+[^>]*>/gi)) {
    const rel = extractTagAttribute(tag, "link", "rel");
    if (!rel || rel === "alternate") return extractTagAttribute(tag, "link", "href");
  }
  return undefined;
}

export function parsePodcastRssFeed(xml: string): ParsedPodcastFeed {
  const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channelBody = channelMatch?.[1] ?? xml;
  const atom = !channelMatch && /<feed\b/i.test(xml);
  const headerXml = channelBody.split(atom ? /<entry\b/i : /<item\b/i)[0] ?? channelBody;

  const title = stripHtmlTags(extractTagText(headerXml, ["title"]) ?? "Podcast", false) || "Podcast";
  const authorName = stripHtmlTags(extractTagText(headerXml, ["itunes:author", "author", "managingEditor"]) ?? "", false) || undefined;
  const artworkUrl =
    extractTagAttribute(headerXml, "itunes:image", "href")
    ?? extractTagText(headerXml.match(/<image\b[^>]*>([\s\S]*?)<\/image>/i)?.[1] ?? "", ["url"]);
  const link = atom ? atomPageURL(headerXml) : extractTagText(headerXml, ["link"]);

  const items: PodcastFeedItem[] = [];
  const itemRegex = atom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(channelBody)) !== null) {
    const itemXml = match[1];
    const audioUrl = atom ? extractAudioUrlFromTag(itemXml, "link", false) : extractPodcastItemAudioUrl(itemXml);
    if (!audioUrl) continue;

    try {
      assertSafePublicURL(audioUrl);
    } catch {
      continue;
    }

    const itemTitle = stripHtmlTags(extractTagText(itemXml, ["title", "itunes:title"]) ?? "Episode", false) || "Episode";
    const guid = extractTagText(itemXml, [atom ? "id" : "guid"]) ?? audioUrl;
    const itemLink = atom ? atomPageURL(itemXml) : extractTagText(itemXml, ["link"]);
    const pubDate = parseDateSafe(extractTagText(itemXml, ["pubDate", "published", "dc:date", "updated"]));
    const durationSec = parseDurationToSeconds(extractTagText(itemXml, ["itunes:duration"]));
    const description = truncateUnicodeSafe(
      stripHtmlTags(extractTagText(itemXml, ["itunes:summary", "description"]) ?? "", false),
      600
    ) || undefined;
    const transcript = extractPodcastTranscriptLink(itemXml);

    items.push({
      key: guid,
      title: itemTitle,
      audioUrl,
      link: itemLink,
      publishedAt: pubDate,
      durationSec,
      description,
      transcriptUrl: transcript?.url,
      transcriptType: transcript?.type
    });
  }

  return {
    title,
    authorName,
    artworkUrl,
    link,
    items: newestFirst(items)
  };
}

export function parseYouTubeAtomFeed(xml: string): ParsedYouTubeAtomFeed {
  const headerXml = xml.split(/<entry\b/i)[0] ?? xml;
  const channelId = extractTagText(headerXml, ["yt:channelId"]);
  const title = stripHtmlTags(extractTagText(headerXml, ["title"]) ?? "YouTube") || "YouTube";
  const authorBlock = headerXml.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i)?.[1] ?? "";
  const authorName = stripHtmlTags(extractTagText(authorBlock, ["name"]) ?? "") || title;
  const rawFeedLink = extractTagAttribute(headerXml, "link", "href");
  let link: string | undefined;
  if (rawFeedLink) {
    try {
      link = assertSafeYouTubeURL(rawFeedLink).toString();
    } catch {
      link = undefined;
    }
  }

  const entries: YouTubeAtomEntry[] = [];
  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(xml)) !== null) {
    const entryXml = match[1];
    const videoId = extractTagText(entryXml, ["yt:videoId"]);
    if (!videoId) continue;

    const entryTitle = stripHtmlTags(extractTagText(entryXml, ["title", "media:title"]) ?? "Video") || "Video";
    const fallbackWatchURL = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const rawEntryLink = extractTagAttribute(entryXml, "link", "href");
    let entryLink = fallbackWatchURL;
    if (rawEntryLink) {
      try {
        entryLink = assertSafeYouTubeURL(rawEntryLink).toString();
      } catch {
        entryLink = fallbackWatchURL;
      }
    }
    const publishedAt = parseDateSafe(extractTagText(entryXml, ["published", "updated"]));
    const description = truncateUnicodeSafe(
      stripHtmlTags(extractTagText(entryXml, ["media:description", "summary", "content"]) ?? "", false),
      600
    ) || undefined;
    const rawThumb = extractTagAttribute(entryXml, "media:thumbnail", "url");
    let thumbnailUrl: string | undefined = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (rawThumb) {
      try {
        thumbnailUrl = assertSafePublicURL(rawThumb).toString();
      } catch {
        // Fall back to standard YouTube thumbnail URL.
      }
    }

    entries.push({
      key: videoId,
      videoId,
      title: entryTitle,
      link: entryLink,
      isShort: /\/shorts\//i.test(entryLink),
      publishedAt,
      description,
      thumbnailUrl
    });
  }

  return {
    channelId,
    title,
    authorName,
    link,
    entries
  };
}

type FetchTextOptions = {
  useBrowserHeaders?: boolean;
  userAgent?: string;
  timeoutMs?: number;
  attempts?: number;
  etag?: string;
  lastModified?: string;
};

type FetchTextResult = {
  text: string;
  finalURL: string;
  mime: string;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
};

async function fetchTextWithTimeout(
  rawURL: string,
  acceptHeader?: string,
  options?: FetchTextOptions
): Promise<FetchTextResult> {
  const safeUrl = assertSafePublicURL(rawURL);
  const headers: Record<string, string> = options?.useBrowserHeaders
    ? {
        "User-Agent": options.userAgent || BROWSER_USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: "CONSENT=YES+cb"
      }
    : {
        "User-Agent": options?.userAgent || PODCAST_USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9"
      };
  if (acceptHeader) {
    headers.Accept = acceptHeader;
  }
  if (options?.etag) {
    headers["If-None-Match"] = options.etag;
  }
  if (options?.lastModified) {
    headers["If-Modified-Since"] = options.lastModified;
  }

  const attempts = options?.attempts ?? 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? PODCAST_FETCH_TIMEOUT_MS);
    try {
      const { response, finalURL } = await fetchSafePublicResponse(safeUrl.toString(), {
        headers,
        signal: controller.signal,
        maxRedirects: 10
      });
      if (response.status === 304) {
        await response.body?.cancel();
        return {
          text: "",
          finalURL,
          mime: response.headers.get("content-type") || "",
          notModified: true,
          etag: response.headers.get("etag")?.trim() || options?.etag,
          lastModified: response.headers.get("last-modified")?.trim() || options?.lastModified
        };
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403 || response.status === 429 || response.status === 451) {
          throw new PodcastFeedError(
            "feed_access_restricted",
            "This podcast’s host restricts external RSS access, so third-party apps can’t follow it automatically. Try another show or paste an episode link directly.",
            false,
            response.status
          );
        }
        const httpErr = new PodcastFeedError(
          "feed_unavailable",
          "The podcast’s host didn’t respond or its RSS feed is temporarily unavailable. Please try again later.",
          response.status >= 500,
          response.status
        );
        if (response.status >= 500 && attempt < attempts) {
          lastError = httpErr;
          await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
          continue;
        }
        throw httpErr;
      }
      const buffers: Buffer[] = [];
      let bytes = 0;
      if (response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 32 * 1024 * 1024) {
            controller.abort();
            throw new PodcastFeedError(
              "feed_too_large",
              "This podcast’s RSS feed is too large to sync automatically because its host bundles a very long archive into one file. Try another show or paste an episode link directly."
            );
          }
          buffers.push(Buffer.from(value));
        }
      }
      return {
        text: Buffer.concat(buffers).toString("utf8"),
        finalURL,
        mime: response.headers.get("content-type") || "",
        etag: response.headers.get("etag")?.trim() || undefined,
        lastModified: response.headers.get("last-modified")?.trim() || undefined
      };
    } catch (error) {
      lastError = error;
      if (error instanceof PodcastFeedError && !error.retryable) {
        throw error;
      }
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function fetchJsonWithTimeout<T>(rawURL: string): Promise<T> {
  const { text } = await fetchTextWithTimeout(rawURL, "application/json");
  return JSON.parse(text) as T;
}

type ItunesLookupResult = {
  wrapperType?: string;
  kind?: string;
  collectionId?: number;
  trackId?: number;
  collectionName?: string;
  trackName?: string;
  artistName?: string;
  feedUrl?: string;
  collectionViewUrl?: string;
  trackViewUrl?: string;
  artworkUrl600?: string;
  artworkUrl160?: string;
  artworkUrl100?: string;
  episodeUrl?: string;
  episodeGuid?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
};

type ItunesLookupResponse = {
  resultCount?: number;
  results?: ItunesLookupResult[];
};

// Keep a failed interactive RSS attempt and the directory fallback within the mobile request budget.
const directoryRequest: FetchTextOptions = { timeoutMs: Math.min(4500, PODCAST_FETCH_TIMEOUT_MS), attempts: 1 };
const backgroundDirectoryRequest: FetchTextOptions = {
  timeoutMs: Math.min(10_000, PODCAST_BACKGROUND_FETCH_TIMEOUT_MS),
  attempts: 2
};
const rssAccept = "application/rss+xml, application/xml, text/xml";

async function fetchPodcastRssWithFallbackUA(
  feedUrl: string,
  options?: FetchTextOptions
): Promise<FetchTextResult> {
  try {
    const res = await fetchTextWithTimeout(feedUrl, rssAccept, options);
    if (!res.notModified) {
      assertFeedXmlResponse(res.text, res.mime);
    }
    return res;
  } catch (error) {
    // Some hosts block custom crawler UAs with 401/403/451 or an HTML challenge page.
    // Retry once with a standard podcast player UA (never on 429 rate limits).
    if (error instanceof PodcastFeedError && error.code === "feed_access_restricted" && error.httpStatus !== 429) {
      const retryTimeout = Math.min(options?.timeoutMs ?? PODCAST_FETCH_TIMEOUT_MS, 5000);
      const retryRes = await fetchTextWithTimeout(feedUrl, rssAccept, {
        userAgent: PODCAST_PLAYER_USER_AGENT,
        timeoutMs: retryTimeout,
        attempts: 1
      });
      assertFeedXmlResponse(retryRes.text, retryRes.mime);
      return retryRes;
    }
    throw error;
  }
}

async function appleDirectoryFeed(
  collectionId: string,
  country?: string,
  requestOptions: FetchTextOptions = directoryRequest
): Promise<ParsedPodcastFeed> {
  if (!/^\d+$/.test(collectionId)) throw new Error("invalid_collection");
  const region = country ? "&country=" + encodeURIComponent(country) : "";
  const { text } = await fetchTextWithTimeout(
    `https://itunes.apple.com/lookup?id=${collectionId}&entity=podcastEpisode&limit=200${region}`,
    "application/json",
    requestOptions
  );
  const payload: ItunesLookupResponse = JSON.parse(text);
  const rows = (payload.results ?? []).filter(row => String(row.collectionId) === collectionId);
  const show = rows.find(row => row.kind === "podcast");
  let discoveredFeedUrl: string | undefined;
  if (show?.feedUrl?.trim()) {
    try {
      discoveredFeedUrl = assertSafePublicURL(show.feedUrl.trim()).toString();
    } catch {
      discoveredFeedUrl = undefined;
    }
  }
  const items = new Map<string, PodcastFeedItem>();
  for (const row of rows) {
    // A track ID is not an RSS GUID. Only stable GUIDs can switch sources without duplicates.
    const key = row.episodeGuid?.trim();
    const title = row.trackName?.trim() ? sanitizeUnicodeText(row.trackName.trim()) : "";
    if (!key || !title || !row.episodeUrl || items.has(key)) continue;
    try {
      const audioUrl = assertSafePublicURL(row.episodeUrl).toString();
      const link = row.trackViewUrl ? assertSafePublicURL(row.trackViewUrl).toString() : undefined;
      items.set(key, {
        key: sanitizeUnicodeText(key),
        title,
        audioUrl,
        link,
        publishedAt: parseDateSafe(row.releaseDate),
        durationSec: row.trackTimeMillis ? Math.round(row.trackTimeMillis / 1000) : undefined
      });
    } catch {
      // Ignore private or malformed links without discarding other playable episodes.
    }
  }
  if (!items.size) throw new Error("empty_directory");
  return {
    title: sanitizeUnicodeText(show?.collectionName || rows[0]?.collectionName || ""),
    authorName: show?.artistName ? sanitizeUnicodeText(show.artistName) : undefined,
    artworkUrl: show?.artworkUrl600 || show?.artworkUrl100,
    discoveredFeedUrl,
    items: newestFirst([...items.values()]),
    fromDirectory: true
  };
}

type LoadPodcastFeedOptions = {
  mode?: FeedFetchMode;
  etag?: string;
  lastModified?: string;
};

async function loadPodcastFeed(
  feedUrl: string,
  collectionId?: string,
  country?: string,
  options?: LoadPodcastFeedOptions
): Promise<ParsedPodcastFeed> {
  assertSafePublicURL(feedUrl);
  const isBackground = options?.mode === "background";
  const rssOptions: FetchTextOptions = isBackground
    ? {
        timeoutMs: PODCAST_BACKGROUND_FETCH_TIMEOUT_MS,
        attempts: 2,
        etag: options?.etag,
        lastModified: options?.lastModified
      }
    : collectionId
      ? {
          timeoutMs: directoryRequest.timeoutMs,
          attempts: 1,
          etag: options?.etag,
          lastModified: options?.lastModified
        }
      : {
          timeoutMs: PODCAST_FETCH_TIMEOUT_MS,
          attempts: 2,
          etag: options?.etag,
          lastModified: options?.lastModified
        };
  const dirOptions = isBackground ? backgroundDirectoryRequest : directoryRequest;

  const parseCompleteRss = (res: FetchTextResult): ParsedPodcastFeed => {
    const feed = parsePodcastRssFeed(res.text);
    feed.etag = res.etag;
    feed.lastModified = res.lastModified;
    return feed;
  };

  try {
    const res = await fetchPodcastRssWithFallbackUA(feedUrl, rssOptions);
    if (res.notModified) {
      return {
        title: "",
        items: [],
        notModified: true,
        etag: res.etag,
        lastModified: res.lastModified
      };
    }
    const feed = parseCompleteRss(res);
    if (feed.items.length && /<\/(?:rss|feed|rdf:RDF)\s*>/i.test(res.text)) return feed;
    if (feed.items.length) throw new Error("truncated_feed");
    if (!collectionId) return feed;
    return await appleDirectoryFeed(collectionId, country, dirOptions)
      .then((directory) => ({ ...directory, discoveredFeedUrl: undefined }))
      .catch(() => feed);
  } catch (error) {
    if (collectionId) {
      try {
        const directory = await appleDirectoryFeed(collectionId, country, dirOptions);
        // If the podcast moved to a new RSS host, verify the new feed URL and return rich RSS items when valid.
        if (directory.discoveredFeedUrl && directory.discoveredFeedUrl !== feedUrl) {
          try {
            const migratedRes = await fetchPodcastRssWithFallbackUA(directory.discoveredFeedUrl, {
              timeoutMs: isBackground ? PODCAST_BACKGROUND_FETCH_TIMEOUT_MS : directoryRequest.timeoutMs,
              attempts: 1
            });
            const migratedFeed = parseCompleteRss(migratedRes);
            if (migratedFeed.items.length && /<\/(?:rss|feed|rdf:RDF)\s*>/i.test(migratedRes.text)) {
              migratedFeed.discoveredFeedUrl = directory.discoveredFeedUrl;
              return migratedFeed;
            }
          } catch {
            // Keep the Apple directory items without migrating feedUrl to an unverified URL.
          }
        }
        directory.discoveredFeedUrl = undefined;
        return directory;
      } catch { /* keep the RSS error */ }
    }
    throw error;
  }
}

export async function searchApplePodcasts(query: string, limit = 15): Promise<PodcastSearchCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  const url = `https://itunes.apple.com/search?media=podcast&entity=podcast&limit=${safeLimit}&term=${encodeURIComponent(trimmed)}`;
  const payload = await fetchJsonWithTimeout<ItunesLookupResponse>(url);
  const results = Array.isArray(payload.results) ? payload.results : [];

  const candidates: PodcastSearchCandidate[] = [];
  for (const row of results) {
    if (!row.collectionId || !row.feedUrl || !row.collectionName) continue;
    try {
      assertSafePublicURL(row.feedUrl);
    } catch {
      continue;
    }
    const collectionId = String(row.collectionId);
    candidates.push({
      platform: "podcast",
      channelKey: `podcast:itunes:${collectionId}`,
      collectionId,
      title: row.collectionName.trim(),
      authorName: row.artistName?.trim() || undefined,
      feedUrl: row.feedUrl.trim(),
      sourceUrl: row.collectionViewUrl?.trim() || `https://podcasts.apple.com/podcast/id${collectionId}`,
      artworkUrl: row.artworkUrl600?.trim() || row.artworkUrl100?.trim() || undefined
    });
  }
  return candidates;
}

export type ExtractedPodcastPageMetadata = {
  title?: string;
  showTitle?: string;
  authorName?: string;
  artworkUrl?: string;
  audioUrl?: string;
  rssUrl?: string;
  description?: string;
};

function resolveSafeRelativeURL(rawHref: string | undefined, baseURL: string): string | undefined {
  if (!rawHref) return undefined;
  const trimmed = rawHref.trim();
  if (!trimmed) return undefined;
  try {
    const resolved = new URL(trimmed, baseURL).toString();
    assertSafePublicURL(resolved);
    return resolved;
  } catch {
    return undefined;
  }
}

function extractMetaContent(html: string, keys: string[]): string | undefined {
  const lowered = new Set(keys.map((k) => k.toLowerCase()));
  const metaRegex = /<meta\s+([^>]+?)(?:\/?)>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const attrs = match[1];
    const keyMatch = attrs.match(/(?:^|\s)(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const key = (keyMatch?.[1] ?? keyMatch?.[2] ?? "").trim().toLowerCase();
    if (!key || !lowered.has(key)) continue;
    const contentMatch = attrs.match(/(?:^|\s)content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const value = decodeXmlEntities((contentMatch?.[1] ?? contentMatch?.[2] ?? "").trim());
    if (value) return value;
  }
  return undefined;
}

function extractAlternateRssUrl(html: string, baseURL: string): string | undefined {
  const linkRegex = /<link\s+([^>]+?)(?:\/?)>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const attrs = match[1];
    const relMatch = attrs.match(/(?:^|\s)rel\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const typeMatch = attrs.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const hrefMatch = attrs.match(/(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? "").toLowerCase();
    const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? "").toLowerCase();
    const href = decodeXmlEntities((hrefMatch?.[1] ?? hrefMatch?.[2] ?? "").trim());
    if (!href) continue;
    if (rel.includes("alternate") && (type.includes("rss") || type.includes("podcast") || type === "application/xml")) {
      const safe = resolveSafeRelativeURL(href, baseURL);
      if (safe) return safe;
    }
  }
  return undefined;
}

export function extractPodcastMetadataFromHtml(html: string, baseURL: string): ExtractedPodcastPageMetadata {
  const ogTitle = extractMetaContent(html, ["og:title", "twitter:title"]);
  const titleTag = stripHtmlTags(extractTagText(html, ["title"]) ?? "");
  const description = extractMetaContent(html, ["og:description", "description", "twitter:description"]);
  const artworkUrl = resolveSafeRelativeURL(
    extractMetaContent(html, ["og:image", "twitter:image"]),
    baseURL
  );
  const authorName = extractMetaContent(html, ["author", "music:musician", "og:site_name"]);

  const rawAudio =
    extractMetaContent(html, ["og:audio:secure_url", "og:audio", "twitter:player:stream"])
    ?? extractTagAttribute(html, "audio", "src")
    ?? (() => {
      const sourceRegex = /<source\s+([^>]+?)(?:\/?)>/gi;
      let m: RegExpExecArray | null;
      while ((m = sourceRegex.exec(html)) !== null) {
        const attrs = m[1];
        const srcMatch = attrs.match(/(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const typeMatch = attrs.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const src = decodeXmlEntities((srcMatch?.[1] ?? srcMatch?.[2] ?? "").trim());
        const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? "").toLowerCase();
        if (src && (!type || type.startsWith("audio/") || isDirectAudioURL(src))) {
          return src;
        }
      }
      return undefined;
    })();

  const audioUrl = resolveSafeRelativeURL(rawAudio, baseURL);
  const rssUrl = extractAlternateRssUrl(html, baseURL);

  return {
    title: ogTitle || titleTag || undefined,
    authorName: authorName || undefined,
    artworkUrl,
    audioUrl,
    rssUrl,
    description: description || undefined
  };
}

export function normalizeMatchText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeForMatch(normalized: string): string[] {
  if (!normalized) return [];
  const words = normalized.split(" ").filter(Boolean);
  // If CJK text has no spaces, split into character bigrams as well for accurate overlap.
  const tokens: string[] = [];
  for (const w of words) {
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(w) && w.length > 2) {
      for (let i = 0; i < w.length - 1; i += 1) {
        tokens.push(w.slice(i, i + 2));
      }
    } else {
      tokens.push(w);
    }
  }
  return tokens;
}

export function scoreTitleMatch(target: string, candidate: string): number {
  const a = normalizeMatchText(target);
  const b = normalizeMatchText(candidate);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 4 && longer.includes(shorter)) {
    const lengthRatio = shorter.length / longer.length;
    return 0.78 + 0.2 * lengthRatio;
  }
  const tokensA = new Set(tokenizeForMatch(a));
  const tokensB = new Set(tokenizeForMatch(b));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection += 1;
  }
  if (intersection === 0) return 0;
  const jaccard = intersection / (tokensA.size + tokensB.size - intersection);
  const minCoverage = intersection / Math.min(tokensA.size, tokensB.size);
  return 0.6 * jaccard + 0.4 * minCoverage;
}

function matchShowCandidate(showName: string, candidates: PodcastSearchCandidate[]): PodcastSearchCandidate | undefined {
  let best: { candidate: PodcastSearchCandidate; score: number } | undefined;
  for (const candidate of candidates) {
    const score = scoreTitleMatch(showName, candidate.title);
    if (!best || score > best.score) {
      best = { candidate, score };
    }
  }
  return best && best.score >= 0.72 ? best.candidate : undefined;
}

function matchEpisodeInFeed(episodeTitle: string, items: PodcastFeedItem[]): PodcastFeedItem | undefined {
  let best: { item: PodcastFeedItem; score: number } | undefined;
  let runnerUp = 0;
  const numbers = episodeTitle.match(/\d+/g)?.join(",");
  for (const item of items) {
    const candidateNumbers = item.title.match(/\d+/g)?.join(",");
    if (numbers && candidateNumbers && numbers !== candidateNumbers) continue;
    const score = scoreTitleMatch(episodeTitle, item.title);
    if (!best || score > best.score) {
      runnerUp = best?.score ?? 0;
      best = { item, score };
    } else {
      runnerUp = Math.max(runnerUp, score);
    }
  }
  if (!best || best.score < 0.72 || runnerUp === best.score) return;
  return best.score === 1 || best.score - runnerUp > 0.05 ? best.item : undefined;
}

type SpotifyOEmbedPayload = {
  title?: string;
  thumbnail_url?: string;
  provider_name?: string;
};

function parseSpotifyShowAndEpisodeMeta(params: {
  kind: "show" | "episode";
  oembedTitle?: string;
  ogTitle?: string;
  ogDescription?: string;
  htmlTitle?: string;
}): { showTitle?: string; episodeTitle?: string } {
  const cleanTitle = (value?: string) =>
    value
      ?.replace(/\s*\|\s*Podcast on Spotify\s*$/i, "")
      .replace(/\s*-\s*Spotify\s*$/i, "")
      .trim() || undefined;

  if (params.kind === "show") {
    const showTitle = cleanTitle(params.ogTitle) || cleanTitle(params.oembedTitle) || cleanTitle(params.htmlTitle);
    return { showTitle };
  }

  const episodeTitle = cleanTitle(params.ogTitle) || cleanTitle(params.oembedTitle);
  let showTitle: string | undefined;

  // Common Spotify episode og:description patterns:
  // "Listen to this episode from Huberman Lab on Spotify. ..."
  // "Listen to Huberman Lab on Spotify. ..."
  const desc = params.ogDescription?.trim() ?? "";
  const fromMatch = desc.match(/^(.+?)\s+[·•]\s+(?:Episode|Podcast Episode)\b/i)
    ?? desc.match(/episode from\s+(.+?)\s+on Spotify/i)
    ?? desc.match(/Listen to\s+(.+?)\s+on Spotify/i);
  if (fromMatch?.[1]) {
    showTitle = fromMatch[1].trim();
  }

  // Fallback: Spotify <title> often looks like "Episode Title - Show Name | Podcast on Spotify"
  if (!showTitle && params.htmlTitle && !/Listen to the Podcast on Spotify|^Spotify\s*[-–—]|Web Player/i.test(params.htmlTitle)) {
    const stripped = cleanTitle(params.htmlTitle) ?? "";
    const parts = stripped.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      const candidate = parts[parts.length - 1]?.trim();
      if (candidate && candidate.toLowerCase() !== "spotify") {
        showTitle = candidate;
      }
    }
  }

  return { showTitle, episodeTitle };
}

async function resolveSpotifyLinkTarget(rawURL: string): Promise<{
  finalURL: string;
  kind: "show" | "episode";
  id: string;
  html?: string;
}> {
  const parsed = parseSpotifyPodcastURL(rawURL);
  if (!parsed) {
    throw new Error("Not a Spotify podcast URL");
  }
  if (parsed.kind !== "short" && parsed.id) {
    return { finalURL: rawURL, kind: parsed.kind, id: parsed.id };
  }
  const { text: html, finalURL } = await fetchTextWithTimeout(
    rawURL,
    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    { useBrowserHeaders: true }
  );
  const target = parseSpotifyPodcastURL(finalURL);
  if (!target || target.kind === "short" || !target.id) {
    throw new Error("This Spotify link does not point to a podcast show or episode.");
  }
  return { finalURL, kind: target.kind, id: target.id, html };
}

async function loadSpotifyPodcastMeta(rawURL: string): Promise<{
  finalURL: string;
  kind: "show" | "episode";
  showTitle?: string;
  episodeTitle?: string;
  artworkUrl?: string;
}> {
  const target = await resolveSpotifyLinkTarget(rawURL);
  const canonical = `https://open.spotify.com/${target.kind}/${target.id}`;
  const options = { attempts: 1, timeoutMs: Math.min(3000, PODCAST_FETCH_TIMEOUT_MS) };
  const loadEmbed = () => fetchTextWithTimeout("https://open.spotify.com/embed/" + target.kind + "/" + target.id,
    "text/html", { ...options, useBrowserHeaders: true }).then(result => result.text).catch(() => undefined);
  const [oembed, html, embed] = await Promise.all([
    fetchTextWithTimeout("https://open.spotify.com/oembed?url=" + encodeURIComponent(canonical),
      "application/json", options)
      .then(({ text }) => JSON.parse(text) as SpotifyOEmbedPayload).catch(() => undefined),
    target.html ?? fetchTextWithTimeout(target.finalURL, "text/html", { ...options, useBrowserHeaders: true })
      .then(result => result.text).catch(() => undefined),
    loadEmbed()
  ]);
  const oembedTitle = oembed?.title?.trim();
  const artworkUrl = oembed?.thumbnail_url?.trim();
  const pageMeta = html ? extractPodcastMetadataFromHtml(html, target.finalURL) : undefined;
  const htmlTitle = html ? stripHtmlTags(extractTagText(html, ["title"]) ?? "") : undefined;
  const ogTitle = html ? extractMetaContent(html, ["og:title", "twitter:title"]) : undefined;
  let { showTitle, episodeTitle } = parseSpotifyShowAndEpisodeMeta({
    kind: target.kind,
    oembedTitle,
    ogTitle,
    ogDescription: pageMeta?.description,
    htmlTitle
  });

  if (embed) {
    // A show embed may describe its latest episode. Check the parent URI
    // before using its subtitle as the show name. Never transcribe previews.
    try {
      const json = embed.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
      const entity = json && JSON.parse(json)?.props?.pageProps?.state?.data?.entity;
      if (target.kind === "show" && entity?.type === "episode"
        && entity.relatedEntityUri === "spotify:show:" + target.id && typeof entity.subtitle === "string") {
        showTitle = entity.subtitle.trim() || showTitle;
      } else if (target.kind === "episode" && entity?.type === "episode" && entity.id === target.id && typeof entity.subtitle === "string"
        && typeof entity.title === "string") {
        showTitle = entity.subtitle.trim();
        episodeTitle = entity.title.trim();
      }
    } catch { /* preserve the public page metadata */ }
  }
  if (!showTitle || (target.kind === "episode" && !episodeTitle)) {
    throw new PodcastFeedError("feed_unavailable", "Failed to follow channel", true);
  }

  return {
    finalURL: target.finalURL,
    kind: target.kind,
    showTitle,
    episodeTitle,
    artworkUrl: artworkUrl || pageMeta?.artworkUrl
  };
}

async function resolveSpotifyPodcastEpisode(rawURL: string): Promise<ResolvedPodcastEpisode> {
  const meta = await loadSpotifyPodcastMeta(rawURL);
  const searchQuery = meta.showTitle || meta.episodeTitle;
  if (!searchQuery) {
    throw new PodcastExclusiveUnavailableError("Could not identify podcast details from this Spotify link.");
  }

  const candidates = await searchApplePodcasts(searchQuery, 10);
  const matchedShow = meta.showTitle ? matchShowCandidate(meta.showTitle, candidates) : undefined;
  if (!matchedShow) {
    throw new PodcastExclusiveUnavailableError(
      "This podcast is not publicly available via RSS outside Spotify."
    );
  }

  const feed = await loadPodcastFeed(matchedShow.feedUrl, matchedShow.collectionId);
  let item = meta.kind === "show"
    ? feed.items[0]
    : (meta.episodeTitle ? matchEpisodeInFeed(meta.episodeTitle, feed.items) : undefined);
  if (!item && meta.kind === "episode" && meta.episodeTitle && !feed.fromDirectory) {
    // Some publishers expose only a short rolling RSS window.
    const directory = await appleDirectoryFeed(matchedShow.collectionId);
    const exact = directory.items.filter(entry => normalizeMatchText(entry.title) === normalizeMatchText(meta.episodeTitle!));
    if (exact.length === 1 && !feed.items.some(entry => normalizeMatchText(entry.title) === normalizeMatchText(meta.episodeTitle!))) {
      item = exact[0];
    }
  }

  if (!item) {
    throw new PodcastExclusiveUnavailableError(
      "This episode is not publicly available via RSS outside Spotify."
    );
  }

  return {
    platform: "podcast",
    resolvedURL: meta.finalURL,
    audioUrl: item.audioUrl,
    title: item.title || meta.episodeTitle || matchedShow.title,
    showTitle: matchedShow.title || feed.title,
    authorName: matchedShow.authorName || feed.authorName || matchedShow.title,
    artworkUrl: matchedShow.artworkUrl || meta.artworkUrl || feed.artworkUrl,
    feedUrl: matchedShow.feedUrl,
    episodeKey: item.key,
    collectionId: matchedShow.collectionId,
    durationSec: item.durationSec,
    publishedAt: item.publishedAt,
    transcriptUrl: item.transcriptUrl,
    transcriptType: item.transcriptType
  };
}

async function resolveSpotifyFollowChannel(rawURL: string): Promise<ResolvedFollowChannel> {
  const meta = await loadSpotifyPodcastMeta(rawURL);
  if (!meta.showTitle) {
    throw new PodcastExclusiveUnavailableError(
      "Could not find a public RSS feed for this Spotify podcast."
    );
  }
  const candidates = await searchApplePodcasts(meta.showTitle, 10);
  const matchedShow = matchShowCandidate(meta.showTitle, candidates);
  if (!matchedShow) {
    throw new PodcastExclusiveUnavailableError(
      "This podcast is not publicly available via RSS outside Spotify."
    );
  }
  const feed = await loadPodcastFeed(matchedShow.feedUrl, matchedShow.collectionId);
  const recentItems = podcastFeedToCandidates(feed, matchedShow.feedUrl, FOLLOWING_RECENT_METADATA_LIMIT, matchedShow.collectionId);
  const latest = feed.items[0];
  return {
    platform: "podcast",
    channelKey: matchedShow.channelKey,
    title: matchedShow.title || feed.title,
    authorName: matchedShow.authorName || feed.authorName,
    feedUrl: matchedShow.feedUrl,
    sourceUrl: meta.finalURL,
    artworkUrl: matchedShow.artworkUrl || meta.artworkUrl || feed.artworkUrl,
    latestItem: latest ? {
      key: latest.key,
      title: latest.title,
      url: latest.audioUrl,
      publishedAt: latest.publishedAt
    } : undefined,
    recentItems
  };
}

async function resolveGenericPodcastPageEpisode(rawURL: string): Promise<ResolvedPodcastEpisode> {
  const { text: html, finalURL } = await fetchTextWithTimeout(
    rawURL,
    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    { useBrowserHeaders: true }
  );
  const page = extractPodcastMetadataFromHtml(html, finalURL);

  // Prefer matching inside the page's RSS feed when present so we also pick up free <podcast:transcript> & duration.
  if (page.rssUrl) {
    try {
      const { text: rssXml } = await fetchTextWithTimeout(
        page.rssUrl,
        "application/rss+xml, application/xml, text/xml"
      );
      const feed = parsePodcastRssFeed(rssXml);
      const matched = page.audioUrl
        ? feed.items.find(item => item.audioUrl === page.audioUrl)
        : feed.items.find(item => item.link === finalURL)
          ?? (page.title ? matchEpisodeInFeed(page.title, feed.items) : undefined);
      if (matched) {
        return {
          platform: "podcast",
          resolvedURL: finalURL,
          audioUrl: matched.audioUrl,
          title: matched.title,
          showTitle: feed.title,
          authorName: feed.authorName || page.authorName || feed.title,
          artworkUrl: feed.artworkUrl || page.artworkUrl,
          feedUrl: page.rssUrl,
          episodeKey: matched.key,
          durationSec: matched.durationSec,
          publishedAt: matched.publishedAt,
          transcriptUrl: matched.transcriptUrl,
          transcriptType: matched.transcriptType
        };
      }
    } catch {
      // Fall through to direct page audio URL if available.
    }
  }

  if (page.audioUrl) {
    return {
      platform: "podcast",
      resolvedURL: finalURL,
      audioUrl: page.audioUrl,
      title: page.title || "Podcast Episode",
      authorName: page.authorName || new URL(finalURL).hostname.replace(/^www\./, ""),
      artworkUrl: page.artworkUrl,
      feedUrl: page.rssUrl
    };
  }

  throw new Error("Could not find a playable podcast audio stream on this page.");
}

export async function resolvePodcastEpisode(rawURL: string): Promise<ResolvedPodcastEpisode> {
  const apple = parseApplePodcastsURL(rawURL);
  if (apple) {
    if (new URL(rawURL).searchParams.has("i") && !apple.episodeId) throw new Error("Invalid Apple episode ID");
    const countryParam = apple.country ? `&country=${encodeURIComponent(apple.country)}` : "";
    const lookupURL = `https://itunes.apple.com/lookup?id=${encodeURIComponent(apple.collectionId)}&entity=podcastEpisode&limit=200${countryParam}`;
    const payload = await fetchJsonWithTimeout<ItunesLookupResponse>(lookupURL).catch(error => {
      if (!apple.episodeId) throw error;
      return { results: [] };
    });
    const results = Array.isArray(payload.results) ? payload.results : [];
    const show = results.find((r) => r.wrapperType === "track" || r.kind === "podcast") ?? results[0];
    const episodes = results.filter(r => (r.wrapperType === "podcastEpisode" || r.kind === "podcast-episode" || Boolean(r.episodeUrl))
      && (!r.collectionId || String(r.collectionId) === apple.collectionId));

    let matchedEpisode = apple.episodeId
      ? episodes.find(ep => String(ep.trackId) === apple.episodeId && (!ep.collectionId || String(ep.collectionId) === apple.collectionId))
      : episodes[0];
    if (apple.episodeId && !matchedEpisode?.episodeUrl) {
      // A shared episode may have fallen outside the show's most recent 200 entries.
      const exact = await fetchJsonWithTimeout<ItunesLookupResponse>(
        `https://itunes.apple.com/lookup?id=${apple.episodeId}&entity=podcastEpisode${countryParam}`
      ).catch(() => undefined);
      matchedEpisode = exact?.results?.find(ep => String(ep.trackId) === apple.episodeId &&
        String(ep.collectionId) === apple.collectionId && ep.episodeUrl) ?? matchedEpisode;
    }

    const feedUrl = show?.feedUrl?.trim() || matchedEpisode?.feedUrl?.trim();
    const showTitle = show?.collectionName?.trim() || matchedEpisode?.collectionName?.trim() || show?.trackName?.trim();
    const authorName = show?.artistName?.trim() || showTitle;
    const artworkUrl = show?.artworkUrl600?.trim() || show?.artworkUrl100?.trim();

    if (matchedEpisode?.episodeUrl) {
      assertSafePublicURL(matchedEpisode.episodeUrl);
      let transcriptUrl: string | undefined;
      let transcriptType: string | undefined;
      // Check RSS for a free official <podcast:transcript> tag (Podcasting 2.0)
      if (feedUrl) {
        try {
          const { text: rssXml } = await fetchTextWithTimeout(feedUrl, rssAccept, directoryRequest);
          const feed = parsePodcastRssFeed(rssXml);
          const epGuid = matchedEpisode.episodeGuid?.trim();
          // Repeated titles are common. Never substitute another episode's captions.
          const rssMatch = (epGuid && feed.items.find(it => it.key === epGuid))
            || feed.items.find(it => it.audioUrl === matchedEpisode.episodeUrl?.trim());
          if (rssMatch?.transcriptUrl) {
            transcriptUrl = rssMatch.transcriptUrl;
            transcriptType = rssMatch.transcriptType;
          }
        } catch {
          // Optional optimization; continue with audio URL
        }
      }
      return {
        platform: "podcast",
        resolvedURL: matchedEpisode.trackViewUrl?.trim() || rawURL,
        audioUrl: matchedEpisode.episodeUrl.trim(),
        title: matchedEpisode.trackName?.trim() || showTitle || "Podcast Episode",
        showTitle,
        authorName: authorName || showTitle,
        artworkUrl: matchedEpisode.artworkUrl600?.trim() || artworkUrl,
        feedUrl,
        episodeKey: matchedEpisode.episodeGuid?.trim() || (matchedEpisode.trackId ? String(matchedEpisode.trackId) : undefined),
        collectionId: apple.collectionId,
        durationSec: matchedEpisode.trackTimeMillis ? Math.round(matchedEpisode.trackTimeMillis / 1000) : undefined,
        publishedAt: parseDateSafe(matchedEpisode.releaseDate),
        transcriptUrl,
        transcriptType
      };
    }

    if (feedUrl) {
      const { text: rssXml } = await fetchTextWithTimeout(feedUrl, rssAccept, directoryRequest);
      const feed = parsePodcastRssFeed(rssXml);
      const item = apple.episodeId ? feed.items.find(entry => {
        if (entry.key === matchedEpisode?.episodeGuid?.trim()) return true;
        const linked = entry.link && parseApplePodcastsURL(entry.link);
        return linked && linked.collectionId === apple.collectionId && linked.episodeId === apple.episodeId;
      }) : feed.items[0];
      if (item) {
        return {
          platform: "podcast",
          resolvedURL: item.link || rawURL,
          audioUrl: item.audioUrl,
          title: item.title || showTitle || feed.title,
          showTitle: showTitle || feed.title,
          authorName: authorName || feed.authorName || feed.title,
          artworkUrl: artworkUrl || feed.artworkUrl,
          feedUrl,
          episodeKey: item.key,
          collectionId: apple.collectionId,
          durationSec: item.durationSec,
          publishedAt: item.publishedAt,
          transcriptUrl: item.transcriptUrl,
          transcriptType: item.transcriptType
        };
      }
    }

    throw new Error("Could not find a playable podcast audio episode for this podcast link");
  }

  if (parseSpotifyPodcastURL(rawURL)) {
    return await resolveSpotifyPodcastEpisode(rawURL);
  }

  if (isKnownPodcastPageURL(rawURL)) {
    return await resolveGenericPodcastPageEpisode(rawURL);
  }

  if (isDirectAudioURL(rawURL)) {
    const safeUrl = assertSafePublicURL(rawURL);
    const lastSegment = decodeURIComponent(safeUrl.pathname.split("/").pop() || "Podcast Audio")
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[_-]+/g, " ")
      .trim();
    return {
      platform: "podcast",
      resolvedURL: safeUrl.toString(),
      audioUrl: safeUrl.toString(),
      title: lastSegment || "Podcast Audio",
      authorName: safeUrl.hostname.replace(/^www\./, "")
    };
  }

  // Fallback: direct RSS feed URL -> latest episode
  const { text: rssXml, finalURL } = await fetchTextWithTimeout(rawURL, "application/rss+xml, application/xml, text/xml");
  const feed = parsePodcastRssFeed(rssXml);
  const latest = feed.items[0];
  if (!latest) {
    throw new Error("No audio episodes found in RSS feed");
  }
  return {
    platform: "podcast",
    resolvedURL: latest.link || finalURL,
    audioUrl: latest.audioUrl,
    title: latest.title || feed.title,
    showTitle: feed.title,
    authorName: feed.authorName || feed.title,
    artworkUrl: feed.artworkUrl,
    feedUrl: finalURL,
    episodeKey: latest.key,
    durationSec: latest.durationSec,
    publishedAt: latest.publishedAt,
    transcriptUrl: latest.transcriptUrl,
    transcriptType: latest.transcriptType
  };
}

// Refresh expired enclosures by stable episode identity only. Never substitute
// the latest episode or a similarly titled episode when an audio link fails.
export async function refreshPodcastAudio(episode: ResolvedPodcastEpisode): Promise<string | undefined> {
  const key = episode.episodeKey;
  if (!key) return;
  const replacement = (feed: ParsedPodcastFeed) =>
    feed.items.find(item => item.key === key && item.audioUrl !== episode.audioUrl)?.audioUrl;
  if (episode.feedUrl) {
    try {
      const { text, mime } = await fetchTextWithTimeout(episode.feedUrl, rssAccept, directoryRequest);
      assertFeedXmlResponse(text, mime);
      const fresh = replacement(parsePodcastRssFeed(text));
      if (fresh) return fresh;
    } catch { /* try the public directory */ }
  }
  if (episode.collectionId) {
    const country = parseApplePodcastsURL(episode.resolvedURL)?.country;
    try { return replacement(await appleDirectoryFeed(episode.collectionId, country)); } catch { return; }
  }
}

export async function fetchPodcastOfficialTranscript(
  transcriptUrl: string,
  expectedType?: string
): Promise<string | null> {
  try {
    const { text, mime } = await fetchTextWithTimeout(
      transcriptUrl,
      "text/plain, text/vtt, application/srt, application/json, */*"
    );
    if (/html|audio\/|video\//i.test(mime)) return null;
    const parsed = parsePodcastTranscriptContent(text, /json/i.test(mime) ? mime : expectedType || mime);
    return parsed.length >= 20 ? parsed : null;
  } catch {
    return null;
  }
}

export function extractYouTubeChannelIdFromHtml(html: string): string | undefined {
  const patterns = [
    // Authoritative channel-page signals first; YouTube channel HTML embeds
    // featured/related channels under generic `"channelId"` keys.
    /<link\b[^>]*rel=["']canonical["'][^>]*href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})["']/i,
    /<link\b[^>]*href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})["'][^>]*rel=["']canonical["']/i,
    /https?:\/\/(?:www\.)?youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,})/i,
    /<meta\b[^>]*property=["']og:url["'][^>]*content=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})["']/i,
    /<meta\b[^>]*content=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})["'][^>]*property=["']og:url["']/i,
    /<meta\b[^>]*itemprop=["'](?:channelId|identifier)["'][^>]*content=["'](UC[a-zA-Z0-9_-]{20,})["']/i,
    /<meta\b[^>]*content=["'](UC[a-zA-Z0-9_-]{20,})["'][^>]*itemprop=["'](?:channelId|identifier)["']/i,
    /"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/,
    /"browseId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/,
    /"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/,
    /https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

export function extractYouTubeChannelIdFromURL(rawURL: string): string | undefined {
  try {
    const url = new URL(rawURL);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "youtube.com" && !host.endsWith(".youtube.com")) return undefined;
    const match = url.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]{20,})/i);
    if (match?.[1]) return match[1];
    if (url.pathname === "/feeds/videos.xml") {
      const id = url.searchParams.get("channel_id")?.trim();
      if (id && /^UC[a-zA-Z0-9_-]{20,}$/.test(id)) return id;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function youTubeLongVideosFeedURL(channelIdOrFeedUrl: string): string | undefined {
  const directMatch = channelIdOrFeedUrl.trim().match(/^UC([a-zA-Z0-9_-]{20,})$/);
  if (directMatch?.[1]) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${encodeURIComponent(directMatch[1])}`;
  }
  const channelId = extractYouTubeChannelIdFromURL(channelIdOrFeedUrl);
  if (channelId && channelId.startsWith("UC")) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${encodeURIComponent(channelId.slice(2))}`;
  }
  return undefined;
}

export function isYouTubeHost(rawURL: string): boolean {
  try {
    const host = new URL(rawURL).hostname.toLowerCase().replace(/^www\./, "");
    return host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be";
  } catch {
    return false;
  }
}

function isYouTubeVideoURL(rawURL: string): boolean {
  try {
    const url = new URL(rawURL);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") return url.pathname.length > 1;
    const path = url.pathname.toLowerCase();
    return (path === "/watch" && Boolean(url.searchParams.get("v")))
      || path.startsWith("/shorts/")
      || path.startsWith("/live/")
      || path.startsWith("/embed/");
  } catch {
    return false;
  }
}

export async function resolveFollowChannelFromURL(rawURL: string): Promise<ResolvedFollowChannel> {
  const channel = await resolveChannel(rawURL);
  if (channel.platform === "podcast" && !channel.latestItem) {
    throw new PodcastFeedError(
      "feed_no_audio_episodes",
      "This podcast’s public RSS feed doesn’t include playable audio episodes. It may be platform-exclusive or require a paid subscription."
    );
  }
  return channel;
}

async function resolveChannel(rawURL: string): Promise<ResolvedFollowChannel> {
  const safeUrl = assertSafePublicURL(rawURL.trim());

  // 1. Apple Podcasts show or episode URL
  const apple = parseApplePodcastsURL(safeUrl.toString());
  if (apple) {
    const countryParam = apple.country ? `&country=${encodeURIComponent(apple.country)}` : "";
    const lookupURL = `https://itunes.apple.com/lookup?id=${encodeURIComponent(apple.collectionId)}&entity=podcast${countryParam}`;
    const payload = await fetchJsonWithTimeout<ItunesLookupResponse>(lookupURL);
    const show = payload.results?.[0];
    if (!show?.feedUrl) {
      throw new Error("Could not resolve RSS feed for this Apple Podcasts show");
    }
    assertSafePublicURL(show.feedUrl);
    const feed = await loadPodcastFeed(show.feedUrl, apple.collectionId, apple.country);
    const recentItems = podcastFeedToCandidates(feed, show.feedUrl.trim(), FOLLOWING_RECENT_METADATA_LIMIT, apple.collectionId);
    const latest = feed.items[0];
    const sourceUrl = show.collectionViewUrl?.trim() || `https://podcasts.apple.com/podcast/id${apple.collectionId}`;

    return {
      platform: "podcast",
      channelKey: `podcast:itunes:${apple.collectionId}`,
      title: show.collectionName?.trim() || feed.title,
      authorName: show.artistName?.trim() || feed.authorName,
      feedUrl: show.feedUrl.trim(),
      sourceUrl,
      artworkUrl: show.artworkUrl600?.trim() || show.artworkUrl100?.trim() || feed.artworkUrl,
      latestItem: latest ? {
        key: latest.key,
        title: latest.title,
        url: latest.audioUrl,
        publishedAt: latest.publishedAt
      } : undefined,
      recentItems
    };
  }

  // 2. Spotify podcast show or episode URL -> bridge to public RSS
  if (parseSpotifyPodcastURL(safeUrl.toString())) {
    return await resolveSpotifyFollowChannel(safeUrl.toString());
  }

  // 3. YouTube channel or video URL
  if (isYouTubeHost(safeUrl.toString())) {
    let channelId = extractYouTubeChannelIdFromURL(safeUrl.toString());
    let channelArtworkUrl: string | undefined;
    if (!channelId) {
      let pageURLToInspect = safeUrl.toString();
      // Only query YouTube oEmbed for individual video URLs (channel /@handle URLs are rejected/slow on oEmbed).
      if (isYouTubeVideoURL(safeUrl.toString())) {
        try {
          const oembed = await fetchJsonWithTimeout<{ author_url?: string }>(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(safeUrl.toString())}&format=json`
          );
          if (oembed.author_url) {
            channelId = extractYouTubeChannelIdFromURL(oembed.author_url);
            if (!channelId) {
              pageURLToInspect = oembed.author_url;
            }
          }
        } catch {
          // Fall through to direct HTML fetch.
        }
      }
      if (!channelId) {
        const { text: html, finalURL } = await fetchTextWithTimeout(
          pageURLToInspect,
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          { useBrowserHeaders: true }
        );
        channelId = extractYouTubeChannelIdFromHtml(html);
        if (!isYouTubeVideoURL(pageURLToInspect)) {
          channelArtworkUrl = resolveSafeRelativeURL(
            extractMetaContent(html, ["og:image", "twitter:image"]),
            finalURL
          );
        }
      }
    }
    if (!channelId) {
      throw new Error("Could not find YouTube channel ID for this link");
    }
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
    const { authorName, recentItems } = await loadYouTubeVideos(channelId, FOLLOWING_RECENT_METADATA_LIMIT);
    const latest = recentItems[0];

    return {
      platform: "youtube",
      channelKey: `youtube:${channelId}`,
      title: authorName,
      authorName,
      feedUrl,
      sourceUrl: `https://www.youtube.com/channel/${channelId}`,
      artworkUrl: channelArtworkUrl,
      latestItem: latest ? {
        key: latest.key,
        title: latest.title,
        url: latest.url,
        publishedAt: latest.publishedAt
      } : undefined,
      recentItems
    };
  }

  // 4. Generic podcast share page -> discover alternate RSS feed
  if (isKnownPodcastPageURL(safeUrl.toString())) {
    const { text: html, finalURL } = await fetchTextWithTimeout(
      safeUrl.toString(),
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      { useBrowserHeaders: true }
    );
    const page = extractPodcastMetadataFromHtml(html, finalURL);
    if (page.rssUrl) {
      const { text: rssXml } = await fetchPodcastRssWithFallbackUA(page.rssUrl);
      const feed = parsePodcastRssFeed(rssXml);
      const hash = createHash("sha256").update(page.rssUrl.toLowerCase()).digest("hex").slice(0, 24);
      const recentItems = podcastFeedToCandidates(feed, page.rssUrl, FOLLOWING_RECENT_METADATA_LIMIT);
      const latest = feed.items[0];
      return {
        platform: "podcast",
        channelKey: `podcast:rss:${hash}`,
        title: feed.title || page.title || "Podcast",
        authorName: feed.authorName || page.authorName,
        feedUrl: page.rssUrl,
        sourceUrl: finalURL,
        artworkUrl: feed.artworkUrl || page.artworkUrl,
        latestItem: latest ? {
          key: latest.key,
          title: latest.title,
          url: latest.audioUrl,
          publishedAt: latest.publishedAt
        } : undefined,
        recentItems
      };
    }
    if (page.title) {
      const candidates = await searchApplePodcasts(page.title, 10);
      const matched = matchShowCandidate(page.title, candidates);
      if (matched) {
        const feed = await loadPodcastFeed(matched.feedUrl, matched.collectionId);
        const recentItems = podcastFeedToCandidates(feed, matched.feedUrl, FOLLOWING_RECENT_METADATA_LIMIT, matched.collectionId);
        const latest = feed.items[0];
        return {
          platform: "podcast",
          channelKey: matched.channelKey,
          title: matched.title || feed.title,
          authorName: matched.authorName || feed.authorName,
          feedUrl: matched.feedUrl,
          sourceUrl: finalURL,
          artworkUrl: matched.artworkUrl || page.artworkUrl || feed.artworkUrl,
          latestItem: latest ? {
            key: latest.key,
            title: latest.title,
            url: latest.audioUrl,
            publishedAt: latest.publishedAt
          } : undefined,
          recentItems
        };
      }
    }
    throw new Error("Could not find a public RSS feed for this podcast link.");
  }

  // 5. Direct Podcast RSS feed URL
  let rssXml: string;
  let finalURL: string;
  try {
    const res = await fetchTextWithTimeout(safeUrl.toString(), rssAccept);
    rssXml = res.text;
    finalURL = res.finalURL;
    if (!/<rss\b|<channel\b|<feed\b/i.test(rssXml) && isPodcastFeedURL(safeUrl.toString())) {
      const retryRes = await fetchTextWithTimeout(safeUrl.toString(), rssAccept, {
        userAgent: PODCAST_PLAYER_USER_AGENT,
        attempts: 1
      });
      rssXml = retryRes.text;
      finalURL = retryRes.finalURL;
    }
  } catch (error) {
    if (error instanceof PodcastFeedError && error.code === "feed_access_restricted" && error.httpStatus !== 429) {
      const retryRes = await fetchTextWithTimeout(safeUrl.toString(), rssAccept, {
        userAgent: PODCAST_PLAYER_USER_AGENT,
        attempts: 1
      });
      rssXml = retryRes.text;
      finalURL = retryRes.finalURL;
    } else {
      throw error;
    }
  }
  if (!/<rss\b|<channel\b|<feed\b/i.test(rssXml)) {
    throw new PodcastFeedError(
      "unsupported_channel_url",
      "This link doesn’t point to a supported public podcast or YouTube channel. Try searching by podcast name or pasting a public RSS or YouTube channel link."
    );
  }
  const feed = parsePodcastRssFeed(rssXml);
  const hash = createHash("sha256").update(finalURL.toLowerCase()).digest("hex").slice(0, 24);
  const recentItems = podcastFeedToCandidates(feed, finalURL, FOLLOWING_RECENT_METADATA_LIMIT);
  const latest = feed.items[0];

  return {
    platform: "podcast",
    channelKey: `podcast:rss:${hash}`,
    title: feed.title,
    authorName: feed.authorName,
    feedUrl: finalURL,
    sourceUrl: feed.link || finalURL,
    artworkUrl: feed.artworkUrl,
    latestItem: latest ? {
      key: latest.key,
      title: latest.title,
      url: latest.audioUrl,
      publishedAt: latest.publishedAt
    } : undefined,
    recentItems
  };
}

async function loadYouTubeVideos(channelId: string, limit: number, mode: FeedFetchMode = "interactive") {
  // Interactive checks stay inside the mobile client's 15s timeout; background polls get a wider window.
  const options: FetchTextOptions = mode === "background"
    ? { attempts: 2, timeoutMs: Math.min(PODCAST_BACKGROUND_FETCH_TIMEOUT_MS, 10_000) }
    : { attempts: 1, timeoutMs: Math.min(PODCAST_FETCH_TIMEOUT_MS, 4500) };
  const playlist = youTubeLongVideosFeedURL(channelId);
  if (!playlist) throw new Error("invalid_channel");
  try {
    const { text } = await fetchTextWithTimeout(playlist, "application/atom+xml, application/xml, text/xml", options);
    const feed = parseYouTubeAtomFeed(text);
    if (feed.channelId === channelId && extractTagText(text, ["yt:playlistId"]) === "UULF" + channelId.slice(2)
        && /<\/feed>\s*$/i.test(text) && feed.entries.length && feed.entries.every(entry =>
          /^[\w-]{11}$/.test(entry.videoId) && !entry.isShort && !/\/live\//i.test(entry.link))) {
      const recentItems = newestFirst(feed.entries).slice(0, limit).map(entry => ({
        key: entry.key, title: entry.title, url: "https://www.youtube.com/watch?v=" + entry.videoId,
        publishedAt: entry.publishedAt, description: entry.description, thumbnailUrl: entry.thumbnailUrl
      }));
      return { authorName: feed.authorName || feed.title, recentItems };
    }
  } catch {
    // A failed playlist request (including 404/503) still has a Videos page fallback.
  }
  const { text } = await fetchTextWithTimeout(
    "https://www.youtube.com/channel/" + channelId + "/videos?hl=en", "text/html",
    { ...options, useBrowserHeaders: true }
  );
  try {
    return parseVideosPage(text, channelId, limit);
  } catch {
    // The parser may receive a consent page or a channel without a Videos tab.
    // Do not forward schema errors or page data to clients.
    throw new PodcastFeedError("feed_unavailable", "Failed to follow channel", true);
  }
}

export type FetchRecentFeedParams = {
  platform: "podcast" | "youtube";
  feedUrl: string;
  limit?: number;
  channelKey?: string;
  sourceUrl?: string;
  mode?: FeedFetchMode;
  etag?: string;
  lastModified?: string;
};

export type FetchRecentFeedResult = {
  items: FeedItemCandidate[];
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
  discoveredFeedUrl?: string;
};

function podcastFeedToCandidates(
  feed: ParsedPodcastFeed,
  feedUrl: string,
  maxItems: number,
  collectionId?: string
): FeedItemCandidate[] {
  return feed.items.slice(0, maxItems).map((item) => ({
    fromDirectory: feed.fromDirectory,
    key: item.key,
    title: item.title,
    url: item.audioUrl,
    publishedAt: item.publishedAt,
    durationSec: item.durationSec,
    description: item.description,
    thumbnailUrl: feed.artworkUrl,
    episode: {
      platform: "podcast",
      resolvedURL: item.link || feedUrl,
      audioUrl: item.audioUrl,
      title: item.title,
      showTitle: feed.title,
      authorName: feed.authorName,
      artworkUrl: feed.artworkUrl,
      feedUrl,
      episodeKey: item.key,
      collectionId,
      durationSec: item.durationSec,
      transcriptUrl: item.transcriptUrl,
      transcriptType: item.transcriptType
    }
  }));
}

export async function fetchRecentFeedWithMeta(params: FetchRecentFeedParams): Promise<FetchRecentFeedResult> {
  const maxItems = Math.max(1, params.limit ?? FOLLOWING_RECENT_METADATA_LIMIT);

  if (params.platform === "youtube") {
    const channelId = extractYouTubeChannelIdFromURL(params.feedUrl);
    if (!channelId) throw new Error("invalid_channel");
    const items = (await loadYouTubeVideos(channelId, maxItems, params.mode ?? "interactive")).recentItems;
    return { items };
  }

  const apple = params.sourceUrl ? parseApplePodcastsURL(params.sourceUrl) : null;
  const collectionId = params.channelKey?.match(/^podcast:(?:itunes|apple):(\d+)$/)?.[1] ?? apple?.collectionId;
  const feed = await loadPodcastFeed(params.feedUrl, collectionId, apple?.country, {
    mode: params.mode ?? "interactive",
    etag: params.etag,
    lastModified: params.lastModified
  });
  if (feed.notModified) {
    return {
      items: [],
      notModified: true,
      etag: feed.etag,
      lastModified: feed.lastModified
    };
  }
  const effectiveFeedUrl = feed.discoveredFeedUrl || params.feedUrl;
  return {
    items: podcastFeedToCandidates(feed, effectiveFeedUrl, maxItems, collectionId),
    etag: feed.etag,
    lastModified: feed.lastModified,
    discoveredFeedUrl: feed.discoveredFeedUrl
  };
}

export async function fetchRecentFeedItems(params: FetchRecentFeedParams): Promise<FeedItemCandidate[]> {
  const result = await fetchRecentFeedWithMeta(params);
  return result.items;
}

export async function fetchLatestFeedItem(params: {
  platform: "podcast" | "youtube";
  feedUrl: string;
}): Promise<FeedItemCandidate | null> {
  const items = await fetchRecentFeedItems({ ...params, limit: 1 });
  return items[0] ?? null;
}
