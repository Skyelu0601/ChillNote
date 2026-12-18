import fetch from "node-fetch";
import type { RequestHandler } from "express";
import { withAIUsage } from "./aiUsage.js";

type Counter = (prompt: string, system: string) => Promise<number>;
type LegacyTurn = { user: string; assistant: string; [key: string]: unknown };
type LegacyNote = { currentNote: string; recentConversation: LegacyTurn[]; request: string; [key: string]: unknown };
export class LegacyContextTooLarge extends Error {}
export const legacyContextRules = `
Older complete conversation turns may be omitted to fit the context budget.
Use the current note and the most recent available draft with the latest user request.
Do not invent missing earlier wording, selected options, facts or preferences. If the requested target is missing, ask the user to quote it.
An assistant entry marked sameAsCurrentNote refers to the full currentNote, not missing content.
`;

function parseNote(prompt: string): LegacyNote | null {
  try {
    const value = JSON.parse(prompt);
    if (!value || typeof value.currentNote !== "string" || typeof value.request !== "string" ||
      !["message", "skill"].includes(value.requestKind) || !Array.isArray(value.recentConversation) ||
      !value.recentConversation.every((turn: any) => turn && typeof turn.user === "string" && typeof turn.assistant === "string")) return null;
    return value;
  } catch { return null; }
}

// Stateless compatibility for both released clients. No prompts, summaries or
// conversation bodies are cached or persisted. Only whole oldest turns are removed.
export async function prepareLegacyContext(prompt: string, system: string, count: Counter) {
  const measured = new Map<string, number>();
  const tokens = async (text: string, instruction: string) => {
    const key = JSON.stringify([text, instruction]);
    if (measured.has(key)) return measured.get(key)!;
    const value = await count(text, instruction);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("COUNT_UNAVAILABLE");
    measured.set(key, value); return value;
  };
  const before = await tokens(prompt, system);
  const note = parseNote(prompt);
  const metadata = { inputTokensBefore: before, noteChars: note?.currentNote.length,
    historyChars: note ? JSON.stringify(note.recentConversation).length : undefined };
  if (before <= 32000) return { prompt, system, ...metadata, inputTokensAfter: before };
  // Unstructured legacy requests cannot safely be split into source and history.
  // Keep long source requests intact up to the same absolute cap as note-chat.
  if (!note) {
    if (before > 128000) throw new LegacyContextTooLarge();
    return { prompt, system, ...metadata, inputTokensAfter: before };
  }
  const turns = note.recentConversation.map(turn => turn.assistant === note.currentNote
    ? { ...turn, assistant: "", sameAsCurrentNote: true } : turn);
  const adjustedSystem = system + legacyContextRules;
  const render = (keep: number) => JSON.stringify({ ...note, recentConversation: keep ? turns.slice(-keep) : [] });
  const base = await tokens(render(0), adjustedSystem);
  // Only the source + latest request can select a larger tier. History never
  // raises this budget. Reserve room for a recent exchange when the source is long.
  const required = base + (turns.length ? 8000 : 0);
  const budget = [32000, 64000, 128000].find(limit => limit >= required);
  if (!budget) throw new LegacyContextTooLarge();
  const full = render(turns.length), fullTokens = await tokens(full, adjustedSystem);
  if (fullTokens <= budget) return { prompt: full, system: adjustedSystem, ...metadata, inputTokensAfter: fullTokens };
  // Never silently discard the latest draft. If even the latest full exchange
  // will not fit, reject before charging credits or making a paid model call.
  if (turns.length && await tokens(render(1), adjustedSystem) > budget) throw new LegacyContextTooLarge();
  let low = turns.length ? 1 : 0, high = turns.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (await tokens(render(middle), adjustedSystem) <= budget) low = middle;
    else high = middle - 1;
  }
  const reduced = render(low), after = await tokens(reduced, adjustedSystem);
  if (after > budget) throw new LegacyContextTooLarge();
  return { prompt: reduced, system: adjustedSystem, ...metadata, inputTokensAfter: after };
}

async function countLegacyTokens(prompt: string, system: string, signal: AbortSignal): Promise<number> {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:countTokens`, {
    method: "POST", timeout: 12000, signal: signal as any,
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY || "" },
    body: JSON.stringify({ generateContentRequest: { model: `models/${model}`,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) } })
  });
  if (!response.ok) throw new Error("COUNT_UNAVAILABLE");
  return (await response.json() as any).totalTokens;
}

const MAX_MULTIMODAL_PROMPT_CHARS = 200_000;
const MAX_MULTIMODAL_SYSTEM_CHARS = 50_000;
const MAX_MULTIMODAL_IMAGE_MB = Number(process.env.MAX_GEMINI_IMAGE_MB ?? 20);
const MAX_MULTIMODAL_AUDIO_MB = Number(process.env.MAX_VOICE_NOTE_AUDIO_MB ?? 100);

function isAllowedMediaMimeType(value: unknown, allowedPrefixes: string[]): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (typeof value !== "string" || value.length > 128) return false;
  const lower = value.trim().toLowerCase();
  return allowedPrefixes.some((prefix) => lower.startsWith(prefix));
}

export function legacyContextGuard(count?: Counter): RequestHandler {
  return (req, res, next) => {
    if (typeof req.body?.prompt !== "string" ||
      (req.body.systemPrompt != null && typeof req.body.systemPrompt !== "string")) {
      res.status(400).json({ error: "INVALID_NOTE_CHAT" }); return;
    }
    // The shared endpoint also handles audio/image requests. Their handling and
    // response contract stay unchanged; still enforce strict type and size bounds
    // so a dummy attachment cannot bypass text limits.
    if (req.body?.audioBase64 || req.body?.imageBase64) {
      if (
        (req.body.audioBase64 != null && typeof req.body.audioBase64 !== "string")
        || (req.body.imageBase64 != null && typeof req.body.imageBase64 !== "string")
        || !isAllowedMediaMimeType(req.body.mimeType, ["audio/", "video/", "image/"])
        || !isAllowedMediaMimeType(req.body.imageMimeType, ["image/"])
      ) {
        res.status(400).json({ error: "INVALID_NOTE_CHAT" }); return;
      }
      if (
        req.body.prompt.length > MAX_MULTIMODAL_PROMPT_CHARS
        || (req.body.systemPrompt?.length ?? 0) > MAX_MULTIMODAL_SYSTEM_CHARS
      ) {
        res.status(413).json({ error: "CONTEXT_TOO_LARGE" }); return;
      }
      if (typeof req.body.audioBase64 === "string" && Number.isFinite(MAX_MULTIMODAL_AUDIO_MB) && MAX_MULTIMODAL_AUDIO_MB > 0) {
        if (Buffer.byteLength(req.body.audioBase64, "base64") > MAX_MULTIMODAL_AUDIO_MB * 1024 * 1024) {
          res.status(413).json({ error: "CONTEXT_TOO_LARGE" }); return;
        }
      }
      if (typeof req.body.imageBase64 === "string" && Number.isFinite(MAX_MULTIMODAL_IMAGE_MB) && MAX_MULTIMODAL_IMAGE_MB > 0) {
        if (Buffer.byteLength(req.body.imageBase64, "base64") > MAX_MULTIMODAL_IMAGE_MB * 1024 * 1024) {
          res.status(413).json({ error: "CONTEXT_TOO_LARGE" }); return;
        }
      }
      next();
      return;
    }
    // Legacy iOS requests time out after 60 seconds. Bound the entire counting
    // stage, rather than allowing each binary-search step its own full timeout.
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 15000);
    deadline.unref();
    const counter: Counter = async (prompt, system) => {
      if (controller.signal.aborted) throw new Error("COUNT_UNAVAILABLE");
      return count ? count(prompt, system) : countLegacyTokens(prompt, system, controller.signal);
    };
    void prepareLegacyContext(req.body.prompt, req.body.systemPrompt || "", counter).then(prepared => {
      clearTimeout(deadline);
      const { prompt, system, ...metadata } = prepared;
      req.body.prompt = prompt; req.body.systemPrompt = system;
      withAIUsage({ ...metadata, phase: "legacy_answer" }, next);
    }).catch(error => {
      // Do not fall back to the unbounded request when counting is unavailable.
      res.status(error instanceof LegacyContextTooLarge ? 413 : 503).json({
        error: error instanceof LegacyContextTooLarge ? "CONTEXT_TOO_LARGE" : "NOTE_CHAT_UNAVAILABLE"
      });
    }).finally(() => clearTimeout(deadline));
  };
}
