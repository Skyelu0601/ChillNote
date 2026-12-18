import test from "node:test";
import assert from "node:assert/strict";
import { Response as FetchResponse } from "node-fetch";
import type { Request, Response } from "express";
import { makeMeteredFetch, withAIUsage } from "./aiUsage.js";
import { legacyContextGuard, LegacyContextTooLarge, prepareLegacyContext } from "./legacyChatContext.js";

const count = async (prompt: string, system: string) => Math.ceil((prompt.length + system.length) / 4);
const note = (n = 20, size = 22000) => ({ currentNote: "Current source with facts that must survive.",
  currentNoteChanged: false, recentConversation: Array.from({ length: n }, (_, i) => ({
    user: `Request ${i}: ` + "u".repeat(size), assistant: `Draft ${i}: ` + "a".repeat(size),
    usesCurrentNoteVersion: true, ...(i === 0 ? { skillID: "rewrite" } : {}), savedDefaults: "Use English"
  })), requestKind: "message", request: "Shorten the latest draft, keep the factual details.", savedDefaults: "English" });

test("both legacy client JSON layouts preserve short conversations byte-for-byte", async () => {
  const input = note(3, 100);
  for (const prompt of [JSON.stringify(input), JSON.stringify(Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b))))]) {
    const result = await prepareLegacyContext(prompt, "system", count);
    assert.equal(result.prompt, prompt); assert.equal(result.system, "system");
    assert.equal(result.inputTokensBefore, result.inputTokensAfter);
  }
});
test("20 huge old exchanges are reduced to a recent complete suffix under 32k", async () => {
  const input = note(), original = JSON.stringify(input);
  const result = await prepareLegacyContext(original, "system", count);
  const sent = JSON.parse(result.prompt);
  assert.ok(result.inputTokensBefore > 200000); assert.ok(result.inputTokensAfter <= 32000);
  assert.equal(sent.currentNote, input.currentNote); assert.equal(sent.request, input.request);
  assert.equal(sent.savedDefaults, input.savedDefaults); assert.equal(sent.currentNoteChanged, false);
  assert.deepEqual(sent.recentConversation, input.recentConversation.slice(-sent.recentConversation.length));
  assert.ok(sent.recentConversation.length > 0 && sent.recentConversation.length < 20);
  assert.equal(JSON.stringify(input), original); assert.match(result.system, /Do not invent missing/);
  assert.equal(result.historyChars, JSON.stringify(input.recentConversation).length);
});
test("an adopted answer references the current source without repeating its text", async () => {
  const input = note(20, 7000); input.currentNote = "source".repeat(1000);
  input.recentConversation.at(-1)!.assistant = input.currentNote;
  const result = await prepareLegacyContext(JSON.stringify(input), "system", count);
  const last = JSON.parse(result.prompt).recentConversation.at(-1);
  assert.equal(last.assistant, ""); assert.equal(last.sameAsCurrentNote, true);
  assert.equal(input.recentConversation.at(-1)!.assistant, input.currentNote);
});
test("source alone selects the long-note tier; history cannot raise the budget", async () => {
  const input = note(20, 1000); input.currentNote = "source".repeat(30000);
  const result = await prepareLegacyContext(JSON.stringify(input), "system", count);
  assert.ok(result.inputTokensAfter <= 64000);
  assert.equal(JSON.parse(result.prompt).currentNote, input.currentNote);
  input.currentNote = "source".repeat(90000);
  await assert.rejects(prepareLegacyContext(JSON.stringify(input), "system", count), LegacyContextTooLarge);
});
test("oversized newest draft is rejected rather than silently lost or escalating on history", async () => {
  const input = note(1, 150000);
  await assert.rejects(prepareLegacyContext(JSON.stringify(input), "system", count), LegacyContextTooLarge);
});
test("standalone text stays intact and is capped without guessing where its source ends", async () => {
  const prompt = "a".repeat(180000);
  assert.equal((await prepareLegacyContext(prompt, "system", count)).prompt, prompt);
  await assert.rejects(prepareLegacyContext("a".repeat(520000), "system", count), LegacyContextTooLarge);
});
test("invalid token counts fail closed", async () => {
  for (const value of [NaN, -1, 1.5, undefined]) {
    await assert.rejects(prepareLegacyContext("hello", "system", async () => value as number), /COUNT_UNAVAILABLE/);
  }
});

function invoke(body: any, counter = count) {
  return new Promise<{ status: number; body: any; passed: boolean; usage?: any }>(resolve => {
    let status = 200;
    const res = { status(code: number) { status = code; return res; }, json(value: any) { resolve({ status, body: value, passed: false }); } };
    const req = { body } as Request;
    withAIUsage({ userId: "legacy-user", requestId: "legacy-request", feature: "chat" }, () => {
      legacyContextGuard(counter)(req, res as Response, () => {
        // This continuation represents the old credit-debit / provider handler.
        const metered = makeMeteredFetch(async () => new FetchResponse(JSON.stringify({ usageMetadata: {
          promptTokenCount: 100, candidatesTokenCount: 10
        } })), async row => { if (row.status === "completed") resolve({ status, body: req.body, passed: true, usage: row }); });
        void metered("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
          { body: "{}" }).then(response => response.json());
      });
    });
  });
}
test("middleware preserves identity and logs before/after size with the reduced provider input", async () => {
  const result = await invoke({ prompt: JSON.stringify(note()), systemPrompt: "system", usageType: "chat" });
  assert.equal(result.passed, true); assert.equal(result.status, 200);
  assert.equal(result.usage.userId, "legacy-user"); assert.equal(result.usage.requestId, "legacy-request");
  assert.equal(result.usage.feature, "chat"); assert.equal(result.usage.phase, "legacy_answer");
  assert.ok(result.usage.inputTokensBefore > result.usage.inputTokensAfter);
  assert.ok(await count(result.body.prompt, result.body.systemPrompt) <= 32000);
  assert.equal(result.body.usageType, "chat");
});
test("count failure and oversize never reach the credit debit or paid generation", async () => {
  const unavailable = await invoke({ prompt: "hello" }, async () => { throw new Error("timeout"); });
  assert.equal(unavailable.status, 503); assert.equal(unavailable.passed, false);
  const oversized = await invoke({ prompt: JSON.stringify(note(1, 150000)) });
  assert.equal(oversized.status, 413); assert.equal(oversized.passed, false);
  assert.equal((await invoke({ prompt: "hello", systemPrompt: {} })).status, 400);
});
test("audio, image and short JSON mode requests retain their contracts", async () => {
  for (const attachment of [{ audioBase64: "synthetic" }, { imageBase64: "synthetic" }]) {
    const body = { prompt: "transcribe", ...attachment };
    const result = await invoke(body, async () => { throw new Error("must not count media"); });
    assert.equal(result.passed, true); assert.deepEqual(result.body, body);
    assert.equal(result.usage.phase, "generateContent");
  }
  const result = await invoke({ prompt: "Return JSON", jsonMode: true });
  assert.equal(result.body.prompt, "Return JSON"); assert.equal(result.body.jsonMode, true);
});
test("dummy media attachments cannot bypass prompt length or MIME validation", async () => {
  const oversized = await invoke({ prompt: "a".repeat(200_001), imageBase64: "AA==" });
  assert.equal(oversized.status, 413); assert.equal(oversized.passed, false);
  const badMime = await invoke({ prompt: "ok", imageBase64: "AA==", imageMimeType: "text/html" });
  assert.equal(badMime.status, 400); assert.equal(badMime.passed, false);
  const nonStringPrompt = await invoke({ prompt: 123, audioBase64: "AA==" });
  assert.equal(nonStringPrompt.status, 400); assert.equal(nonStringPrompt.passed, false);
});
