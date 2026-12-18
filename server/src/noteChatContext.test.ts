import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ContextTooLarge, noteChatSchema, prepareNoteContext, renderContext, type NoteChatInput } from "./noteChatContext.js";

export function inputFixture(turnCount = 0): NoteChatInput {
  return { protocolVersion: 1, noteID: randomUUID(), conversationID: randomUUID(), requestID: randomUUID(),
    currentNote: "Current source", currentNoteChanged: false, noteFingerprint: "hash", systemPrompt: "Follow the latest user request.",
    recentConversation: Array.from({ length: turnCount }, (_, i) => ({ id: randomUUID(), user: `Question ${i}`, assistant: `Draft ${i}`, usesCurrentNoteVersion: true })),
    requestKind: "message", request: "Shorten the second option", savedDefaults: "" };
}
const count = async (text: string, system: string) => Math.ceil((text.length + system.length) / 4);

test("short context preserves latest request and source without a summary call", async () => {
  const input = inputFixture(3);
  const prepared = await prepareNoteContext(input, { count, summarize: async () => { throw new Error("unnecessary summary"); } });
  assert.equal(prepared.prompt, renderContext(input));
  assert.equal(prepared.before, prepared.after);
});
test("compaction covers only old complete turns and keeps six recent turns verbatim", async () => {
  const input = inputFixture(20), calls: any[] = [];
  const prepared = await prepareNoteContext(input, { count, summarize: async prompt => { calls.push(JSON.parse(prompt)); return "Goal: shorten English option 2; preserve supported facts."; } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].olderConversation.length, 14);
  assert.equal(prepared.checkpoint?.coveredThroughID, input.recentConversation[13].id);
  const sent = JSON.parse(prepared.prompt);
  assert.deepEqual(sent.recentConversation, input.recentConversation.slice(-6));
  assert.equal(sent.currentNote, input.currentNote);
  assert.equal(sent.request, input.request);
});
test("rolling compaction merges previous checkpoint; summary failure does not mutate history", async () => {
  const input = inputFixture(20);
  input.checkpoint = { coveredThroughID: randomUUID(), summary: "Earlier preferences", noteFingerprint: "old-note" };
  const original = structuredClone(input);
  await assert.rejects(prepareNoteContext(input, { count, summarize: async prompt => {
    assert.equal(JSON.parse(prompt).previousSummary, "Earlier preferences"); throw new Error("provider timeout");
  } }), /provider timeout/);
  assert.deepEqual(input, original);
});
test("adopted draft appears once, via currentNote, without changing stored answer", () => {
  const input = inputFixture(1); input.recentConversation[0].assistant = input.currentNote;
  const sent = JSON.parse(renderContext(input));
  assert.equal(sent.recentConversation[0].assistant, "");
  assert.equal(sent.recentConversation[0].sameAsCurrentNote, true);
  assert.equal(input.recentConversation[0].assistant, input.currentNote);
});
test("long current source uses larger tier; over-limit source is never truncated", async () => {
  const input = inputFixture(); input.currentNote = "a".repeat(180000);
  const prepared = await prepareNoteContext(input, { count, summarize: async () => "memory" });
  assert.equal(prepared.budget, 64000);
  assert.equal(JSON.parse(prepared.prompt).currentNote.length, 180000);
  input.currentNote = "a".repeat(550000);
  await assert.rejects(prepareNoteContext(input, { count, summarize: async () => "memory" }), ContextTooLarge);
});
test("schema rejects a checkpoint overlapping sent history and duplicate message IDs", () => {
  const input = inputFixture(2);
  input.checkpoint = { coveredThroughID: input.recentConversation[0].id, summary: "memory", noteFingerprint: "hash" };
  assert.equal(noteChatSchema.safeParse(input).success, false);
  input.checkpoint = null; input.recentConversation[1].id = input.recentConversation[0].id;
  assert.equal(noteChatSchema.safeParse(input).success, false);
});
test("long unchanged note does not trigger another summary on every short reply", async () => {
  const input = inputFixture(7);
  input.currentNote = "a".repeat(97000);
  input.checkpoint = { coveredThroughID: randomUUID(), summary: "Earlier goals", noteFingerprint: "hash" };
  const prepared = await prepareNoteContext(input, { count, summarize: async () => { throw new Error("unnecessary repeated summary"); } });
  assert.ok(prepared.before > 24000);
  assert.equal(prepared.after, prepared.before);
  assert.equal(prepared.checkpoint?.summary, "Earlier goals");
});
