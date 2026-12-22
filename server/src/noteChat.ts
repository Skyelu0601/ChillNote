import type { Express, RequestHandler } from "express";
import { json } from "express";
import { createHash } from "node:crypto";
import { prisma } from "./db.js";
import { meteredFetch, withAIUsage } from "./aiUsage.js";
import { ContextTooLarge, defaultContextPolicy, noteChatSchema, prepareNoteContext } from "./noteChatContext.js";
import { syncIdWhere } from "./syncIdentity.js";

type CreditState = { allowed: boolean; tier: string; cost: number; balance: number | null };
type Deps = { upsertUser: (userId: string) => Promise<unknown>;
  credits: (userId: string, feature: "chat" | "agent_recipe") => Promise<CreditState>;
  database?: typeof prisma; count?: typeof count; generate?: typeof generate };

function model() { return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite"; }
async function provider(operation: string, body: unknown, signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("REQUEST_TIMED_OUT");
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("MODEL_UNAVAILABLE");
  const response = await meteredFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model())}:${operation}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body), timeout: operation === "countTokens" ? 15000 : 60000, signal: signal as any
  });
  if (!response.ok) throw new Error("MODEL_UNAVAILABLE");
  return response.json() as Promise<any>;
}
const contents = (prompt: string, system: string) => ({
  contents: [{ role: "user", parts: [{ text: prompt }] }],
  ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {})
});
async function count(prompt: string, system: string, signal?: AbortSignal): Promise<number> {
  const data = await provider("countTokens", { generateContentRequest: { model: `models/${model()}`, ...contents(prompt, system) } }, signal);
  if (!Number.isSafeInteger(data.totalTokens) || data.totalTokens < 0) throw new Error("COUNT_UNAVAILABLE");
  return data.totalTokens;
}
async function generate(prompt: string, system: string, maxOutputTokens: number, signal?: AbortSignal): Promise<string> {
  const data = await provider("generateContent", { ...contents(prompt, system), generationConfig: { temperature: 0.5, maxOutputTokens } }, signal);
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("");
  if (candidate?.finishReason !== "STOP" || !text?.trim()) throw new Error("INCOMPLETE_RESPONSE");
  return text;
}

// A short-lived in-memory replay handles a lost HTTP response without persisting
// user text. After cache loss a bounded explicit retry may regenerate, but the
// durable receipt still prevents charging app credits twice. Vendor calls are
// separate attempts in AIUsage, not represented as free retries.
export function registerNoteChat(app: Express, auth: RequestHandler, deps: Deps) {
  const database = deps.database ?? prisma;
  const replies = new Map<string, { expires: number; fingerprint: string; body: unknown }>();
  app.post("/ai/note-chat", auth, json({ limit: "4mb" }), async (req, res) => {
    const parsed = noteChatSchema.safeParse(req.body);
    if (!parsed.success) {
      const oversized = parsed.error.issues.some(issue => issue.code === "too_big");
      res.status(oversized ? 413 : 400).json({ error: oversized ? "CONTEXT_TOO_LARGE" : "INVALID_NOTE_CHAT" }); return;
    }
    const input = parsed.data, userId = req.userId as string;
    const key = `${userId}:${input.requestID}`;
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const feature = input.requestKind === "skill" ? "agent_recipe" : "chat";
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 150_000);
    deadline.unref();
    const countTokens = (prompt: string, system: string) => (deps.count ?? count)(prompt, system, controller.signal);
    const generateText = (prompt: string, system: string, max: number) => (deps.generate ?? generate)(prompt, system, max, controller.signal);
    let claimed = false;
    try {
      await deps.upsertUser(userId);
      const note = typeof (database.note as any).findFirst === "function"
        ? await database.note.findFirst({ where: { id: syncIdWhere(input.noteID) }, select: { userId: true, deletedAt: true } })
        : await database.note.findUnique({ where: { id: input.noteID.toLowerCase() }, select: { userId: true, deletedAt: true } });
      const deleted = await database.hardDeleteTombstone.findFirst({ where: { userId, entityType: "note", entityId: syncIdWhere(input.noteID) }, select: { id: true } });
      if (deleted || (note && (note.userId !== userId || note.deletedAt))) { replies.delete(key); res.status(404).json({ error: "NOTE_UNAVAILABLE" }); return; }
      for (const [id, reply] of replies) if (reply.expires <= Date.now()) replies.delete(id);
      const cached = replies.get(key);
      if (cached && cached.fingerprint === fingerprint) { res.json(cached.body); return; }
      const existing = await database.noteChatRequest.findUnique({ where: { userId_requestId: { userId, requestId: input.requestID } } });
      if (existing) {
        // Provider work has a 150s total deadline. After 5 minutes a running
        // receipt is from an interrupted process and may be claimed again.
        const expired = existing.status === "running" && existing.updatedAt.getTime() < Date.now() - 300_000;
        if (existing.fingerprint !== fingerprint || (!["failed", "completed"].includes(existing.status) && !expired) || existing.attempts >= 3) {
          res.status(409).json({ error: "REQUEST_ALREADY_DISPATCHED" }); return;
        }
        const retry = await database.noteChatRequest.updateMany({ where: { userId, requestId: input.requestID, status: existing.status, attempts: existing.attempts, updatedAt: existing.updatedAt },
          data: { status: "running", attempts: { increment: 1 } } });
        if (!retry.count) { res.status(409).json({ error: "REQUEST_IN_PROGRESS" }); return; }
      } else {
        await database.noteChatRequest.create({ data: { userId, requestId: input.requestID, conversationId: input.conversationID, fingerprint, status: "running" } });
      }
      claimed = true;
      const creditState = await deps.credits(userId, feature);
      if (!creditState.allowed && !existing?.creditCost) {
        await database.noteChatRequest.delete({ where: { userId_requestId: { userId, requestId: input.requestID } } });
        claimed = false; res.status(402).json({ error: "Insufficient credits", ...creditState }); return;
      }
      const result = await withAIUsage({ userId, requestId: input.requestID, feature: "note_chat", skillId: input.skillID,
        noteChars: input.currentNote.length, historyChars: JSON.stringify(input.recentConversation).length }, async () => {
        const policy = { ...defaultContextPolicy };
        // Rollout tuning stays server-side and cannot exceed the tested hard cap.
        const budget = Number(process.env.NOTE_CHAT_INPUT_BUDGET);
        if (Number.isInteger(budget) && budget >= 16000 && budget <= 32000) {
          policy.budget = budget; policy.trigger = Math.floor(budget * 0.75);
        }
        const prepared = await prepareNoteContext(input, { count: countTokens,
          summarize: (prompt, system, max) => withAIUsage({ phase: "summary" }, () => generateText(prompt, system, max)) }, policy);
        // Receipt and credit debit commit together. A retry of this message never
        // debits again, even after a provider timeout or process restart.
        await database.$transaction(async tx => {
          const receipt = await tx.noteChatRequest.findUniqueOrThrow({ where: { userId_requestId: { userId, requestId: input.requestID } } });
          if (receipt.creditCost || creditState.tier === "pro") return;
          const debit = await tx.userCredits.updateMany({ where: { userId, balance: { gte: creditState.cost } }, data: { balance: { decrement: creditState.cost } } });
          if (!debit.count) throw new Error("INSUFFICIENT_CREDITS");
          await tx.noteChatRequest.update({ where: { userId_requestId: { userId, requestId: input.requestID } }, data: { creditCost: creditState.cost } });
        });
        // A long-note rewrite may need an answer as long as its source. Do not
        // impose an 8k output ceiling on all of the supported 64k/128k inputs.
        const outputBudget = Math.min(65536, Math.max(8192, prepared.after + 2048));
        const content = await withAIUsage({ phase: "answer", inputTokensBefore: prepared.before, inputTokensAfter: prepared.after },
          () => generateText(prepared.prompt, prepared.system, outputBudget));
        return { content, checkpoint: prepared.checkpoint ?? null };
      });
      await database.noteChatRequest.update({ where: { userId_requestId: { userId, requestId: input.requestID } }, data: { status: "completed" } });
      if (replies.size >= 50) replies.delete(replies.keys().next().value!);
      const expires = Date.now() + 10 * 60_000;
      replies.set(key, { expires, fingerprint, body: result });
      // Expire data even if this process receives no more requests.
      setTimeout(() => { if (replies.get(key)?.expires === expires) replies.delete(key); }, 10 * 60_000).unref();
      res.json(result);
    } catch (error) {
      if (claimed) await database.noteChatRequest.updateMany({ where: { userId, requestId: input.requestID, status: "running" }, data: { status: "failed" } }).catch(() => {});
      const code = error instanceof ContextTooLarge ? 413 : error instanceof Error && error.message === "INSUFFICIENT_CREDITS" ? 402 : 503;
      res.status(code).json({ error: code === 413 ? "CONTEXT_TOO_LARGE" : code === 402 ? "Insufficient credits" : "NOTE_CHAT_UNAVAILABLE" });
    } finally { clearTimeout(deadline); }
  });
}
