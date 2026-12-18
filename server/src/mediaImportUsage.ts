import { randomUUID } from "node:crypto";
import { currentAIUsage, withAIUsage } from "./aiUsage.js";
import { prisma } from "./db.js";

export type MediaMethod = "captions" | "audio_download" | "video_audio_extracted" | "raw_video" | "image_ocr" | "unknown";
export type MediaTransport =
  | "yt_dlp"
  | "apify"
  | "resolver"
  | "podcast_rss"
  | "cloud_run_asr"
  | "gemini_chunks";
type Selection = { method: MediaMethod; transport?: MediaTransport; inputMimeType?: string };
type UsageRow = Selection & { id: string; userId?: string; requestId?: string; feature: string; status: string; durationMs?: number };
type Store = { create(row: UsageRow): Promise<unknown>; update(id: string, row: Partial<UsageRow>): Promise<unknown> };
export type MediaTracker = { select(value: Selection): Promise<void> };
const resultIds = new WeakMap<object, string>();
export function mediaImportUsageId(result: object): string | undefined { return resultIds.get(result); }

export function classifyMediaInput(mimeType: string, extracted = false): MediaMethod {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (mime.startsWith("audio/")) return extracted ? "video_audio_extracted" : "audio_download";
  if (mime.startsWith("video/")) return "raw_video";
  return "unknown";
}

// No identifiers are added to client responses. A WeakMap associates the result
// with subsequent server-side text polishing, without retaining transcript bodies.
export async function trackMediaImport<T extends object>(work: (tracker: MediaTracker) => Promise<T>, store: Store = {
  create: row => prisma.mediaImportUsage.create({ data: row }),
  update: (id, row) => prisma.mediaImportUsage.update({ where: { id }, data: row })
}): Promise<T> {
  const scope = currentAIUsage(), id = randomUUID(), started = Date.now();
  let saved = false;
  const row: UsageRow = { id, userId: scope.userId, requestId: scope.requestId, feature: scope.feature ?? "unattributed", method: "unknown", status: "started" };
  const failure = () => console.error(JSON.stringify({ event: "media_import_usage_write_failed", ...row }));
  try { await store.create(row); saved = true; } catch { failure(); }
  const update = async (data: Partial<UsageRow>) => {
    Object.assign(row, data);
    if (saved) { try { await store.update(id, data); } catch { failure(); } }
  };
  const tracker: MediaTracker = { select: async value => {
    // MIME parameters can contain arbitrary external text; retain only a valid type.
    const mime = value.inputMimeType?.split(";")[0].trim().toLowerCase();
    await update({ method: value.method, transport: value.transport,
      inputMimeType: mime && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) ? mime : undefined });
  } };
  try {
    const result = await withAIUsage({ mediaImportId: saved ? id : undefined, phase: "media_transcription" }, () => work(tracker));
    await update({ status: "completed", durationMs: Date.now() - started });
    if (saved) resultIds.set(result, id);
    return result;
  } catch (error) {
    await update({ status: "failed", durationMs: Date.now() - started });
    throw error;
  }
}
