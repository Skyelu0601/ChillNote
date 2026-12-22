import { meteredFetch as fetch } from "./aiUsage.js";
import {
  extractGeminiResponseText,
  geminiFinishReason,
  isLikelyMalformedJsonOutput
} from "./geminiResponse.js";
import { trackMediaImport, classifyMediaInput, type MediaTracker, type MediaTransport } from "./mediaImportUsage.js";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pipeline } from "node:stream/promises";
import { createWriteStream, promises as fs } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { fetchInstagramMediaWithApify } from "./apifyInstagram.js";
import { fetchTikTokMediaWithApify } from "./apifyTikTok.js";
import {
  FOLLOWING_MAX_AUTO_EPISODE_SECONDS,
  PodcastExclusiveUnavailableError,
  fetchPodcastOfficialTranscript,
  fetchSafePublicResponse,
  isPodcastURL,
  resolvePodcastEpisode,
  refreshPodcastAudio,
  type ResolvedPodcastEpisode
} from "./podcast.js";
import {
  readNodeStreamTextWithLimit,
  readResponseBufferWithLimit,
  readResponseTextWithLimit,
  ResponseTooLargeError
} from "./safeHttp.js";
import { fetchYouTubeSubtitlesWithApify } from "./apifyYouTube.js";
import {
  PodcastCloudRunAsrError,
  loadPodcastCloudRunAsrConfig,
  transcribePodcastWithCloudRunJob
} from "./podcastCloudRunAsr.js";

const execFileAsync = promisify(execFile);

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || "";
const MEDIA_LINK_RESOLVER_URL =
  process.env.MEDIA_LINK_TRANSCRIPT_RESOLVER_URL?.trim()
  || process.env.TIKTOK_TRANSCRIPT_RESOLVER_URL?.trim()
  || "";
const MEDIA_LINK_RESOLVER_TOKEN =
  process.env.MEDIA_LINK_TRANSCRIPT_RESOLVER_TOKEN?.trim()
  || process.env.TIKTOK_TRANSCRIPT_RESOLVER_TOKEN?.trim()
  || "";
const MEDIA_LINK_YTDLP_BIN =
  process.env.MEDIA_LINK_YTDLP_BIN?.trim()
  || "yt-dlp";
const MEDIA_LINK_FFMPEG_BIN =
  process.env.MEDIA_LINK_FFMPEG_BIN?.trim()
  || process.env.TIKTOK_FFMPEG_BIN?.trim()
  || "ffmpeg";
const MEDIA_LINK_USE_YTDLP =
  process.env.MEDIA_LINK_TRANSCRIPT_USE_YTDLP
  ?? process.env.TIKTOK_TRANSCRIPT_USE_YTDLP
  ?? "true";
const MEDIA_LINK_EXTRACT_AUDIO =
  process.env.MEDIA_LINK_TRANSCRIPT_EXTRACT_AUDIO
  ?? process.env.TIKTOK_TRANSCRIPT_EXTRACT_AUDIO
  ?? "true";
const MEDIA_LINK_DOWNLOAD_TIMEOUT_MS = Number(
  process.env.MEDIA_LINK_TRANSCRIPT_DOWNLOAD_TIMEOUT_MS
  ?? process.env.TIKTOK_TRANSCRIPT_DOWNLOAD_TIMEOUT_MS
  ?? 90_000
);
const MEDIA_LINK_RESOLVER_TIMEOUT_MS = Number(
  process.env.MEDIA_LINK_TRANSCRIPT_RESOLVER_TIMEOUT_MS
  ?? process.env.TIKTOK_TRANSCRIPT_RESOLVER_TIMEOUT_MS
  ?? 45_000
);
const MEDIA_LINK_TRANSCRIBE_TIMEOUT_MS = Number(
  process.env.MEDIA_LINK_TRANSCRIPT_TIMEOUT_MS
  ?? process.env.TIKTOK_TRANSCRIPT_TIMEOUT_MS
  ?? 180_000
);
const MEDIA_LINK_MAX_MEDIA_MB = Number(
  process.env.MEDIA_LINK_TRANSCRIPT_MAX_MEDIA_MB
  ?? process.env.TIKTOK_TRANSCRIPT_MAX_MEDIA_MB
  ?? 100
);
const MEDIA_LINK_APIFY_TOKEN =
  process.env.MEDIA_LINK_APIFY_TOKEN?.trim()
  || process.env.APIFY_TOKEN?.trim()
  || "";
const MEDIA_LINK_APIFY_INSTAGRAM_FALLBACK =
  process.env.MEDIA_LINK_APIFY_INSTAGRAM_FALLBACK
  ?? process.env.MEDIA_LINK_APIFY_FALLBACK
  ?? "true";
const MEDIA_LINK_APIFY_INSTAGRAM_ACTOR_ID =
  process.env.MEDIA_LINK_APIFY_INSTAGRAM_ACTOR_ID?.trim()
  || "apify~instagram-scraper";
const MEDIA_LINK_APIFY_TIKTOK_FALLBACK =
  process.env.MEDIA_LINK_APIFY_TIKTOK_FALLBACK
  ?? process.env.MEDIA_LINK_APIFY_FALLBACK
  ?? "true";
const MEDIA_LINK_APIFY_TIKTOK_ACTOR_ID =
  process.env.MEDIA_LINK_APIFY_TIKTOK_ACTOR_ID?.trim()
  || "clockworks~tiktok-video-scraper";
const MEDIA_LINK_APIFY_YOUTUBE_FALLBACK =
  process.env.MEDIA_LINK_APIFY_YOUTUBE_FALLBACK
  ?? process.env.MEDIA_LINK_APIFY_FALLBACK
  ?? "true";
const MEDIA_LINK_APIFY_YOUTUBE_ACTOR_ID =
  process.env.MEDIA_LINK_APIFY_YOUTUBE_ACTOR_ID?.trim()
  || "streamers~youtube-scraper";
const MEDIA_LINK_APIFY_TIMEOUT_MS = Number(
  process.env.MEDIA_LINK_APIFY_TIMEOUT_MS
  ?? 90_000
) || 90_000;
const MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD = Number(
  process.env.MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD
  ?? 0.05
) || 0.05;
const MEDIA_LINK_SILENT_VIDEO_OCR =
  process.env.MEDIA_LINK_SILENT_VIDEO_OCR
  ?? "true";
const MEDIA_LINK_SILENT_VIDEO_MAX_FRAMES = Math.max(
  1,
  Math.min(10, Number(process.env.MEDIA_LINK_SILENT_VIDEO_MAX_FRAMES ?? 6) || 6)
);

const mediaOEmbedSchema = z.object({
  title: z.string().optional().nullable(),
  author_name: z.string().optional().nullable(),
  author_url: z.string().optional().nullable(),
  author_unique_id: z.string().optional().nullable(),
  embed_product_id: z.string().optional().nullable(),
  html: z.string().optional().nullable()
});

const resolverResponseSchema = z.object({
  mediaURL: z.string().url().optional(),
  mediaBase64: z.string().min(1).optional(),
  mimeType: z.string().min(1).optional(),
  fileName: z.string().min(1).optional(),
  title: z.string().optional(),
  authorName: z.string().optional(),
  durationSec: z.number().nonnegative().optional()
});

export type MediaLinkTranscriptReason =
  | "invalid_tiktok_url"
  | "resolver_not_configured"
  | "short_link_resolve_failed"
  | "metadata_fetch_failed"
  | "media_fetch_failed"
  | "media_fetch_forbidden"
  | "media_fetch_login_required"
  | "media_fetch_rate_limited"
  | "media_too_large"
  | "live_stream_unavailable"
  | "photo_no_text"
  | "transcription_timeout"
  | "transcription_empty"
  | "transcription_failed"
  | "private_or_unavailable_video"
  | "podcast_exclusive_unavailable"
  | "rate_limited"
  | "server_configuration_error";

type MediaLinkMetadata = {
  platform: MediaLinkPlatform;
  resolvedURL?: string;
  title?: string;
  authorName?: string;
  authorURL?: string;
  authorUniqueID?: string;
  videoID?: string;
  podcastEpisode?: ResolvedPodcastEpisode;
  // Reuse the fallback extraction when looking for captions.
  ytDlpInfo?: YtDlpInfo;
  // Remember metadata-stage yt-dlp failures to avoid duplicate requests.
  ytDlpInfoFailedReason?: MediaLinkTranscriptReason;
  ytDlpInfoErrorMessage?: string;
};

type MediaLinkPlatform = "tiktok" | "youtube" | "instagram" | "podcast";

type PreparedImage = {
  bytes: Buffer;
  mimeType: string;
};

type PreparedMedia = {
  kind?: "media" | "images";
  audioExtracted?: boolean;
  bytes: Buffer;
  mimeType: string;
  images?: PreparedImage[];
  fileName?: string;
  videoFilePath?: string;
  cleanupPaths?: string[];
  durationSec?: number;
  transport?: MediaTransport;
  metadataPatch?: Partial<MediaLinkMetadata>;
};

type YtDlpCaptionFormat = {
  ext?: string;
  url?: string;
  name?: string;
};

type YtDlpInfo = {
  duration?: number;
  id?: string;
  title?: string;
  description?: string;
  language?: string;
  uploader?: string;
  uploader_id?: string;
  channel?: string;
  channel_id?: string;
  creator?: string;
  webpage_url?: string;
  is_live?: boolean;
  live_status?: string;
  subtitles?: Record<string, YtDlpCaptionFormat[]>;
  automatic_captions?: Record<string, YtDlpCaptionFormat[]>;
};

export type MediaLinkTranscriptMetadata = {
  resolvedURL: string;
  videoID?: string;
  title?: string;
  authorName?: string;
  authorHandle?: string;
  durationSec?: number;
  mimeType?: string;
};

export type MediaLinkTranscriptResponse = {
  available: boolean;
  text: string | null;
  reason: MediaLinkTranscriptReason | null;
  metadata?: MediaLinkTranscriptMetadata;
};

export class MediaLinkTranscriptError extends Error {
  reason: MediaLinkTranscriptReason;
  metadata?: MediaLinkTranscriptMetadata;

  constructor(reason: MediaLinkTranscriptReason, message?: string, metadata?: MediaLinkTranscriptMetadata) {
    super(message ?? reason);
    this.reason = reason;
    this.metadata = metadata;
  }

  withMetadata(metadata: MediaLinkTranscriptMetadata): MediaLinkTranscriptError {
    if (!this.metadata) {
      this.metadata = metadata;
    }
    return this;
  }
}

export class AutoEpisodeTooLongError extends Error {}

export type TranscribeMediaLinkOptions = {
  allowApify?: boolean;
};

export async function transcribeMediaLinkURL(
  rawURL: string,
  episode?: ResolvedPodcastEpisode,
  automatic = false,
  options: TranscribeMediaLinkOptions = {}
): Promise<MediaLinkTranscriptResponse> {
  return trackMediaImport(tracker => transcribeTrackedMediaLink(rawURL, tracker, episode, automatic, options));
}

async function transcribeTrackedMediaLink(
  rawURL: string,
  tracker: MediaTracker,
  episode?: ResolvedPodcastEpisode,
  automatic = false,
  options: TranscribeMediaLinkOptions = {}
): Promise<MediaLinkTranscriptResponse> {
  const allowApify = options.allowApify !== false;
  const platform = episode ? "podcast" : detectMediaLinkPlatform(rawURL);
  if (!platform) throw new MediaLinkTranscriptError("invalid_tiktok_url");
  if (platform === "podcast") return transcribePodcastMediaLink(rawURL, tracker, episode);
  if (!GEMINI_API_KEY) {
    throw new MediaLinkTranscriptError("server_configuration_error", "GEMINI_API_KEY is not configured");
  }

  const resolvedURL = await resolveMediaLinkURL(rawURL, platform);
  const metadata = await fetchMediaLinkMetadata(resolvedURL, platform);
  const responseMetadata = makeTranscriptResponseMetadata(resolvedURL, metadata);

  try {
    const caption = await fetchPreferredCaption(resolvedURL, metadata, allowApify);
    if (caption) {
      await tracker.select({ method: "captions", transport: caption.transport, inputMimeType: caption.mimeType });
      return {
        available: true,
        text: caption.text,
        reason: null,
        metadata: {
          ...responseMetadata,
          ...caption.metadata,
          mimeType: caption.mimeType
        }
      };
    }

    const media = await prepareMediaLinkMedia(resolvedURL, metadata, allowApify);
    const effectiveMetadata: MediaLinkMetadata = media.metadataPatch
      ? {
          ...metadata,
          resolvedURL: metadata.resolvedURL ?? media.metadataPatch.resolvedURL,
          videoID: metadata.videoID ?? media.metadataPatch.videoID,
          title: metadata.title ?? media.metadataPatch.title,
          authorName: metadata.authorName ?? media.metadataPatch.authorName,
          authorUniqueID: metadata.authorUniqueID ?? media.metadataPatch.authorUniqueID
        }
      : metadata;
    const effectiveResponseMetadata = makeTranscriptResponseMetadata(resolvedURL, effectiveMetadata);
    try {
      if (media.kind === "images" && media.images?.length) {
        const firstMimeType = media.images[0].mimeType || "image/jpeg";
        await tracker.select({
          method: "image_ocr",
          transport: media.transport ?? "apify",
          inputMimeType: firstMimeType
        });
        const extracted = await extractTextFromImages(media.images, effectiveMetadata, "slideshow");
        const trimmed = extracted.trim();
        if (!trimmed) {
          throw new MediaLinkTranscriptError("photo_no_text", "No readable text found in images", effectiveResponseMetadata);
        }

        return {
          available: true,
          text: trimmed,
          reason: null,
          metadata: {
            ...effectiveResponseMetadata,
            mimeType: firstMimeType
          }
        };
      }

      await tracker.select({
        method: classifyMediaInput(media.mimeType, media.audioExtracted),
        transport: media.transport ?? (MEDIA_LINK_RESOLVER_URL ? "resolver" : "yt_dlp"),
        inputMimeType: media.mimeType
      });
      if (automatic) {
        const duration = media.durationSec ?? metadata.ytDlpInfo?.duration
          ?? (media.videoFilePath ? await probeVideoDurationSec(media.videoFilePath) : undefined);
        if (duration && duration > FOLLOWING_MAX_AUTO_EPISODE_SECONDS) throw new AutoEpisodeTooLongError();
      }
      const text = await transcribeMedia(
        media.bytes,
        media.mimeType,
        effectiveMetadata,
        media.durationSec ?? metadata.ytDlpInfo?.duration
      );
      const trimmed = text.trim();
      if (trimmed) {
        return {
          available: true,
          text: trimmed,
          reason: null,
          metadata: {
            ...effectiveResponseMetadata,
            durationSec: media.durationSec,
            mimeType: media.mimeType
          }
        };
      }

      if (MEDIA_LINK_SILENT_VIDEO_OCR !== "false") {
        const onScreenText = await extractOnScreenTextFromSilentVideo(
          resolvedURL,
          effectiveMetadata,
          media
        );
        if (onScreenText) {
          return {
            available: true,
            text: onScreenText,
            reason: null,
            metadata: {
              ...effectiveResponseMetadata,
              durationSec: media.durationSec,
              mimeType: "image/jpeg"
            }
          };
        }
      }

      throw new MediaLinkTranscriptError("transcription_empty", "Transcript is empty", effectiveResponseMetadata);
    } finally {
      await cleanupTemporaryFiles(media.cleanupPaths);
    }
  } catch (error) {
    if (error instanceof MediaLinkTranscriptError) {
      throw error.withMetadata(responseMetadata);
    }
    throw error;
  }
}

const MEDIA_LINK_PODCAST_MAX_MB = Number(
  process.env.MEDIA_LINK_PODCAST_MAX_MB ?? 250
) || 250;
const MEDIA_LINK_PODCAST_CHUNK_SECONDS = Math.max(
  300,
  Number(process.env.MEDIA_LINK_PODCAST_CHUNK_SECONDS ?? 600) || 600
);
const MEDIA_LINK_PODCAST_MAX_CHUNKS = Math.max(
  1,
  Number(process.env.MEDIA_LINK_PODCAST_MAX_CHUNKS ?? 24) || 24
);

export async function fetchPodcastAudioResponse(episode: ResolvedPodcastEpisode, signal: AbortSignal) {
  const fetchAudio = async (url: string, userAgent = "ChillScript/1.0 (+https://www.chillnoteai.com)") => {
    const { response } = await fetchSafePublicResponse(url, {
      headers: {
        "User-Agent": userAgent,
        "Accept": "*/*",
        // Explicitly set Accept-Language so Node undici does not send "*",
        // which causes hosts like Captivate.fm to return HTTP 404.
        "Accept-Language": "en-US,en;q=0.9"
      },
      signal,
      maxRedirects: 15
    });
    const mime = response.headers.get("content-type") ?? "";
    if (response.ok && (/^(?:text\/|application\/(?:json|xml|xhtml))/i.test(mime)
        || response.status === 204 || response.headers.get("content-length") === "0")) {
      await response.body?.cancel();
      throw new MediaLinkTranscriptError("media_fetch_failed");
    }
    return response;
  };
  let first: Response;
  try {
    first = await fetchAudio(episode.audioUrl);
  } catch (error) {
    if (signal.aborted) throw error;
    const fresh = await refreshPodcastAudio(episode);
    if (!fresh) throw error;
    return fetchAudio(fresh);
  }
  if (first.ok || first.status === 429 || signal.aborted) return first;
  const firstStatus = first.status;
  await first.body?.cancel();
  const fresh = await refreshPodcastAudio(episode);
  if (fresh) {
    return fetchAudio(fresh);
  }
  // Retry once on transient ad-insertion/CDN errors (e.g., Simplecast AIS fallback 401 or 5xx)
  // using a standard podcast player User-Agent for 401/403 responses.
  if (firstStatus === 401 || firstStatus === 403 || firstStatus >= 500) {
    const fallbackUA = (firstStatus === 401 || firstStatus === 403)
      ? "AppleCoreMedia/1.0.0.21E236 (iPhone; U; CPU OS 17_4_1 like Mac OS X; en_us)"
      : "ChillScript/1.0 (+https://www.chillnoteai.com)";
    return fetchAudio(episode.audioUrl, fallbackUA);
  }
  return first;
}

async function transcribePodcastMediaLink(
  rawURL: string,
  tracker: MediaTracker,
  knownEpisode?: ResolvedPodcastEpisode
): Promise<MediaLinkTranscriptResponse> {
  let episode: ResolvedPodcastEpisode;
  try {
    episode = knownEpisode ?? await resolvePodcastEpisode(rawURL);
  } catch (error) {
    if (error instanceof PodcastExclusiveUnavailableError) {
      throw new MediaLinkTranscriptError(
        "podcast_exclusive_unavailable",
        error.message,
        { resolvedURL: rawURL }
      );
    }
    throw new MediaLinkTranscriptError(
      "metadata_fetch_failed",
      `Failed to resolve podcast link: ${String(error)}`
    );
  }

  const metadata: MediaLinkMetadata = {
    platform: "podcast",
    resolvedURL: episode.resolvedURL,
    title: episode.title,
    authorName: episode.authorName ?? episode.showTitle,
    videoID: episode.episodeKey ?? episode.collectionId,
    podcastEpisode: episode
  };
  const responseMetadata: MediaLinkTranscriptMetadata = {
    resolvedURL: episode.resolvedURL,
    videoID: metadata.videoID,
    title: episode.title,
    authorName: metadata.authorName,
    durationSec: episode.durationSec
  };

  // Free path: if the podcast RSS provides an official <podcast:transcript>, use it directly ($0 AI cost).
  if (episode.transcriptUrl) {
    const officialText = await fetchPodcastOfficialTranscript(episode.transcriptUrl, episode.transcriptType);
    if (officialText) {
      await tracker.select({
        method: "captions",
        transport: "podcast_rss",
        inputMimeType: episode.transcriptType || "text/plain"
      });
      return {
        available: true,
        text: officialText,
        reason: null,
        metadata: {
          ...responseMetadata,
          mimeType: episode.transcriptType || "text/plain"
        }
      };
    }
  }

  const cloudRunConfig = loadPodcastCloudRunAsrConfig();
  if (!cloudRunConfig && !GEMINI_API_KEY) {
    throw new MediaLinkTranscriptError("server_configuration_error");
  }
  const workDir = join(tmpdir(), `chillscript-podcast-${randomUUID()}`);
  await fs.mkdir(workDir, { recursive: true });
  try {
    const rawAudioPath = join(workDir, "input.audio");
    const downloadAbort = new AbortController();
    const downloadTimeout = setTimeout(() => downloadAbort.abort(), Math.max(MEDIA_LINK_DOWNLOAD_TIMEOUT_MS, 180_000));
    let downloadedMimeType = "audio/mpeg";
    try {
      const response = await fetchPodcastAudioResponse(episode, downloadAbort.signal);
      if (!response.ok) {
        await response.body?.cancel();
        const reason: MediaLinkTranscriptReason = response.status === 403
          ? "media_fetch_forbidden"
          : response.status === 429
            ? "media_fetch_rate_limited"
            : "media_fetch_failed";
        throw new MediaLinkTranscriptError(reason, `Podcast audio HTTP ${response.status}`, responseMetadata);
      }

      const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
      if (contentType && contentType.startsWith("audio/")) {
        downloadedMimeType = contentType;
      }

      const maxBytes = MEDIA_LINK_PODCAST_MAX_MB * 1024 * 1024;
      const contentLength = Number(response.headers.get("content-length") ?? 0);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new MediaLinkTranscriptError(
          "media_too_large",
          `Podcast audio exceeded ${MEDIA_LINK_PODCAST_MAX_MB}MB`,
          responseMetadata
        );
      }

      if (!response.body) throw new MediaLinkTranscriptError("media_fetch_failed", "Missing podcast stream");
      let received = 0;
      await pipeline(response.body, async function* (chunks) {
        for await (const chunk of chunks) {
          received += chunk.length;
          if (received > maxBytes) {
            throw new MediaLinkTranscriptError("media_too_large", "Podcast download exceeds limit", responseMetadata);
          }
          yield chunk;
        }
      }, createWriteStream(rawAudioPath));
      if (!received) throw new MediaLinkTranscriptError("media_fetch_failed");
    } catch (error: any) {
      if (error instanceof MediaLinkTranscriptError) throw error;
      if (error?.name === "AbortError") {
        throw new MediaLinkTranscriptError("media_fetch_failed", "Podcast audio download timed out", responseMetadata);
      }
      throw new MediaLinkTranscriptError("media_fetch_failed", String(error), responseMetadata);
    } finally {
      downloadAbort.abort();
      clearTimeout(downloadTimeout);
    }

    const probedDurationSec = (knownEpisode || (cloudRunConfig && cloudRunConfig.minDurationSec > 0))
      ? await probeVideoDurationSec(rawAudioPath)
      : undefined;
    if (knownEpisode && probedDurationSec && probedDurationSec > FOLLOWING_MAX_AUTO_EPISODE_SECONDS) {
      throw new AutoEpisodeTooLongError();
    }

    const effectiveDurationSec = probedDurationSec ?? episode.durationSec;
    const shouldUseCloudRun = Boolean(
      cloudRunConfig
      && (
        cloudRunConfig.minDurationSec <= 0
        || effectiveDurationSec === undefined
        || effectiveDurationSec >= cloudRunConfig.minDurationSec
      )
    );

    if (shouldUseCloudRun && cloudRunConfig) {
      let uploadPath = rawAudioPath;
      let uploadMimeType = downloadedMimeType;
      let compressedForAsr = false;
      const singleAsrPath = join(workDir, "podcast-asr.mp3");
      try {
        await execFileAsync(MEDIA_LINK_FFMPEG_BIN, [
          "-y",
          "-protocol_whitelist", "file",
          "-i", rawAudioPath,
          "-vn",
          "-ac", "1",
          "-ar", "16000",
          "-b:a", "32k",
          singleAsrPath
        ], { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 });
        uploadPath = singleAsrPath;
        uploadMimeType = "audio/mpeg";
        compressedForAsr = true;
      } catch {
        // Fall back to the downloaded raw audio file if ffmpeg is unavailable.
      }

      try {
        const audioBytes = await fs.readFile(uploadPath);
        await tracker.select({
          method: classifyMediaInput(uploadMimeType, compressedForAsr),
          transport: "cloud_run_asr",
          inputMimeType: uploadMimeType
        });
        const asrResult = await transcribePodcastWithCloudRunJob(
          {
            audioBytes,
            mimeType: uploadMimeType,
            title: metadata.title,
            authorName: metadata.authorName
          },
          { config: cloudRunConfig }
        );
        return {
          available: true,
          text: asrResult.text,
          reason: null,
          metadata: {
            ...responseMetadata,
            durationSec: asrResult.durationSec ?? responseMetadata.durationSec,
            mimeType: uploadMimeType
          }
        };
      } catch (error) {
        if (cloudRunConfig.fallbackToGemini && GEMINI_API_KEY) {
          console.warn(JSON.stringify({
            event: "podcast_cloud_run_asr_fallback",
            error: error instanceof Error ? error.message : String(error)
          }));
        } else if (error instanceof PodcastCloudRunAsrError) {
          const reason: MediaLinkTranscriptReason = error.code === "timeout"
            ? "transcription_timeout"
            : error.code === "empty"
              ? "transcription_empty"
              : "transcription_failed";
          throw new MediaLinkTranscriptError(reason, error.message, responseMetadata);
        } else {
          throw new MediaLinkTranscriptError("transcription_failed", String(error), responseMetadata);
        }
      }
    }

    if (!GEMINI_API_KEY) {
      throw new MediaLinkTranscriptError("server_configuration_error");
    }

    // Transcode & segment into lightweight mono speech MP3 chunks (~1.8MB per 10 min)
    // so long episodes (60-180 min) stay comfortably under Gemini inline payload & output limits.
    const chunkPattern = join(workDir, "chunk-%03d.mp3");
    let chunkFiles: string[] = [];
    let chunkMimeType = "audio/mpeg";
    try {
      await execFileAsync(MEDIA_LINK_FFMPEG_BIN, [
        "-y",
        "-protocol_whitelist", "file",
        "-i", rawAudioPath,
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-b:a", "24k",
        "-f", "segment",
        "-segment_time", String(MEDIA_LINK_PODCAST_CHUNK_SECONDS),
        "-reset_timestamps", "1",
        chunkPattern
      ], { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 });

      const entries = await fs.readdir(workDir);
      chunkFiles = entries
        .filter((name) => /^chunk-\d+\.mp3$/i.test(name))
        .sort()
        .map((name) => join(workDir, name));
    } catch {
      // Fallback if ffmpeg is unavailable on host: use raw file if within safe inline size
      const stat = await fs.stat(rawAudioPath);
      if (stat.size > 18 * 1024 * 1024) {
        throw new MediaLinkTranscriptError(
          "media_too_large",
          "Podcast audio requires ffmpeg compression for files over 18MB",
          responseMetadata
        );
      }
      chunkFiles = [rawAudioPath];
      chunkMimeType = downloadedMimeType;
    }

    if (knownEpisode && (chunkFiles.length - 1) * MEDIA_LINK_PODCAST_CHUNK_SECONDS >= FOLLOWING_MAX_AUTO_EPISODE_SECONDS) {
      throw new AutoEpisodeTooLongError();
    }
    if (chunkFiles.length === 0) {
      throw new MediaLinkTranscriptError("media_fetch_failed", "Failed to prepare podcast audio chunks", responseMetadata);
    }
    if (chunkFiles.length > MEDIA_LINK_PODCAST_MAX_CHUNKS) {
      throw new MediaLinkTranscriptError(
        "media_too_large",
        `Podcast audio exceeded maximum ${MEDIA_LINK_PODCAST_MAX_CHUNKS} transcription segments`,
        responseMetadata
      );
    }

    await tracker.select({
      method: classifyMediaInput(chunkMimeType, true),
      transport: "gemini_chunks",
      inputMimeType: chunkMimeType
    });

    const parts: string[] = [];
    for (const chunkPath of chunkFiles) {
      const chunkBytes = await fs.readFile(chunkPath);
      let chunkText = "";
      let lastChunkErr: unknown;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          chunkText = (await transcribeMedia(
            chunkBytes,
            chunkMimeType,
            metadata,
            MEDIA_LINK_PODCAST_CHUNK_SECONDS
          )).trim();
          lastChunkErr = undefined;
          break;
        } catch (error) {
          lastChunkErr = error;
          const isMaxTokensExhausted = error instanceof MediaLinkTranscriptError
            && error.message.includes("MAX_TOKENS");
          const retryable = error instanceof MediaLinkTranscriptError
            && !isMaxTokensExhausted
            && (error.reason === "transcription_failed" || error.reason === "transcription_timeout");
          if (retryable && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            continue;
          }
          throw error;
        }
      }
      if (lastChunkErr) throw lastChunkErr;
      if (chunkText) {
        parts.push(chunkText);
      }
    }

    const fullTranscript = parts.join("\n").trim();
    if (!fullTranscript) {
      throw new MediaLinkTranscriptError("transcription_empty", "Podcast transcript is empty", responseMetadata);
    }

    return {
      available: true,
      text: fullTranscript,
      reason: null,
      metadata: {
        ...responseMetadata,
        mimeType: chunkMimeType
      }
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export function isTikTokURL(rawURL: string): boolean {
  return detectMediaLinkPlatform(rawURL) === "tiktok";
}

export function isTikTokPhotoURL(rawURL: string): boolean {
  try {
    const parsed = new URL(rawURL);
    return detectMediaLinkPlatform(rawURL) === "tiktok" && /\/photo\/\d+/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isSupportedMediaLinkURL(rawURL: string): boolean {
  return detectMediaLinkPlatform(rawURL) != null;
}

export async function transcribeTikTokURL(rawURL: string): Promise<MediaLinkTranscriptResponse> {
  if (!isTikTokURL(rawURL)) {
    throw new MediaLinkTranscriptError("invalid_tiktok_url");
  }

  return await transcribeMediaLinkURL(rawURL);
}

function detectMediaLinkPlatform(rawURL: string): MediaLinkPlatform | null {
  try {
    const url = new URL(rawURL);
    if (!["http:", "https:"].includes(url.protocol)) return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
      return "tiktok";
    }
    if (
      host === "youtube.com"
      || host.endsWith(".youtube.com")
      || host === "youtu.be"
      || host === "youtube-nocookie.com"
      || host.endsWith(".youtube-nocookie.com")
    ) {
      return "youtube";
    }
    if (host === "instagram.com" || host.endsWith(".instagram.com")) {
      return "instagram";
    }
    if (isPodcastURL(rawURL)) {
      return "podcast";
    }
    return null;
  } catch {
    return null;
  }
}

export function isHandledTikTokTranscriptError(error: unknown): error is MediaLinkTranscriptError {
  return error instanceof MediaLinkTranscriptError;
}

function makeTranscriptResponseMetadata(
  resolvedURL: string,
  metadata: MediaLinkMetadata
): MediaLinkTranscriptMetadata {
  return {
    resolvedURL: metadata.resolvedURL ?? resolvedURL,
    videoID: metadata.videoID,
    title: metadata.title,
    authorName: metadata.authorName,
    authorHandle: metadata.authorUniqueID
  };
}

function buildGeminiGenerateContentURL(model: string): string {
  const encodedModel = encodeURIComponent(model);
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`;
}

export function needsMediaLinkRedirectResolution(rawURL: string, platform: MediaLinkPlatform): boolean {
  const url = new URL(rawURL);
  const normalizedHost = url.hostname.toLowerCase().replace(/^www\./, "");
  return (
    platform === "tiktok" && (
      normalizedHost === "vm.tiktok.com"
      || normalizedHost === "vt.tiktok.com"
      || (normalizedHost === "tiktok.com" && url.pathname.startsWith("/t/"))
    )
  ) || (platform === "instagram" && url.pathname.startsWith("/share/"));
}

async function resolveMediaLinkURL(rawURL: string, platform: MediaLinkPlatform): Promise<string> {
  const url = new URL(rawURL);
  if (!needsMediaLinkRedirectResolution(rawURL, platform)) {
    return normalizeMediaLinkURL(url.toString(), platform);
  }

  try {
    const response = await fetch(url.toString(), {
      redirect: "follow",
      headers: makeBrowserHeaders(),
      timeout: 15_000
    });
    return normalizeMediaLinkURL(response.url || url.toString(), platform);
  } catch (error) {
    throw new MediaLinkTranscriptError("short_link_resolve_failed", String(error));
  }
}

export function normalizeMediaLinkURL(rawURL: string, platform: MediaLinkPlatform): string {
  if (platform === "instagram") {
    try {
      const url = new URL(rawURL);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (host !== "instagram.com" && !host.endsWith(".instagram.com")) {
        return rawURL;
      }
      const match = url.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)\/?$/i);
      if (match?.[1] && match?.[2]) {
        return `https://www.instagram.com/${match[1].toLowerCase()}/${match[2]}/`;
      }
      return rawURL;
    } catch {
      return rawURL;
    }
  }

  if (platform !== "youtube") {
    return rawURL;
  }

  try {
    const url = new URL(rawURL);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (
      host !== "youtube.com"
      && !host.endsWith(".youtube.com")
      && host !== "youtu.be"
      && host !== "youtube-nocookie.com"
      && !host.endsWith(".youtube-nocookie.com")
    ) {
      return rawURL;
    }

    if (host === "youtu.be") {
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments[0]?.toLowerCase() === "shorts" && segments[1]) {
        return `https://www.youtube.com/shorts/${encodeURIComponent(segments[1])}`;
      }
      const videoID = segments[0];
      if (videoID) {
        return `https://www.youtube.com/watch?v=${encodeURIComponent(videoID)}`;
      }
      return rawURL;
    }

    const shortsMatch = url.pathname.match(/^\/shorts\/([^/?#]+)/);
    if (shortsMatch?.[1]) {
      return `https://www.youtube.com/shorts/${encodeURIComponent(shortsMatch[1])}`;
    }

    const watchID = url.searchParams.get("v");
    if (url.pathname === "/watch" && watchID) {
      return `https://www.youtube.com/watch?v=${encodeURIComponent(watchID)}`;
    }

    return rawURL;
  } catch {
    return rawURL;
  }
}

async function fetchMediaLinkMetadata(url: string, platform: MediaLinkPlatform): Promise<MediaLinkMetadata> {
  if (platform === "tiktok") {
    return await fetchTikTokMetadata(url);
  }
  if (platform === "youtube") {
    return await fetchYouTubeMetadata(url);
  }
  if (platform === "instagram") {
    return await fetchInstagramMetadata(url);
  }

  return {
    platform,
    videoID: extractVideoIDFromURL(url, platform)
  };
}

async function fetchTikTokOEmbed(url: string): Promise<z.infer<typeof mediaOEmbedSchema>> {
  const oembedURL = new URL("https://www.tiktok.com/oembed");
  oembedURL.searchParams.set("url", url);
  const response = await fetch(oembedURL.toString(), {
    headers: { ...makeBrowserHeaders(), Accept: "application/json" },
    timeout: 15_000
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return mediaOEmbedSchema.parse(await response.json());
}

function tikTokHandleFromURL(rawURL: string | undefined): string | undefined {
  if (!rawURL) return undefined;
  try {
    const url = new URL(rawURL);
    if (detectMediaLinkPlatform(rawURL) !== "tiktok") return undefined;
    const handle = url.pathname.match(/^\/@([^/]+)/)?.[1];
    return handle ? normalizeOptionalString(decodeURIComponent(handle)) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeTikTokTitle(value: string | null | undefined): string | undefined {
  const title = normalizeOptionalString(value);
  // yt-dlp synthesizes this title when the creator left the caption empty.
  // Leave it unset so the source card uses its existing TikTok platform label.
  return title && !/^TikTok video\s*#?\s*\d+$/i.test(title) ? title : undefined;
}

export function tikTokMetadataFromYtDlpInfo(info: YtDlpInfo): Partial<MediaLinkMetadata> {
  return {
    resolvedURL: normalizeOptionalString(info.webpage_url),
    videoID: normalizeOptionalString(info.id),
    title: normalizeOptionalString(info.description) ?? normalizeTikTokTitle(info.title),
    authorName: normalizeOptionalString(info.channel)
      ?? normalizeOptionalString(info.creator)
      ?? normalizeOptionalString(info.uploader),
    // TikTok's uploader_id/channel_id are numeric account IDs, not handles.
    authorUniqueID: tikTokHandleFromURL(info.webpage_url) ?? normalizeOptionalString(info.uploader)
  };
}

export async function fetchTikTokMetadata(
  url: string,
  dependencies = {
    fetchOEmbed: fetchTikTokOEmbed,
    fetchInfo: MEDIA_LINK_USE_YTDLP !== "false"
      ? (target: string) => dumpYtDlpInfo(target, "tiktok", Math.min(MEDIA_LINK_DOWNLOAD_TIMEOUT_MS, 20_000))
      : undefined
  }
): Promise<MediaLinkMetadata> {
  let metadata: MediaLinkMetadata = {
    platform: "tiktok",
    resolvedURL: url,
    videoID: extractVideoIDFromURL(url, "tiktok"),
    authorUniqueID: tikTokHandleFromURL(url)
  };

  try {
    const json = await dependencies.fetchOEmbed(url);
    metadata = {
      ...metadata,
      title: normalizeTikTokTitle(json.title),
      authorName: normalizeOptionalString(json.author_name),
      authorURL: normalizeOptionalString(json.author_url),
      authorUniqueID: normalizeOptionalString(json.author_unique_id)
        ?? tikTokHandleFromURL(json.author_url ?? undefined)
        ?? metadata.authorUniqueID,
      videoID: metadata.videoID
        ?? normalizeOptionalString(json.embed_product_id)
        ?? extractVideoIDFromEmbedHTML(json.html ?? undefined)
    };
  } catch {
    // Metadata failure must not prevent a usable video from being transcribed.
  }

  if (
    dependencies.fetchInfo
    && !isTikTokPhotoURL(url)
    && (!metadata.title || !metadata.authorName || !metadata.authorUniqueID)
  ) {
    try {
      const info = await dependencies.fetchInfo(url);
      const fallback = tikTokMetadataFromYtDlpInfo(info);
      metadata = {
        ...metadata,
        resolvedURL: fallback.resolvedURL ?? metadata.resolvedURL,
        videoID: metadata.videoID ?? fallback.videoID,
        title: metadata.title ?? fallback.title,
        authorName: metadata.authorName ?? fallback.authorName,
        authorUniqueID: metadata.authorUniqueID ?? fallback.authorUniqueID,
        ytDlpInfo: info
      };
    } catch (error) {
      if (error instanceof MediaLinkTranscriptError && error.reason === "live_stream_unavailable") {
        metadata.ytDlpInfoFailedReason = error.reason;
        metadata.ytDlpInfoErrorMessage = error.message;
      }
      // Keep URL/oEmbed fields and allow the existing media download to proceed.
    }
  }
  return metadata;
}

export async function fetchYouTubeMetadata(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<MediaLinkMetadata> {
  const fallback: MediaLinkMetadata = {
    platform: "youtube",
    videoID: extractVideoIDFromURL(url, "youtube")
  };
  try {
    const oembedURL = new URL("https://www.youtube.com/oembed");
    oembedURL.searchParams.set("url", url);
    oembedURL.searchParams.set("format", "json");

    const response = await fetchImpl(oembedURL.toString(), {
      headers: {
        ...makeBrowserHeaders(),
        Accept: "application/json"
      },
      timeout: 15_000
    });

    if (!response.ok) {
      // Embed-disabled videos return HTTP 401/403 from /oembed; let yt-dlp proceed.
      return fallback;
    }

    const json = mediaOEmbedSchema.parse(await response.json());
    return {
      ...fallback,
      title: normalizeOptionalString(json.title),
      authorName: normalizeOptionalString(json.author_name),
      authorURL: normalizeOptionalString(json.author_url)
    };
  } catch {
    // Metadata failure must not prevent a usable video from being transcribed.
    return fallback;
  }
}

export function shouldRetryYtDlpWithVideoFallback(reason: MediaLinkTranscriptReason): boolean {
  return reason === "media_fetch_failed";
}

export function canUseApifyInstagramFallback(
  platform: MediaLinkPlatform,
  error?: unknown,
  config = {
    token: MEDIA_LINK_APIFY_TOKEN,
    enabled: MEDIA_LINK_APIFY_INSTAGRAM_FALLBACK !== "false"
  }
): boolean {
  if (platform !== "instagram" || !config.enabled || !config.token) {
    return false;
  }
  if (!error) {
    return true;
  }
  const reason = error instanceof MediaLinkTranscriptError
    ? error.reason
    : classifyMediaFetchFailure(String(error));
  return reason !== "media_too_large" && reason !== "live_stream_unavailable";
}

function isExplicitlyPrivateOrDeletedTikTokError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("private video")
    || normalized.includes("video is private")
    || normalized.includes("private account")
    || normalized.includes("account is private")
    || normalized.includes("friends only")
    || normalized.includes("has been deleted")
    || normalized.includes("was deleted")
    || normalized.includes("video removed")
    || normalized.includes("status code 10204")
    || normalized.includes("status code 10216")
    || normalized.includes("status code 10221")
  );
}

function isTikTokLoginWallOrRegionBlockError(message: string): boolean {
  const normalized = message.toLowerCase();
  if (isExplicitlyPrivateOrDeletedTikTokError(normalized)) {
    return false;
  }
  return (
    normalized.includes("use --cookies")
    || normalized.includes("login required")
    || normalized.includes("log in for access")
    || normalized.includes("log in to tiktok")
    || normalized.includes("not available in your country")
    || normalized.includes("not available in your region")
    || normalized.includes("not available in this region")
    || normalized.includes("status code 10222")
    || normalized.includes("status code 10231")
    || normalized.includes("confirm your age")
    || normalized.includes("captcha")
  );
}

export function canUseApifyTikTokFallback(
  platform: MediaLinkPlatform,
  error?: unknown,
  config = {
    token: MEDIA_LINK_APIFY_TOKEN,
    enabled: MEDIA_LINK_APIFY_TIKTOK_FALLBACK !== "false"
  }
): boolean {
  if (platform !== "tiktok" || !config.enabled || !config.token) {
    return false;
  }
  if (!error) {
    return true;
  }
  const errorMessage = error instanceof Error ? error.message : String(error);
  const reason = error instanceof MediaLinkTranscriptError
    ? error.reason
    : classifyMediaFetchFailure(errorMessage);
  if (
    reason === "media_fetch_forbidden"
    || reason === "media_fetch_rate_limited"
    || reason === "media_fetch_failed"
  ) {
    return true;
  }
  if (reason === "media_fetch_login_required") {
    return isTikTokLoginWallOrRegionBlockError(errorMessage);
  }
  return false;
}

export async function fetchPreferredCaption(
  url: string,
  metadata: MediaLinkMetadata,
  allowApify: boolean,
  deps = {
    token: MEDIA_LINK_APIFY_TOKEN,
    // Keep honoring the existing deployment switch, including explicit opt-outs.
    enabled: MEDIA_LINK_APIFY_YOUTUBE_FALLBACK !== "false",
    apify: fetchYouTubeSubtitlesWithApify,
    ytDlp: fetchMediaCaptionTranscript
  }
) {
  if (metadata.platform === "youtube" && allowApify && deps.enabled && deps.token) {
    try {
      const caption = await deps.apify(url, {
        token: deps.token,
        actorID: MEDIA_LINK_APIFY_YOUTUBE_ACTOR_ID,
        timeoutMs: MEDIA_LINK_APIFY_TIMEOUT_MS,
        maxTotalChargeUSD: MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD,
        preferredLanguages: preferredCaptionLanguages({}, metadata)
      });
      const source = caption.metadata;
      return {
        transport: "apify" as const,
        text: caption.text,
        mimeType: caption.mimeType,
        metadata: {
          resolvedURL: metadata.resolvedURL ?? source.resolvedURL ?? url,
          videoID: metadata.videoID ?? source.videoID,
          title: metadata.title ?? source.title,
          authorName: metadata.authorName ?? source.authorName,
          authorHandle: metadata.authorUniqueID ?? source.authorUniqueID,
          durationSec: source.durationSec
        }
      };
    } catch {
      console.warn("YouTube Apify subtitles unavailable, trying yt-dlp");
    }
  }

  const caption = await deps.ytDlp(url, metadata);
  return caption ? { ...caption, transport: "yt_dlp" as const, metadata: {} } : null;
}

function isInstagramNoVideoError(message?: string): boolean {
  return Boolean(message && message.toLowerCase().includes("there is no video in this post"));
}

async function prepareMediaLinkMedia(
  url: string,
  metadata: MediaLinkMetadata,
  allowApify = true
): Promise<PreparedMedia> {
  if (MEDIA_LINK_RESOLVER_URL) {
    const resolved = await prepareMediaWithResolver(url, metadata.videoID, metadata.platform);
    return { ...resolved, transport: "resolver" };
  }

  if (metadata.platform === "tiktok" && isTikTokPhotoURL(url)) {
    if (!allowApify || !canUseApifyTikTokFallback("tiktok")) {
      throw new MediaLinkTranscriptError(
        "media_fetch_failed",
        "TikTok photo slideshow extraction requires Apify fallback configuration"
      );
    }
    return await prepareMediaWithApifyTikTok(url, "slideshow");
  }

  if (MEDIA_LINK_USE_YTDLP !== "false") {
    try {
      if (
        metadata.platform === "instagram"
        && (
          metadata.ytDlpInfoFailedReason === "media_fetch_rate_limited"
          || isInstagramNoVideoError(metadata.ytDlpInfoErrorMessage)
        )
      ) {
        throw new MediaLinkTranscriptError(
          metadata.ytDlpInfoFailedReason ?? "media_fetch_failed",
          metadata.ytDlpInfoErrorMessage ?? "Instagram yt-dlp metadata fetch skipped"
        );
      }

      if (metadata.ytDlpInfoFailedReason === "live_stream_unavailable") {
        throw new MediaLinkTranscriptError(
          "live_stream_unavailable",
          metadata.ytDlpInfoErrorMessage ?? "Live streams cannot be transcribed while live"
        );
      }

      if (
        metadata.platform === "youtube"
        && (
          metadata.ytDlpInfoFailedReason === "media_fetch_login_required"
          || metadata.ytDlpInfoFailedReason === "media_fetch_rate_limited"
        )
      ) {
        throw new MediaLinkTranscriptError(
          metadata.ytDlpInfoFailedReason,
          metadata.ytDlpInfoErrorMessage ?? "YouTube yt-dlp info fetch blocked"
        );
      }

      const downloaded = await prepareMediaWithYtDlp(url, metadata.platform);
      return { ...downloaded, transport: "yt_dlp" };
    } catch (error) {
      if (allowApify && canUseApifyInstagramFallback(metadata.platform, error)) {
        const ytDlpReason = error instanceof MediaLinkTranscriptError
          ? error.reason
          : classifyMediaFetchFailure(String(error));
        console.warn(
          `⚠️ Instagram yt-dlp failed (reason=${ytDlpReason}), falling back to Apify`
        );
        try {
          return await prepareMediaWithApifyInstagram(url);
        } catch (apifyError) {
          const apifyMessage = String(apifyError);
          console.warn(`⚠️ Instagram Apify fallback failed: ${apifyMessage}`);
          if (error instanceof MediaLinkTranscriptError && error.reason === "media_fetch_rate_limited") {
            throw new MediaLinkTranscriptError(
              "media_fetch_rate_limited",
              `${error.message} | Apify fallback failed: ${apifyMessage}`
            );
          }
          throw new MediaLinkTranscriptError(
            classifyMediaFetchFailure(apifyMessage),
            `${String(error)} | Apify fallback failed: ${apifyMessage}`
          );
        }
      }

      if (allowApify && canUseApifyTikTokFallback(metadata.platform, error)) {
        const ytDlpReason = error instanceof MediaLinkTranscriptError
          ? error.reason
          : classifyMediaFetchFailure(String(error));
        console.warn(
          `⚠️ TikTok yt-dlp failed (reason=${ytDlpReason}), falling back to Apify`
        );
        try {
          return await prepareMediaWithApifyTikTok(url, "video");
        } catch (apifyError) {
          const apifyMessage = String(apifyError);
          console.warn(`⚠️ TikTok Apify fallback failed: ${apifyMessage}`);
          if (error instanceof MediaLinkTranscriptError) {
            throw new MediaLinkTranscriptError(
              error.reason,
              `${error.message} | Apify fallback failed: ${apifyMessage}`
            );
          }
          throw new MediaLinkTranscriptError(
            classifyMediaFetchFailure(apifyMessage),
            `${String(error)} | Apify fallback failed: ${apifyMessage}`
          );
        }
      }

      throw error;
    }
  }

  if (allowApify && canUseApifyInstagramFallback(metadata.platform)) {
    return await prepareMediaWithApifyInstagram(url);
  }

  if (allowApify && canUseApifyTikTokFallback(metadata.platform)) {
    return await prepareMediaWithApifyTikTok(url, "video");
  }

  throw new MediaLinkTranscriptError("resolver_not_configured");
}

async function prepareMediaWithApifyInstagram(url: string): Promise<PreparedMedia> {
  const maxBytes = Math.max(1, MEDIA_LINK_MAX_MEDIA_MB) * 1024 * 1024;
  const media = await fetchInstagramMediaWithApify(url, {
    token: MEDIA_LINK_APIFY_TOKEN,
    actorID: MEDIA_LINK_APIFY_INSTAGRAM_ACTOR_ID,
    timeoutMs: MEDIA_LINK_APIFY_TIMEOUT_MS,
    maxBytes,
    maxTotalChargeUSD: MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD
  });

  if (media.kind === "images") {
    return {
      kind: "images",
      bytes: Buffer.alloc(0),
      mimeType: media.images[0]?.mimeType || "image/jpeg",
      images: media.images,
      transport: "apify",
      metadataPatch: media.metadata
    };
  }

  assertMediaSize(media.bytes.byteLength);

  const prepared: PreparedMedia = {
    kind: "media",
    bytes: media.bytes,
    mimeType: media.mimeType || "video/mp4",
    fileName: media.fileName,
    durationSec: media.durationSec,
    transport: "apify",
    metadataPatch: media.metadata
  };

  if (MEDIA_LINK_EXTRACT_AUDIO !== "false" && prepared.mimeType.startsWith("video/")) {
    const extracted = await maybeExtractAudio(prepared, undefined, "instagram");
    return {
      ...extracted,
      durationSec: media.durationSec,
      transport: "apify",
      metadataPatch: media.metadata
    };
  }

  return prepared;
}

async function prepareMediaWithApifyTikTok(
  url: string,
  mode: "slideshow" | "video"
): Promise<PreparedMedia> {
  const maxBytes = Math.max(1, MEDIA_LINK_MAX_MEDIA_MB) * 1024 * 1024;
  const media = await fetchTikTokMediaWithApify(
    url,
    {
      token: MEDIA_LINK_APIFY_TOKEN,
      actorID: MEDIA_LINK_APIFY_TIKTOK_ACTOR_ID,
      timeoutMs: MEDIA_LINK_APIFY_TIMEOUT_MS,
      maxBytes,
      maxTotalChargeUSD: MEDIA_LINK_APIFY_MAX_TOTAL_CHARGE_USD
    },
    mode
  );

  if (media.kind === "images") {
    return {
      kind: "images",
      bytes: Buffer.alloc(0),
      mimeType: media.images[0]?.mimeType || "image/jpeg",
      images: media.images,
      transport: "apify",
      metadataPatch: media.metadata
    };
  }

  assertMediaSize(media.bytes.byteLength);

  const prepared: PreparedMedia = {
    kind: "media",
    bytes: media.bytes,
    mimeType: media.mimeType || "video/mp4",
    fileName: media.fileName,
    durationSec: media.durationSec,
    transport: "apify",
    metadataPatch: media.metadata
  };

  if (MEDIA_LINK_EXTRACT_AUDIO !== "false" && prepared.mimeType.startsWith("video/")) {
    const extracted = await maybeExtractAudio(prepared, undefined, "tiktok");
    return {
      ...extracted,
      durationSec: media.durationSec,
      transport: "apify",
      metadataPatch: media.metadata
    };
  }

  return prepared;
}

async function prepareMediaWithResolver(
  url: string,
  videoID: string | undefined,
  platform: MediaLinkPlatform
): Promise<PreparedMedia> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    };
    if (MEDIA_LINK_RESOLVER_TOKEN) {
      headers.Authorization = `Bearer ${MEDIA_LINK_RESOLVER_TOKEN}`;
    }

    const response = await fetch(MEDIA_LINK_RESOLVER_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ url, videoID, platform }),
      timeout: MEDIA_LINK_RESOLVER_TIMEOUT_MS
    });

    if (!response.ok) {
      throw new Error(`Resolver HTTP ${response.status}`);
    }

    const payload = resolverResponseSchema.parse(await response.json());
    if (payload.mediaBase64) {
      const bytes = Buffer.from(payload.mediaBase64, "base64");
      assertMediaSize(bytes.byteLength);
      const prepared: PreparedMedia = {
        bytes,
        mimeType: payload.mimeType || "video/mp4",
        fileName: payload.fileName,
        durationSec: payload.durationSec
      };
      if (MEDIA_LINK_EXTRACT_AUDIO !== "false" && prepared.mimeType.startsWith("video/")) {
        const extracted = await maybeExtractAudio(prepared, undefined, platform);
        extracted.durationSec = payload.durationSec;
        return extracted;
      }
      return prepared;
    }

    if (payload.mediaURL) {
      const download = await downloadMediaFromURL(payload.mediaURL, payload.mimeType, payload.fileName);
      download.durationSec = payload.durationSec;
      if (MEDIA_LINK_EXTRACT_AUDIO !== "false" && download.mimeType.startsWith("video/")) {
        return await maybeExtractAudio(download, undefined, platform);
      }
      return download;
    }

    throw new Error("Resolver response did not include media");
  } catch (error) {
    const message = String(error);
    throw new MediaLinkTranscriptError(classifyMediaFetchFailure(message), message);
  }
}

async function prepareMediaWithYtDlp(url: string, platform: MediaLinkPlatform): Promise<PreparedMedia> {
  const tempBase = join(tmpdir(), `chillnote-${platform}-${randomUUID()}`);
  const audioTemplate = `${tempBase}.%(ext)s`;
  const maxFilesizeArgs = Number.isFinite(MEDIA_LINK_MAX_MEDIA_MB) && MEDIA_LINK_MAX_MEDIA_MB > 0
    ? ["--max-filesize", `${MEDIA_LINK_MAX_MEDIA_MB}M`]
    : [];
  let downloadedAudioPath: string | undefined;
  try {
    const downloadedAudio = await downloadWithYtDlp([
      "--no-playlist",
      "--no-warnings",
      "--restrict-filenames",
      ...maxFilesizeArgs,
      "-f",
      "ba[ext=m4a]/ba/bestaudio/best",
      "-o",
      audioTemplate,
      "--print",
      "after_move:filepath",
      url
    ]);
    downloadedAudioPath = downloadedAudio.filePath;

    const audioBuffer = await readFileWithLimit(downloadedAudio.filePath);
    const detectedMimeType = mimeTypeForFile(downloadedAudio.filePath);
    return {
      bytes: audioBuffer,
      mimeType: detectedMimeType,
      fileName: downloadedAudio.fileName,
      videoFilePath: detectedMimeType.startsWith("video/") ? downloadedAudio.filePath : undefined,
      cleanupPaths: [downloadedAudio.filePath]
    };
  } catch (audioError) {
    if (downloadedAudioPath) {
      await cleanupTemporaryFiles([downloadedAudioPath]);
    }
    const audioMessage = String(audioError);
    const audioReason = audioError instanceof MediaLinkTranscriptError
      ? audioError.reason
      : classifyMediaFetchFailure(audioMessage);
    if (!shouldRetryYtDlpWithVideoFallback(audioReason) || isInstagramNoVideoError(audioMessage)) {
      throw audioError instanceof MediaLinkTranscriptError
        ? audioError
        : new MediaLinkTranscriptError(audioReason, audioMessage);
    }

    let downloadedVideoPath: string | undefined;
    try {
      const videoTemplate = `${tempBase}-video.%(ext)s`;
      const downloadedVideo = await downloadWithYtDlp([
        "--no-playlist",
        "--no-warnings",
        "--restrict-filenames",
        ...maxFilesizeArgs,
        "-f",
        "mp4/best",
        "-o",
        videoTemplate,
        "--print",
        "after_move:filepath",
        url
      ]);
      downloadedVideoPath = downloadedVideo.filePath;

      const videoPrepared: PreparedMedia = {
        bytes: await readFileWithLimit(downloadedVideo.filePath),
        mimeType: mimeTypeForFile(downloadedVideo.filePath),
        fileName: downloadedVideo.fileName,
        videoFilePath: downloadedVideo.filePath,
        cleanupPaths: [downloadedVideo.filePath]
      };

      if (MEDIA_LINK_EXTRACT_AUDIO === "false" || !videoPrepared.mimeType.startsWith("video/")) {
        return videoPrepared;
      }

      return await maybeExtractAudio(videoPrepared, downloadedVideo.filePath, platform);
    } catch (videoError) {
      if (downloadedVideoPath) {
        await cleanupTemporaryFiles([downloadedVideoPath]);
      }
      const message = [String(audioError), String(videoError)].join(" | ");
      throw new MediaLinkTranscriptError(classifyMediaFetchFailure(message), message);
    }
  }
}

export function shouldProbeYtDlpCaptions(
  metadata: Pick<MediaLinkMetadata, "platform" | "ytDlpInfo" | "ytDlpInfoFailedReason">
): boolean {
  if (metadata.ytDlpInfoFailedReason) {
    return false;
  }
  if (metadata.ytDlpInfo) {
    return true;
  }
  return metadata.platform === "youtube";
}

async function fetchMediaCaptionTranscript(
  url: string,
  metadata: MediaLinkMetadata
): Promise<{ text: string; mimeType: string } | null> {
  if (
    MEDIA_LINK_USE_YTDLP === "false"
    || !shouldProbeYtDlpCaptions(metadata)
    || (metadata.platform === "tiktok" && isTikTokPhotoURL(url))
  ) {
    return null;
  }

  try {
    const info = metadata.ytDlpInfo ?? await dumpYtDlpInfo(url, metadata.platform);
    const caption = selectBestCaption(info, metadata);
    if (!caption?.url) {
      return null;
    }

    const rawCaption = await downloadCaptionText(caption.url);
    const ext = caption.ext?.toLowerCase();
    const transcript = parseCaptionText(rawCaption, ext);
    const normalized = normalizeCaptionTranscript(transcript);

    return normalized
      ? { text: normalized, mimeType: mimeTypeForCaptionExtension(ext) }
      : null;
  } catch (error) {
    if (!metadata.ytDlpInfo) {
      const errorMessage = String(error);
      const reason = classifyMediaFetchFailure(errorMessage);
      if (
        reason === "media_fetch_login_required"
        || reason === "media_fetch_rate_limited"
        || reason === "live_stream_unavailable"
      ) {
        metadata.ytDlpInfoFailedReason = reason;
        metadata.ytDlpInfoErrorMessage = errorMessage;
      }
    }
    return null;
  }
}

export function assertNotLiveYtDlpInfo(info: Pick<YtDlpInfo, "is_live" | "live_status">): void {
  if (info.is_live === true || info.live_status === "is_live") {
    throw new MediaLinkTranscriptError(
      "live_stream_unavailable",
      "Live streams cannot be transcribed while live"
    );
  }
}

async function dumpYtDlpInfo(
  url: string,
  platform: MediaLinkPlatform,
  timeout = MEDIA_LINK_DOWNLOAD_TIMEOUT_MS
): Promise<YtDlpInfo> {
  const { stdout } = await execFileAsync(
    MEDIA_LINK_YTDLP_BIN,
    buildYtDlpInfoArgs(platform, url),
    {
      timeout,
      maxBuffer: 16 * 1024 * 1024
    }
  );

  const info = JSON.parse(stdout) as YtDlpInfo;
  assertNotLiveYtDlpInfo(info);
  return info;
}

export function buildYtDlpInfoArgs(platform: MediaLinkPlatform, url: string): string[] {
  const args = [
    "--dump-json",
    "--skip-download",
    "--no-playlist",
    "--no-warnings"
  ];

  // YouTube otherwise exposes auto-translated captions beside the original
  // track. Removing translated tracks prevents an English translation from
  // winning over the video's spoken language.
  if (platform === "youtube") {
    args.push("--extractor-args", "youtube:skip=translated_subs");
  }

  args.push(url);
  return args;
}

export function selectBestCaption(
  info: YtDlpInfo,
  metadata: MediaLinkMetadata
): YtDlpCaptionFormat | null {
  const captionGroups = [
    info.subtitles ?? {},
    info.automatic_captions ?? {}
  ];
  const preferredLanguages = preferredCaptionLanguages(info, metadata);

  // Search the preferred language across both manual and automatic captions
  // before accepting a different language. This lets an original-language
  // automatic caption beat a manually uploaded English translation.
  for (const captions of captionGroups) {
    const selectedFormats = captionFormatsForLanguages(captions, preferredLanguages);
    const selected = selectBestCaptionFormat(selectedFormats);
    if (selected) {
      return selected;
    }
  }

  // If the source language cannot be inferred, preserve the extractor's order
  // instead of imposing an English-first fallback.
  for (const captions of captionGroups) {
    const anyLanguage = Object.values(captions).find((formats) => formats?.length);
    const selected = selectBestCaptionFormat(anyLanguage ?? []);
    if (selected) {
      return selected;
    }
  }

  return null;
}

function captionFormatsForLanguages(
  captions: Record<string, YtDlpCaptionFormat[]>,
  preferredLanguages: string[]
): YtDlpCaptionFormat[] {
  if (!preferredLanguages.length) return [];

  const entries = Object.entries(captions)
    .filter(([, formats]) => formats?.length)
    .map(([language, formats]) => ({
      language: normalizeLanguageTag(language),
      formats
    }));

  for (const preferred of preferredLanguages) {
    const exact = entries.find((entry) => entry.language === preferred);
    if (exact) return exact.formats;
  }

  for (const preferred of preferredLanguages) {
    const preferredBase = baseLanguage(preferred);
    const related = entries.find((entry) => baseLanguage(entry.language) === preferredBase);
    if (related) return related.formats;
  }

  return [];
}

function preferredCaptionLanguages(info: YtDlpInfo, metadata: MediaLinkMetadata): string[] {
  const explicitLanguage = normalizeLanguageTag(info.language);
  if (explicitLanguage) {
    return languageTagPreferences(explicitLanguage);
  }

  const automaticCaptionLanguage = originalAutomaticCaptionLanguage(info, metadata.platform);
  if (automaticCaptionLanguage) {
    return languageTagPreferences(automaticCaptionLanguage);
  }

  const titleText = [
    info.title,
    metadata.title
  ].filter(Boolean).join(" ");
  const contextText = [
    titleText,
    info.description,
    info.uploader,
    info.channel,
    metadata.authorName,
    metadata.authorUniqueID
  ].filter(Boolean).join(" ");

  if (/[\u3040-\u30FF]/u.test(contextText)) {
    return ["ja"];
  }
  if (/[\uAC00-\uD7AF]/u.test(contextText)) {
    return ["ko"];
  }
  if (/[\u4E00-\u9FFF]/u.test(contextText)) {
    return ["zh", "zh-hans", "zh-hant", "zh-cn", "zh-tw", "zh-hk"];
  }

  // Titles are normally kept in the video's source language, while
  // descriptions often contain translated marketing copy. Prefer the title's
  // signal before consulting the wider metadata context.
  const inferredLanguage = inferLatinTextLanguage(titleText)
    ?? inferLatinTextLanguage(contextText);
  return inferredLanguage ? [inferredLanguage] : [];
}

function originalAutomaticCaptionLanguage(
  info: YtDlpInfo,
  platform: MediaLinkPlatform
): string | null {
  if (platform !== "youtube") return null;

  const languages = Object.keys(info.automatic_captions ?? {})
    .map(normalizeLanguageTag)
    .filter((language) => /^[a-z]{2,3}(?:-|$)/u.test(language));
  const languageFamilies = [...new Set(languages.map(baseLanguage))];

  // With translated_subs disabled, one remaining language family identifies
  // YouTube's original automatic-caption track, including tags such as es-orig.
  return languageFamilies.length === 1 ? languageFamilies[0] : null;
}

function languageTagPreferences(language: string): string[] {
  const base = baseLanguage(language);
  return language === base ? [base] : [language, base];
}

function normalizeLanguageTag(language?: string): string {
  return language?.trim().replace(/_/g, "-").toLowerCase().replace(/-orig$/u, "") ?? "";
}

function baseLanguage(language: string): string {
  return language.split("-")[0] ?? language;
}

function inferLatinTextLanguage(text: string): string | null {
  const normalized = text.toLocaleLowerCase();
  const tokens = normalized.match(/\p{L}+(?:['’]\p{L}+)?/gu) ?? [];
  const tokenCounts = new Map<string, number>();
  for (const token of tokens) {
    tokenCounts.set(token, (tokenCounts.get(token) ?? 0) + 1);
  }

  const score = (
    words: string[],
    characterHints?: RegExp,
    characterWeight = 0
  ): number => {
    const wordScore = words.reduce((total, word) => total + (tokenCounts.get(word) ?? 0), 0);
    return wordScore + (characterHints?.test(normalized) ? characterWeight : 0);
  };

  const scores = [
    {
      language: "es",
      score: score(
        ["el", "los", "las", "una", "para", "por", "con", "como", "cómo", "que", "qué", "del", "este", "esta", "muy", "pero", "porque", "cuando", "más", "sin", "trucos", "crear", "aprende"],
        /[¿¡ñáíóú]/u,
        3
      )
    },
    {
      language: "fr",
      score: score(
        ["le", "les", "des", "une", "pour", "avec", "dans", "est", "sont", "sur", "pas", "vous", "nous", "comment", "cette", "ces", "aux", "au", "du", "sans", "plus", "astuces", "créer"],
        /[àâçèêëîïôùûÿœæ]/u,
        3
      )
    },
    {
      language: "de",
      score: score(
        ["der", "die", "das", "den", "dem", "ein", "eine", "einen", "einer", "und", "ist", "sind", "nicht", "mit", "für", "auf", "zu", "von", "im", "wie", "du", "dein", "deine", "ohne", "mehr", "heute", "tipps", "erstellen"],
        /[ßäö]/u,
        3
      )
    },
    {
      language: "en",
      score: score(
        ["the", "and", "how", "to", "with", "for", "you", "your", "this", "is", "are", "of", "in", "on", "without", "more", "today"]
      )
    }
  ].sort((left, right) => right.score - left.score);

  const [best, second] = scores;
  if (!best || best.score < 2 || best.score === second?.score) {
    return null;
  }
  return best.language;
}

function selectBestCaptionFormat(formats: YtDlpCaptionFormat[]): YtDlpCaptionFormat | null {
  const preferredFormats = ["json3", "vtt", "ttml", "srv3", "srv2", "srv1"];
  for (const ext of preferredFormats) {
    const match = formats.find((format) => format.ext?.toLowerCase() === ext && format.url);
    if (match) return match;
  }
  return formats.find((format) => format.url) ?? null;
}

function parseCaptionText(raw: string, ext?: string): string {
  switch (ext) {
    case "json3":
      return parseYouTubeJSON3Caption(raw);
    case "ttml":
    case "srv3":
    case "srv2":
    case "srv1":
      return parseXMLCaption(raw);
    case "vtt":
    default:
      return parseWebVTTCaption(raw);
  }
}

function mimeTypeForCaptionExtension(ext?: string): string {
  switch (ext) {
    case "json3":
      return "application/json";
    case "ttml":
    case "srv3":
    case "srv2":
    case "srv1":
      return "application/xml";
    case "vtt":
    default:
      return "text/vtt";
  }
}

const MAX_CAPTION_DOWNLOAD_BYTES = 5 * 1024 * 1024;

async function downloadCaptionText(captionURL: string): Promise<string> {
  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), MEDIA_LINK_DOWNLOAD_TIMEOUT_MS);

  try {
    const { response } = await fetchSafePublicResponse(captionURL, {
      headers: makeBrowserHeaders(),
      signal: abortController.signal
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Caption HTTP ${response.status}`);
    }
    return await readResponseTextWithLimit(response, MAX_CAPTION_DOWNLOAD_BYTES);
  } finally {
    clearTimeout(timeoutId);
  }
}

function parseYouTubeJSON3Caption(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    const events = Array.isArray(parsed?.events) ? parsed.events : [];
    const cueTexts = events
      .map((event: any) => {
        const segments = Array.isArray(event?.segs) ? event.segs : [];
        return segments
          .map((segment: any) => typeof segment?.utf8 === "string" ? segment.utf8 : "")
          .join("");
      });

    return dedupeAdjacentCaptionCues(cueTexts).join(" ");
  } catch {
    return "";
  }
}

function parseWebVTTCaption(raw: string): string {
  const cueTexts = raw
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const lines = block
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (!lines.some((line) => line.includes("-->"))) {
        return "";
      }

      return lines
        .filter((line) => !line.includes("-->"))
        .filter((line) => !/^\d+$/.test(line))
        .join(" ");
    });

  return dedupeAdjacentCaptionCues(cueTexts).join(" ");
}

function parseXMLCaption(raw: string): string {
  const cueTexts = Array.from(raw.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi))
    .map((match) => decodeCaptionEntities(match[1] ?? "").replace(/<[^>]+>/g, " "));

  if (cueTexts.length) {
    return dedupeAdjacentCaptionCues(cueTexts).join(" ");
  }

  return decodeCaptionEntities(raw.replace(/<[^>]+>/g, " "));
}

function decodeCaptionEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(parseInt(decimal, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, "\"");
}

function dedupeAdjacentCaptionCues(cueTexts: string[]): string[] {
  const result: string[] = [];
  let previousKey = "";

  for (const cueText of cueTexts) {
    const cleaned = cleanCaptionCueText(cueText);
    const key = normalizeCaptionCueKey(cleaned);
    if (!key || key === previousKey) {
      continue;
    }

    result.push(cleaned);
    previousKey = key;
  }

  return result;
}

function cleanCaptionCueText(text: string): string {
  return text
    .replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[Music\]/gi, "[music]")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCaptionCueKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCaptionTranscript(text: string): string | null {
  const normalized = text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, "\"")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.length >= 2 ? normalized : null;
}

async function downloadWithYtDlp(args: string[]): Promise<{ filePath: string; fileName: string }> {
  try {
    const { stdout } = await execFileAsync(MEDIA_LINK_YTDLP_BIN, args, {
      timeout: MEDIA_LINK_DOWNLOAD_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024
    });
    const lines = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const filePath = lines[lines.length - 1];
    if (!filePath) {
      throw new Error("yt-dlp did not return a file path");
    }
    return {
      filePath,
      fileName: filePath.split("/").pop() || "media-link"
    };
  } catch (error) {
    const message = String(error);
    throw new MediaLinkTranscriptError(classifyMediaFetchFailure(message), message);
  }
}

export function classifyMediaFetchFailure(message: string): MediaLinkTranscriptReason {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("media exceeded")
    || normalized.includes("media_too_large")
  ) {
    return "media_too_large";
  }
  if (
    normalized.includes("this live event will begin")
    || normalized.includes("live stream is currently")
    || normalized.includes("premieres in")
    || (normalized.includes("live") && normalized.includes("is not yet available"))
  ) {
    return "live_stream_unavailable";
  }
  if (
    normalized.includes("rate-limit")
    || normalized.includes("rate limit")
    || normalized.includes("too many requests")
    || normalized.includes("http error 429")
    || normalized.includes("http 429")
    || normalized.includes("please wait a few minutes")
  ) {
    return "media_fetch_rate_limited";
  }
  if (
    normalized.includes("http error 403")
    || normalized.includes("403: forbidden")
    || normalized.includes("http 403")
    || normalized.includes("forbidden")
    || normalized.includes("your ip address is blocked")
  ) {
    return "media_fetch_forbidden";
  }
  if (
    normalized.includes("login required")
    || normalized.includes("use --cookies")
    || normalized.includes("not available")
    || normalized.includes("private video")
  ) {
    return "media_fetch_login_required";
  }
  return "media_fetch_failed";
}

async function downloadMediaFromURL(mediaURL: string, mimeType?: string, fileName?: string): Promise<PreparedMedia> {
  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), MEDIA_LINK_DOWNLOAD_TIMEOUT_MS);
  const maxBytes = Number.isFinite(MEDIA_LINK_MAX_MEDIA_MB) && MEDIA_LINK_MAX_MEDIA_MB > 0
    ? Math.floor(MEDIA_LINK_MAX_MEDIA_MB * 1024 * 1024)
    : 100 * 1024 * 1024;

  try {
    const { response } = await fetchSafePublicResponse(mediaURL, {
      headers: makeBrowserHeaders(),
      signal: abortController.signal
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${response.status}`);
    }

    const headerLength = Number(response.headers.get("content-length") ?? "0");
    if (headerLength > 0) {
      assertMediaSize(headerLength);
    }

    let bytes: Buffer;
    try {
      bytes = await readResponseBufferWithLimit(response, maxBytes);
    } catch (error) {
      if (error instanceof ResponseTooLargeError) {
        assertMediaSize(maxBytes + 1);
      }
      throw error;
    }
    assertMediaSize(bytes.byteLength);

    return {
      bytes,
      mimeType: normalizeOptionalString(mimeType)
        || normalizeOptionalString(response.headers.get("content-type"))
        || "video/mp4",
      fileName
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function maybeExtractAudio(
  media: PreparedMedia,
  existingVideoPath?: string,
  platform: MediaLinkPlatform = "tiktok"
): Promise<PreparedMedia> {
  const cleanupPaths = [...(media.cleanupPaths ?? [])];
  let tempVideoPath = existingVideoPath;

  if (!tempVideoPath) {
    tempVideoPath = join(tmpdir(), `chillnote-${platform}-video-${randomUUID()}.mp4`);
    await fs.writeFile(tempVideoPath, media.bytes);
    cleanupPaths.push(tempVideoPath);
  }

  const audioPath = join(tmpdir(), `chillnote-${platform}-audio-${randomUUID()}.m4a`);
  cleanupPaths.push(audioPath);

  try {
    await execFileAsync(MEDIA_LINK_FFMPEG_BIN, [
      "-y",
      "-protocol_whitelist",
      "file",
      "-i",
      tempVideoPath,
      "-vn",
      "-acodec",
      "aac",
      "-b:a",
      "96k",
      audioPath
    ], {
      timeout: MEDIA_LINK_DOWNLOAD_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024
    });

    const audioBuffer = await readFileWithLimit(audioPath);
    return {
      bytes: audioBuffer,
      mimeType: "audio/mp4",
      audioExtracted: true,
      fileName: media.fileName?.replace(/\.[^.]+$/, ".m4a") || `${platform}-audio.m4a`,
      videoFilePath: tempVideoPath,
      cleanupPaths
    };
  } catch {
    return {
      ...media,
      videoFilePath: tempVideoPath,
      cleanupPaths
    };
  }
}

async function readFileWithLimit(filePath: string): Promise<Buffer> {
  const stats = await fs.stat(filePath);
  assertMediaSize(stats.size);
  return await fs.readFile(filePath);
}

function assertMediaSize(byteLength: number): void {
  const limitBytes = Math.max(1, MEDIA_LINK_MAX_MEDIA_MB) * 1024 * 1024;
  if (byteLength > limitBytes) {
    throw new MediaLinkTranscriptError(
      "media_too_large",
      `Media exceeded ${MEDIA_LINK_MAX_MEDIA_MB}MB`
    );
  }
}

export function computeTranscribeMaxOutputTokens(params: {
  platform: MediaLinkPlatform;
  durationSec?: number;
  byteLength?: number;
  mimeType?: string;
}): number {
  const MIN_TOKENS = 4_096;
  const HARD_MAX_TOKENS = 16_384;
  const TOKENS_PER_MINUTE = 800;

  if (params.durationSec && Number.isFinite(params.durationSec) && params.durationSec > 0) {
    const estimated = Math.ceil((params.durationSec / 60) * TOKENS_PER_MINUTE) + 512;
    return Math.min(HARD_MAX_TOKENS, Math.max(MIN_TOKENS, estimated));
  }

  const isShortForm = params.platform === "tiktok" || params.platform === "instagram";
  const defaultCap = isShortForm ? 8_192 : HARD_MAX_TOKENS;
  if (params.byteLength && params.byteLength > 0 && params.mimeType?.startsWith("audio/")) {
    // Conservative 48 kbps (~360 KB/min) audio estimate so real speech is never truncated.
    const estimatedMinutes = params.byteLength / (360 * 1024);
    const estimated = Math.ceil(estimatedMinutes * TOKENS_PER_MINUTE) + 512;
    return Math.min(defaultCap, Math.max(MIN_TOKENS, estimated));
  }
  return isShortForm ? 8_192 : 12_288;
}

export async function transcribeMedia(
  bytes: Buffer,
  mimeType: string,
  metadata: MediaLinkMetadata,
  durationSec?: number,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const url = buildGeminiGenerateContentURL(GEMINI_MODEL);
  const maxOutputTokens = computeTranscribeMaxOutputTokens({
    platform: metadata.platform,
    durationSec,
    byteLength: bytes.byteLength,
    mimeType
  });
  const base64Data = bytes.toString("base64");

  const makeBody = (temperature: number, antiLoopRetry: boolean) => ({
    systemInstruction: {
      parts: [{
        text: [
          "You are a professional transcription assistant.",
          "Your only job is to transcribe spoken content from imported web media faithfully.",
          "Focus on spoken narration, voiceover, or dialogue. Ignore purely instrumental background music or background song lyrics that are unrelated to speech.",
          "Never repeat the same word, phrase, or sound effect in a loop during music, silence, or noise.",
          antiLoopRetry
            ? "A previous attempt entered a repetition loop. Transcribe each spoken sentence only once and stop cleanly as soon as speech ends."
            : undefined,
          "Return STRICT JSON only using schema {\"text\": string}.",
          "Do not summarize, translate, add timestamps, speaker labels, or commentary.",
          metadata.platform === "podcast"
            ? "Add natural punctuation and separate paragraphs with single line breaks so the transcript is ready to read without extra editing."
            : undefined,
          "Keep the original spoken language exactly as heard.",
          "If there is no meaningful speech, return an empty string."
        ].filter(Boolean).join("\n")
      }]
    },
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data
            }
          },
          {
            text: [
              "Transcribe the spoken audio exactly as heard.",
              metadata.title ? `Video title context: ${metadata.title}` : undefined,
              metadata.authorName ? `Creator context: ${metadata.authorName}` : undefined
            ].filter(Boolean).join("\n")
          }
        ]
      }
    ],
    generationConfig: {
      temperature,
      maxOutputTokens,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        required: ["text"],
        properties: {
          text: { type: "STRING" }
        }
      }
    }
  });

  const attempts: Array<{ temperature: number; antiLoopRetry: boolean }> = [
    { temperature: 0, antiLoopRetry: false },
    { temperature: 0.2, antiLoopRetry: true }
  ];

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), MEDIA_LINK_TRANSCRIBE_TIMEOUT_MS);

    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify(makeBody(attempt.temperature, attempt.antiLoopRetry)),
        signal: abortController.signal as any
      });

      if (!response.ok) {
        throw new MediaLinkTranscriptError("transcription_failed", `Gemini HTTP ${response.status}`);
      }

      const data = await response.json() as any;
      const finishReason = geminiFinishReason(data);
      if (finishReason === "MAX_TOKENS") {
        if (i + 1 < attempts.length) {
          console.warn(JSON.stringify({
            event: "media_transcription_max_tokens_retry",
            platform: metadata.platform,
            maxOutputTokens
          }));
          continue;
        }
        throw new MediaLinkTranscriptError("transcription_failed", "Incomplete transcript (MAX_TOKENS)");
      }
      if (finishReason && finishReason !== "STOP") {
        throw new MediaLinkTranscriptError("transcription_failed", `Incomplete transcript (${finishReason})`);
      }
      const content = extractGeminiResponseText(data);
      const parsed = parseTranscriptModelOutput(content);
      if (!parsed.parsed && isLikelyMalformedJsonOutput(content)) {
        throw new MediaLinkTranscriptError("transcription_failed", "Malformed transcript JSON response");
      }
      return parsed.text;
    } catch (error: any) {
      if (error?.name === "AbortError") {
        throw new MediaLinkTranscriptError("transcription_timeout");
      }
      if (error instanceof MediaLinkTranscriptError) {
        throw error;
      }
      throw new MediaLinkTranscriptError("transcription_failed", String(error));
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new MediaLinkTranscriptError("transcription_failed", "Incomplete transcript (MAX_TOKENS)");
}

export function buildFfmpegKeyframesArgs(
  videoPath: string,
  outputPattern: string,
  durationSec?: number,
  maxFrames = MEDIA_LINK_SILENT_VIDEO_MAX_FRAMES
): string[] {
  const safeMaxFrames = Math.max(1, Math.min(10, Math.floor(maxFrames)));
  const interval = durationSec && Number.isFinite(durationSec) && durationSec > 0
    ? Math.max(0.8, durationSec / safeMaxFrames)
    : 2.5;
  const fpsExpr = `1/${interval.toFixed(2)}`;
  return [
    "-y",
    "-protocol_whitelist",
    "file",
    "-i",
    videoPath,
    "-vf",
    `fps=${fpsExpr},scale='min(720,iw)':-2`,
    "-frames:v",
    String(safeMaxFrames),
    "-q:v",
    "6",
    outputPattern
  ];
}

async function probeVideoDurationSec(videoPath: string): Promise<number | undefined> {
  const ffprobeBin = MEDIA_LINK_FFMPEG_BIN.endsWith("ffmpeg")
    ? `${MEDIA_LINK_FFMPEG_BIN.slice(0, -6)}ffprobe`
    : "ffprobe";
  try {
    const { stdout } = await execFileAsync(ffprobeBin, [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      videoPath
    ], {
      timeout: 10_000,
      maxBuffer: 1024 * 1024
    });
    const parsed = Number(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function extractKeyframesWithFfmpeg(
  videoPath: string,
  knownDurationSec?: number,
  maxFrames = MEDIA_LINK_SILENT_VIDEO_MAX_FRAMES
): Promise<PreparedImage[]> {
  const framesDir = join(tmpdir(), `chillscript-frames-${randomUUID()}`);
  await fs.mkdir(framesDir, { recursive: true });
  const outputPattern = join(framesDir, "frame-%02d.jpg");

  try {
    const durationSec = knownDurationSec ?? await probeVideoDurationSec(videoPath);
    await execFileAsync(
      MEDIA_LINK_FFMPEG_BIN,
      buildFfmpegKeyframesArgs(videoPath, outputPattern, durationSec, maxFrames),
      {
        timeout: Math.min(MEDIA_LINK_DOWNLOAD_TIMEOUT_MS, 45_000),
        maxBuffer: 4 * 1024 * 1024
      }
    );

    let files = (await fs.readdir(framesDir))
      .filter((name) => name.endsWith(".jpg"))
      .sort();

    if (files.length === 0) {
      await execFileAsync(
        MEDIA_LINK_FFMPEG_BIN,
        [
          "-y",
          "-protocol_whitelist",
          "file",
          "-i",
          videoPath,
          "-vf",
          "scale='min(720,iw)':-2",
          "-frames:v",
          "1",
          "-q:v",
          "6",
          join(framesDir, "frame-01.jpg")
        ],
        {
          timeout: Math.min(MEDIA_LINK_DOWNLOAD_TIMEOUT_MS, 30_000),
          maxBuffer: 4 * 1024 * 1024
        }
      );
      files = (await fs.readdir(framesDir))
        .filter((name) => name.endsWith(".jpg"))
        .sort();
    }

    const frames: PreparedImage[] = [];
    for (const file of files.slice(0, maxFrames)) {
      const bytes = await fs.readFile(join(framesDir, file));
      if (bytes.byteLength > 0) {
        frames.push({ bytes, mimeType: "image/jpeg" });
      }
    }
    return frames;
  } finally {
    await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function extractOnScreenTextFromSilentVideo(
  url: string,
  metadata: MediaLinkMetadata,
  media: PreparedMedia
): Promise<string | null> {
  let videoPath = media.videoFilePath;
  let downloadedTempVideo: string | undefined;

  try {
    if (!videoPath && MEDIA_LINK_USE_YTDLP !== "false") {
      const tempBase = join(tmpdir(), `chillscript-ocr-${metadata.platform}-${randomUUID()}`);
      const maxFilesizeArgs = Number.isFinite(MEDIA_LINK_MAX_MEDIA_MB) && MEDIA_LINK_MAX_MEDIA_MB > 0
        ? ["--max-filesize", `${MEDIA_LINK_MAX_MEDIA_MB}M`]
        : [];
      try {
        const downloaded = await downloadWithYtDlp([
          "--no-playlist",
          "--no-warnings",
          "--restrict-filenames",
          ...maxFilesizeArgs,
          "-f",
          "mp4[height<=720]/best[height<=720]/mp4/best",
          "-o",
          `${tempBase}.%(ext)s`,
          "--print",
          "after_move:filepath",
          url
        ]);
        videoPath = downloaded.filePath;
        downloadedTempVideo = downloaded.filePath;
      } catch {
        return null;
      }
    }

    if (!videoPath) {
      return null;
    }

    const frames = await extractKeyframesWithFfmpeg(videoPath, media.durationSec);
    if (!frames.length) {
      return null;
    }

    const extracted = await extractTextFromImages(frames, metadata, "video_frames");
    const trimmed = extracted.trim();
    return trimmed.length >= 2 ? trimmed : null;
  } catch (error) {
    console.warn("⚠️ Silent video on-screen text extraction skipped:", String(error));
    return null;
  } finally {
    if (downloadedTempVideo) {
      await cleanupTemporaryFiles([downloadedTempVideo]);
    }
  }
}

async function extractTextFromImages(
  images: PreparedImage[],
  metadata: MediaLinkMetadata,
  mode: "slideshow" | "video_frames"
): Promise<string> {
  const url = buildGeminiGenerateContentURL(GEMINI_MODEL);
  const systemLines = mode === "slideshow"
    ? [
        "You are a precise OCR and creator-note assistant.",
        "Extract the readable text shown on these social-media slideshow/carousel images in order.",
        "Preserve the original language and combine slides cleanly into readable paragraphs without repeating identical headers or watermarks.",
        "Do not invent facts, translate, or add commentary.",
        "Ignore platform UI chrome, watermarks, or tiny profile handles unless they are part of the slide content.",
        "Return STRICT JSON only using schema {\"text\": string}.",
        "If the images contain no meaningful readable text, return an empty string."
      ]
    : [
        "You are a precise on-screen text extraction assistant.",
        "Extract meaningful on-screen text, titles, captions, lists, or tips shown across these sequential video frames.",
        "Deduplicate repeated text that appears across consecutive frames, keep the original language, and output clean readable text.",
        "Ignore platform watermarks (such as TikTok logos or corner usernames) and UI overlays.",
        "Do not invent text or describe scenery when no text is shown.",
        "Return STRICT JSON only using schema {\"text\": string}.",
        "If there is no meaningful on-screen text, return an empty string."
      ];

  const promptText = [
    mode === "slideshow"
      ? `Extract all readable text from these ${images.length} slideshow images in order.`
      : `Extract meaningful on-screen text from these ${images.length} sequential video frames, deduplicating repeated frames.`,
    metadata.title ? `Post caption context (do not copy unless it also appears on screen): ${metadata.title}` : undefined,
    metadata.authorName ? `Creator context: ${metadata.authorName}` : undefined
  ].filter(Boolean).join("\n");

  const body = {
    systemInstruction: {
      parts: [{ text: systemLines.join("\n") }]
    },
    contents: [
      {
        parts: [
          ...images.map((image) => ({
            inlineData: {
              mimeType: image.mimeType || "image/jpeg",
              data: image.bytes.toString("base64")
            }
          })),
          { text: promptText }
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
  const timeoutId = setTimeout(() => abortController.abort(), MEDIA_LINK_TRANSCRIBE_TIMEOUT_MS);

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
      throw new MediaLinkTranscriptError("transcription_failed", `Gemini HTTP ${response.status}`);
    }

    const data = await response.json() as any;
    const finishReason = geminiFinishReason(data);
    if (finishReason && finishReason !== "STOP") {
      throw new MediaLinkTranscriptError("transcription_failed", `Incomplete image text extraction (${finishReason})`);
    }
    const content = extractGeminiResponseText(data);
    const parsed = parseTranscriptModelOutput(content);
    if (!parsed.parsed && isLikelyMalformedJsonOutput(content)) {
      throw new MediaLinkTranscriptError("transcription_failed", "Malformed image text JSON response");
    }
    return parsed.text;
  } catch (error: any) {
    if (error?.name === "AbortError") {
      throw new MediaLinkTranscriptError("transcription_timeout");
    }
    if (error instanceof MediaLinkTranscriptError) {
      throw error;
    }
    throw new MediaLinkTranscriptError("transcription_failed", String(error));
  } finally {
    clearTimeout(timeoutId);
  }
}

async function cleanupTemporaryFiles(paths?: string[]): Promise<void> {
  if (!paths?.length) return;

  await Promise.all(paths.map(async (filePath) => {
    try {
      await fs.unlink(filePath);
    } catch {
      // Best-effort cleanup only.
    }
  }));
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function extractVideoIDFromURL(url: string, platform: MediaLinkPlatform): string | undefined {
  if (platform === "tiktok" || platform === "instagram") {
    const match = url.match(/\/(?:reel|reels|p|photo|video|tv)\/([A-Za-z0-9_-]+)/);
    return match?.[1];
  }

  try {
    const parsed = new URL(url);
    const directID = parsed.searchParams.get("v")?.trim();
    if (directID) return directID;

    const pathComponents = parsed.pathname.split("/").filter(Boolean);
    const shortID = pathComponents[pathComponents.length - 1]?.trim();
    return shortID || undefined;
  } catch {
    return undefined;
  }
}

function extractVideoIDFromEmbedHTML(html?: string): string | undefined {
  if (!html) return undefined;
  const match = html.match(/data-video-id="(\d+)"/);
  return match?.[1];
}

function mimeTypeForFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".m4v")) return "video/x-m4v";
  return "video/mp4";
}

function makeBrowserHeaders(): Record<string, string> {
  return {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    Accept: "*/*"
  };
}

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
  } catch {
    // Fall through to the looser parser below.
  }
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

function parseTranscriptModelOutput(raw: string): { text: string; parsed: boolean } {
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

// ---------------------------------------------------------------------------
// Instagram metadata
// ---------------------------------------------------------------------------

export function instagramMetadataFromYtDlpInfo(info: YtDlpInfo): Pick<
  MediaLinkMetadata,
  "resolvedURL" | "title" | "authorName" | "authorUniqueID"
> {
  return {
    resolvedURL: normalizeOptionalString(info.webpage_url),
    title: normalizeOptionalString(info.description) ?? normalizeOptionalString(info.title),
    authorName: normalizeOptionalString(info.uploader) ?? normalizeOptionalString(info.channel),
    authorUniqueID: normalizeOptionalString(info.uploader_id) ?? normalizeOptionalString(info.channel_id)
  };
}

/**
 * Fetch Instagram Reels metadata from yt-dlp first, then fill any missing
 * title or author name from the public page's Open Graph metadata.
 *
 * The function always resolves (never rejects): on any network or parse
 * error it falls back gracefully to whatever metadata was already found.
 */
export async function fetchInstagramMetadata(
  url: string,
  dependencies: {
    fetchInfo?: (target: string) => Promise<YtDlpInfo>;
    fetchPublicPage?: (target: string) => Promise<string | null>;
    skipPublicPageOnRateLimit?: boolean;
  } = {}
): Promise<MediaLinkMetadata> {
  const fetchInfo = "fetchInfo" in dependencies
    ? dependencies.fetchInfo
    : (MEDIA_LINK_USE_YTDLP !== "false"
        ? (target: string) => dumpYtDlpInfo(target, "instagram", Math.min(MEDIA_LINK_DOWNLOAD_TIMEOUT_MS, 20_000))
        : undefined);
  const fetchPublicPage = dependencies.fetchPublicPage ?? fetchInstagramPublicHTMLHead;
  const skipPublicPageOnRateLimit = dependencies.skipPublicPageOnRateLimit
    ?? canUseApifyInstagramFallback("instagram");

  const videoID = extractVideoIDFromURL(url, "instagram");
  const base: MediaLinkMetadata = { platform: "instagram", videoID };
  let structured = base;

  if (fetchInfo) {
    try {
      const info = await fetchInfo(url);
      structured = {
        ...base,
        ...instagramMetadataFromYtDlpInfo(info),
        ytDlpInfo: info
      };
    } catch (error) {
      const errorMessage = String(error);
      structured = {
        ...structured,
        ytDlpInfoFailedReason: classifyMediaFetchFailure(errorMessage),
        ytDlpInfoErrorMessage: errorMessage
      };
      // The public-page parser below remains available when yt-dlp is blocked.
    }
  }

  if (structured.title && structured.authorName && structured.authorUniqueID) {
    return structured;
  }

  if (structured.ytDlpInfoFailedReason === "media_fetch_rate_limited" && skipPublicPageOnRateLimit) {
    return structured;
  }

  try {
    const html = await fetchPublicPage(url);
    if (!html) {
      return structured;
    }

    // Prefer og:title then twitter:title, then the raw <title> element.
    const rawTitle =
      extractOGMetaContent(html, "og:title") ??
      extractOGMetaContent(html, "twitter:title") ??
      extractTitleTag(html);

    if (!rawTitle) {
      return structured;
    }

    const decoded = decodeHTMLEntities(rawTitle);
    const { title, authorName } = parseInstagramTitleComponents(decoded);

    return {
      ...structured,
      title: structured.title ?? title ?? undefined,
      authorName: structured.authorName ?? authorName ?? undefined
    };
  } catch {
    return structured;
  }
}

async function fetchInstagramPublicHTMLHead(url: string): Promise<string | null> {
  const response = await fetch(url, {
    headers: {
      ...makeBrowserHeaders(),
      // Ask for a full HTML page, not a redirect to the app.
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9"
    },
    redirect: "follow",
    timeout: 15_000
  });

  if (!response.ok) {
    return null;
  }

  // Read only the <head> portion to keep memory low — Instagram pages are large.
  return await readHTMLHead(response);
}

/**
 * Read only the first 64 KB of a response as text — enough to cover the
 * <head> of any Instagram page without buffering the full JS bundle.
 */
async function readHTMLHead(response: Awaited<ReturnType<typeof fetch>>): Promise<string> {
  const MAX_BYTES = 64 * 1024;
  const reader = (response.body as any)?.getReader?.() as
    | { read(): Promise<{ done: boolean; value: Uint8Array }>; cancel?(): void }
    | undefined;

  if (!reader) {
    const body = response.body as AsyncIterable<Buffer | Uint8Array | string> | null | undefined;
    if (body && typeof (body as any)[Symbol.asyncIterator] === "function") {
      return readNodeStreamTextWithLimit(body, MAX_BYTES, { stopMarker: "</head>", throwOnExceed: false });
    }
    const text = await response.text();
    return Buffer.from(text, "utf8").subarray(0, MAX_BYTES).toString("utf8");
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (totalBytes < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    totalBytes += value.byteLength;
    // Stop once we've seen </head> to avoid reading the whole body.
    const partial = Buffer.concat(chunks).toString("utf8");
    if (partial.includes("</head>")) break;
  }

  try { reader.cancel?.(); } catch { /* ignore */ }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Extract the `content` attribute of a meta tag matching the given
 * Open Graph / Twitter property or name, e.g. "og:title".
 *
 * Handles both attribute orderings:
 *   <meta property="og:title" content="...">  ← standard
 *   <meta content="..." property="og:title">  ← seen in some Instagram pages
 */
function extractOGMetaContent(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    // property/name first, then content
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,
      "i"
    ),
    // content first, then property/name
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      "i"
    )
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1] != null) {
      const value = match[1].trim();
      if (value) return value;
    }
  }
  return null;
}

/** Extract the text content of the first <title> element. */
function extractTitleTag(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const value = match?.[1]?.trim();
  return value || null;
}

/** Decode common HTML entities in a string. */
function decodeHTMLEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/**
 * Parse Instagram's characteristic title formats into a (title, authorName)
 * pair.  Instagram typically formats titles as:
 *
 *   "Jane Doe on Instagram: \"Some caption text\""
 *   "Instagram 用户 Jane Doe: \"Some caption text\""
 *
 * If none of the patterns match, the full (cleaned) title is returned as-is
 * with no authorName.
 */
function parseInstagramTitleComponents(
  rawTitle: string
): { title: string | null; authorName: string | null } {
  const title = rawTitle.trim();
  if (!title) return { title: null, authorName: null };

  const patterns = [
    // Chinese locale: "Instagram 用户 AuthorName: \"Caption\""
    /^Instagram\s+用户\s+(.+?)\s*:\s*["\u201C](.+)["\u201D]\s*$/isu,
    // English locale: "AuthorName on Instagram: \"Caption\""
    /^(.+?)\s+on\s+Instagram\s*:\s*["\u201C](.+)["\u201D]\s*$/isu,
    // Fallback without surrounding quotes
    /^(.+?)\s+on\s+Instagram:\s*(.+)$/isu
  ];

  for (const pattern of patterns) {
    const match = title.match(pattern);
    if (match) {
      const authorName = match[1].trim() || null;
      const caption = match[2].trim().replace(/^["\u201C]|["\u201D]$/gu, "").trim();
      return {
        title: caption || null,
        authorName
      };
    }
  }

  // No pattern matched — return the whole title, no author.
  return { title, authorName: null };
}
