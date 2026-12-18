// Synthetic-only acceptance check. Run from a release directory with its existing
// environment. Never pass production note text or print credentials.
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { prepareNoteContext, renderContext } from "../dist/noteChatContext.js";

const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const key = process.env.GEMINI_API_KEY;
assert.ok(key, "Model configuration required");
const system = await readFile(process.argv[2], "utf8");
const calls = [];
async function call(operation, body) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${operation}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90000)
  });
  if (!response.ok) throw new Error(`Provider ${operation} HTTP ${response.status}`);
  return response.json();
}
const contents = (prompt, instruction) => ({ contents: [{ role: "user", parts: [{ text: prompt }] }],
  ...(instruction ? { systemInstruction: { parts: [{ text: instruction }] } } : {}) });
async function count(prompt, instruction) {
  const result = await call("countTokens", { generateContentRequest: { model: `models/${model}`, ...contents(prompt, instruction) } });
  assert.ok(Number.isInteger(result.totalTokens)); return result.totalTokens;
}
async function generate(prompt, instruction, maxOutputTokens = 2048) {
  const result = await call("generateContent", { ...contents(prompt, instruction), generationConfig: { temperature: 0.2, maxOutputTokens } });
  calls.push(result.usageMetadata ?? null);
  assert.equal(result.candidates?.[0]?.finishReason, "STOP");
  return result.candidates[0].content.parts.filter(p => !p.thought).map(p => p.text || "").join("");
}
const source = "Harbor Lab is a fictional community workshop. Its repair session is this Saturday at 10:00. There are 12 places. Tickets cost $15. Visitors bring one broken household item. This is invented test data, not a real business.";
const base = () => ({ protocolVersion: 1, noteID: randomUUID(), conversationID: randomUUID(), requestID: randomUUID(),
  currentNote: source, currentNoteChanged: false, noteFingerprint: "synthetic-v1", recentConversation: [],
  requestKind: "message", request: "Write one short English invitation. Include the time, number of places, and ticket price.", savedDefaults: "", systemPrompt: system });
const results = [];
async function answer(input, name) {
  const prepared = await prepareNoteContext(input, { count, summarize: generate });
  const text = await generate(prepared.prompt, prepared.system);
  results.push({ name, before: prepared.before, after: prepared.after, budget: prepared.budget, hasCheckpoint: !!prepared.checkpoint, answer: text });
  return { prepared, text };
}
const short = await answer(base(), "short-conversation");
assert.match(short.text, /10:00/); assert.match(short.text, /\$15/); assert.match(short.text, /12/);

const long = base();
const old = [
  ["Write two English hooks.", "1. Make room for repair.\n2. Repair one thing. Keep one story."],
  ["Choose option 2 exactly. Keep all drafts in English even when my instructions are Chinese. Never call the session free.", "Selected: Repair one thing. Keep one story. English remains the draft language."],
  ["Use short sentences, supported facts only, and no invented popularity claims.", "Understood. These are the ongoing preferences."]
];
// Deliberately long obsolete discussion tests compaction, not real user content.
const filler = "Archival discussion: clear signposting helps a visitor follow a repair process. This passage changes no event facts, language preference, or selected opening. ".repeat(75);
long.recentConversation = Array.from({ length: 20 }, (_, i) => ({ id: randomUUID(), usesCurrentNoteVersion: true,
  user: old[i]?.[0] ?? `Earlier discussion ${i}. ${filler}`, assistant: old[i]?.[1] ?? "Analysis only. The agreed English opening and event details remain unchanged." }));
long.request = "用已选的第二个开头，把宣传稿改为70个词以内。保留星期六、10:00、12个名额和15美元，不编造数据。";
const compressed = await answer(long, "long-history-selected-option");
assert.ok(compressed.prepared.before > 24000);
assert.ok(compressed.prepared.after < compressed.prepared.before / 2);
assert.equal(compressed.prepared.checkpoint.coveredThroughID, long.recentConversation[13].id);
assert.match(compressed.text, /Repair one thing\.\s*Keep one story\./i);
assert.match(compressed.text, /10:00/); assert.match(compressed.text, /\$15/); assert.match(compressed.text, /12/);
assert.ok(!/[\u4e00-\u9fff]/.test(compressed.text));
assert.ok(compressed.text.split(/\s+/).length <= 70);

const edited = { ...long, requestID: randomUUID(), currentNoteChanged: true, noteFingerprint: "synthetic-v2",
  currentNote: source.replace("10:00", "11:00").replace("12 places", "8 places").replace("$15", "$18"),
  checkpoint: compressed.prepared.checkpoint, recentConversation: [...long.recentConversation.slice(-6), {
    id: randomUUID(), user: long.request, assistant: compressed.text, usesCurrentNoteVersion: false
  }], request: "根据刚修改的当前笔记重写。保持已选开头和稿件语言，包含时间、名额、价格，65词以内。" };
const changed = await answer(edited, "manual-edit-overrides-summary");
assert.match(changed.text, /11:00/); assert.match(changed.text, /\$18/); assert.match(changed.text, /\b8\b/);
assert.doesNotMatch(changed.text, /10:00|\$15/);
assert.ok(!/[\u4e00-\u9fff]/.test(changed.text));
const adopted = { ...edited, currentNote: changed.text, recentConversation: [{ id: randomUUID(), user: "Use this", assistant: changed.text, usesCurrentNoteVersion: true }] };
assert.equal(JSON.parse(renderContext(adopted)).recentConversation[0].sameAsCurrentNote, true);

const fresh = await answer(base(), "cleared-history");
assert.equal(fresh.prepared.checkpoint, undefined);
assert.doesNotMatch(fresh.text, /Repair one thing\.\s*Keep one story\./i);
const report = { model, checkedAt: new Date().toISOString(), data: "synthetic only", results, providerCalls: calls };
await writeFile(process.argv[3], JSON.stringify(report, null, 2));
console.log(JSON.stringify({ model, passed: results.map(r => r.name), before: compressed.prepared.before,
  after: compressed.prepared.after, reduction: 1 - compressed.prepared.after / compressed.prepared.before, generationCalls: calls.length }));
