import fetch, { type RequestInfo, type RequestInit, type Response } from "node-fetch";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { prisma } from "./db.js";

export type AIUsageContext = {
  userId?: string; requestId?: string; feature?: string; skillId?: string;
  mediaImportId?: string;
  phase?: string; noteChars?: number; historyChars?: number;
  inputTokensBefore?: number; inputTokensAfter?: number;
};
const context = new AsyncLocalStorage<AIUsageContext>();
export function currentAIUsage(): Readonly<AIUsageContext> { return { ...context.getStore() }; }
export function withAIUsage<T>(value: AIUsageContext, action: () => T): T {
  return context.run({ ...context.getStore(), ...value }, action);
}
export function usageCounts(data: any) {
  const integer = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0 ? Number(v) : null;
  const usage = data?.usageMetadata;
  return { inputTokens: integer(usage?.promptTokenCount), outputTokens: integer(usage?.candidatesTokenCount),
    cachedTokens: integer(usage?.cachedContentTokenCount), thinkingTokens: integer(usage?.thoughtsTokenCount) };
}

// Standard paid-tier USD / million tokens:
// https://ai.google.dev/gemini-api/docs/pricing.md
const defaultRates = {
  "gemini-3.1-flash-lite": { input: 0.25, cached: 0.025, output: 1.5, audio: 0.5, cachedAudio: 0.05 },
  "gemini-3.5-flash-lite": { input: 0.30, cached: 0.03, output: 2.50, audio: 0.30, cachedAudio: 0.03 }
};
// Rates are an operator-maintained USD / million token snapshot, keyed by exact
// model. Never guess a price for an unknown model or incomplete provider usage.
export function estimateUSD(model: string, counts: ReturnType<typeof usageCounts>, ratesJSON = process.env.AI_TOKEN_RATES_JSON,
  audio?: { input: number; cached: number }): number | null {
  try {
    const rate = JSON.parse(ratesJSON || JSON.stringify(defaultRates))[model];
    if (!rate || counts.inputTokens === null || counts.outputTokens === null) return null;
    if (![rate.input, rate.cached, rate.output].every(v => typeof v === "number" && Number.isFinite(v) && v >= 0)) return null;
    const cached = Math.min(counts.cachedTokens ?? 0, counts.inputTokens);
    if (audio && (![rate.audio, rate.cachedAudio].every(v => typeof v === "number" && Number.isFinite(v) && v >= 0) ||
      !Number.isSafeInteger(audio.input) || !Number.isSafeInteger(audio.cached) ||
      audio.cached < 0 || audio.input < audio.cached || audio.input > counts.inputTokens || audio.cached > cached)) return null;
    const audioAdjustment = audio ? (audio.input - audio.cached) * (rate.audio - rate.input) + audio.cached * (rate.cachedAudio - rate.cached) : 0;
    if (!Number.isFinite(audioAdjustment)) return null;
    return ((counts.inputTokens - cached) * rate.input + cached * rate.cached + audioAdjustment +
      (counts.outputTokens + (counts.thinkingTokens ?? 0)) * rate.output) / 1_000_000;
  } catch { return null; }
}

export function makeMeteredFetch(transport: (url: RequestInfo, init?: RequestInit) => Promise<Response>, persist: (row: any) => Promise<unknown>) {
  return async (url: RequestInfo, init?: RequestInit): Promise<Response> => {
    const target = new URL(typeof url === "string" ? url : "url" in url ? url.url : url.href);
    const match = target.hostname === "generativelanguage.googleapis.com"
      ? target.pathname.match(/\/models\/([^/]+):(generateContent|batchEmbedContents|embedContent)$/) : null;
    if (!match) return transport(url, init);
    const model = decodeURIComponent(match[1]);
    const id = randomUUID(), started = Date.now();
    const scope = context.getStore() ?? {};
    const bodyText = typeof init?.body === "string" ? init.body : "";
    let input: any;
    // Large audio uploads must not be decoded a second time just for metrics.
    try { input = bodyText.length <= 4 * 1024 * 1024 ? JSON.parse(bodyText) : undefined; } catch { /* unknown sizes */ }
    let legacy: any;
    try { legacy = JSON.parse(input?.contents?.[0]?.parts?.find((p: any) => typeof p.text === "string")?.text); } catch { /* not a note prompt */ }
    const parts = input?.contents?.flatMap((c: any) => c.parts ?? []) ?? [];
    const hasAudio = /"mimeType"\s*:\s*"\s*audio\//i.test(bodyText)
      || parts.some((p: any) => String(p.inlineData?.mimeType ?? p.fileData?.mimeType ?? "").trim().toLowerCase().startsWith("audio/"));
    const hasVideo = /"mimeType"\s*:\s*"\s*video\//i.test(bodyText)
      || parts.some((p: any) => String(p.inlineData?.mimeType ?? p.fileData?.mimeType ?? "").trim().toLowerCase().startsWith("video/"));
    const base = { id, ...scope, model, operation: match[2], feature: scope.feature ?? "unattributed", phase: scope.phase ?? match[2],
      noteChars: scope.noteChars ?? (typeof legacy?.currentNote === "string" ? legacy.currentNote.length : undefined),
      historyChars: scope.historyChars ?? (Array.isArray(legacy?.recentConversation) ? JSON.stringify(legacy.recentConversation).length : undefined) };
    const write = async (row: any) => {
      try { await persist(row); }
      catch { console.error(JSON.stringify({ event: "ai_usage_write_failed", ...row })); }
    };
    // A crash after dispatch leaves 'started' with null tokens, never a false zero.
    await write({ ...base, status: "started" });
    let response: Response;
    try { response = await transport(url, init); }
    catch (error) {
      await write({ ...base, status: "unknown", durationMs: Date.now() - started });
      // node-fetch errors may include a legacy URL containing an API key.
      const safeError = new Error("AI_PROVIDER_REQUEST_FAILED");
      safeError.name = error instanceof Error ? error.name : "Error";
      throw safeError;
    }
    // Observe JSON as the caller consumes it; no response text is retained.
    const originalJSON = response.json.bind(response);
    response.json = async () => {
      try {
        const data = await originalJSON();
        const counts = usageCounts(data);
        const audioDetails = data?.usageMetadata?.promptTokensDetails?.find((d: any) => d.modality === "AUDIO");
        const cachedAudio = data?.usageMetadata?.cacheTokensDetails?.find((d: any) => d.modality === "AUDIO")?.tokenCount ?? 0;
        const includesAudio = hasAudio || (hasVideo && audioDetails !== undefined);
        const incompleteAudio = (hasVideo && !Array.isArray(data?.usageMetadata?.promptTokensDetails)) ||
          (includesAudio && (!Number.isSafeInteger(audioDetails?.tokenCount) ||
          ((counts.cachedTokens ?? 0) > 0 && !Array.isArray(data?.usageMetadata?.cacheTokensDetails))));
        const price = incompleteAudio ? null
          : estimateUSD(model, counts, undefined, includesAudio ? { input: audioDetails.tokenCount, cached: cachedAudio } : undefined);
        await write({ ...base, ...counts, status: response.ok ? "completed" : "provider_error",
          httpStatus: response.status, durationMs: Date.now() - started,
          estimatedCostUSD: price });
        return data;
      } catch (error) {
        await write({ ...base, status: "unknown", httpStatus: response.status, durationMs: Date.now() - started });
        // node-fetch JSON parse errors may include a legacy URL containing an API key.
        const safeError = new Error("AI_PROVIDER_INVALID_JSON");
        safeError.name = error instanceof Error ? error.name : "Error";
        throw safeError;
      }
    };
    if (!response.ok) await write({ ...base, status: "provider_error", httpStatus: response.status, durationMs: Date.now() - started });
    return response;
  };
}

export const meteredFetch = makeMeteredFetch(fetch, async row => {
  const { id, ...data } = row;
  await prisma.aIUsage.upsert({ where: { id }, create: { id, ...data }, update: data });
});
