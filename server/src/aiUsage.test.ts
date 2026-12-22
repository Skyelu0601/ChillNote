import test from "node:test";
import assert from "node:assert/strict";
import { Response } from "node-fetch";
import { estimateUSD, makeMeteredFetch, usageCounts, withAIUsage } from "./aiUsage.js";

test("cost includes cached input and thinking, and unknown usage is never zero", () => {
  const usage = usageCounts({ usageMetadata: { promptTokenCount: 1000000, cachedContentTokenCount: 200000, candidatesTokenCount: 10000, thoughtsTokenCount: 2000 } });
  assert.equal(estimateUSD("gemini-3.1-flash-lite", usage), 0.223);
  assert.ok(Math.abs(estimateUSD("gemini-3.5-flash-lite", usage, undefined, { input: 400000, cached: 100000 })! - 0.276) < 1e-9);
  assert.equal(estimateUSD("unknown-model", usage), null);
  assert.equal(estimateUSD("gemini-3.1-flash-lite", usageCounts({})), null);
  assert.ok(Math.abs(estimateUSD("gemini-3.1-flash-lite", usage, undefined, { input: 400000, cached: 100000 })! - 0.3005) < 1e-9);
});
test("parallel authenticated requests retain separate users; ledger never receives bodies", async () => {
  const rows: any[] = [];
  const transport = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "PRIVATE OUTPUT" }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5 } })));
  const tracked = makeMeteredFetch(transport, async row => { rows.push(row); });
  await Promise.all(["user-a", "user-b"].map(userId => withAIUsage({ userId, feature: "note_chat" }, async () => {
    const response = await tracked("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=SECRET",
      { body: JSON.stringify({ contents: [{ parts: [{ text: "PRIVATE PROMPT" }] }] }) });
    assert.equal((await response.json() as any).candidates[0].content.parts[0].text, "PRIVATE OUTPUT");
  })));
  assert.deepEqual(rows.filter(r => r.status === "completed").map(r => r.userId).sort(), ["user-a", "user-b"]);
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|SECRET|https:/);
  assert.equal(rows.length, 4);
});
test("timeout records unknown tokens; provider errors still have a record", async () => {
  const rows: any[] = [];
  const tracked = makeMeteredFetch((async () => { throw new Error("timeout with private body"); }), async row => rows.push(row));
  await assert.rejects(tracked("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent"));
  assert.equal(rows.at(-1).status, "unknown");
  assert.equal(rows.at(-1).inputTokens, undefined);
  assert.doesNotMatch(JSON.stringify(rows), /private body/);
});
test("legacy note payload sizes are measured without copying content", async () => {
  const rows: any[] = [];
  const tracked = makeMeteredFetch((async () => new Response("{}")), async row => rows.push(row));
  const payload = { currentNote: "private note", recentConversation: [{ user: "private question", assistant: "private answer" }] };
  const response = await tracked("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent", {
    body: JSON.stringify({ contents: [{ parts: [{ text: JSON.stringify(payload) }] }] }) });
  await response.json();
  assert.equal(rows.at(-1).noteChars, payload.currentNote.length);
  assert.equal(rows.at(-1).historyChars, JSON.stringify(payload.recentConversation).length);
  assert.doesNotMatch(JSON.stringify(rows), /private/);
});

test("raw video includes its audio price and missing video modality details remain unknown", async () => {
  for (const details of [undefined, [{ modality: "VIDEO", tokenCount: 600 }, { modality: "AUDIO", tokenCount: 400 }]]) {
    const rows: any[] = [];
    const tracked = makeMeteredFetch(async () => new Response(JSON.stringify({ usageMetadata: {
      promptTokenCount: 1000, candidatesTokenCount: 100, promptTokensDetails: details
    } })), async row => rows.push(row));
    await (await tracked("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
      body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: "video/mp4", data: "private" } }] }] })
    })).json();
    assert.equal(rows.at(-1).estimatedCostUSD, details ? 0.0005 : null);
  }
});

test("leading whitespace in audio mimeType is still detected and JSON parse failures redact legacy keys", async () => {
  const rows: any[] = [];
  const tracked = makeMeteredFetch(async () => new Response(JSON.stringify({
    usageMetadata: {
      promptTokenCount: 1000,
      candidatesTokenCount: 100,
      promptTokensDetails: [{ modality: "AUDIO", tokenCount: 1000 }]
    }
  })), async row => rows.push(row));
  await (await tracked("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
    body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: " audio/mpeg", data: "private" } }] }] })
  })).json();
  assert.equal(rows.at(-1).estimatedCostUSD, 0.00065);

  const badJsonRows: any[] = [];
  const broken = makeMeteredFetch(async () => {
    const res = new Response("not-json");
    res.json = async () => { throw new Error("invalid json response body at https://generativelanguage.googleapis.com/?key=TOPSECRET"); };
    return res;
  }, async row => badJsonRows.push(row));
  const res = await broken("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=TOPSECRET");
  await assert.rejects(
    res.json(),
    (error: any) => error instanceof Error && error.message === "AI_PROVIDER_INVALID_JSON" && !error.message.includes("TOPSECRET")
  );
  assert.equal(badJsonRows.at(-1).status, "unknown");
});
