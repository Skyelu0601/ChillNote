import test from "node:test";
import assert from "node:assert/strict";
import {
  extractGeminiResponseText,
  geminiFinishReason,
  isLikelyMalformedJsonOutput,
  summarizeEmptyGeminiResponse
} from "./geminiResponse.js";

test("extractGeminiResponseText skips thought parts and joins visible text parts", () => {
  const payload = {
    candidates: [
      {
        finishReason: "STOP",
        content: {
          parts: [
            { thought: true, text: "Internal reasoning" },
            { text: "Hook 1\n" },
            { text: "Hook 2" }
          ]
        }
      }
    ]
  };

  assert.equal(extractGeminiResponseText(payload), "Hook 1\nHook 2");
});

test("extractGeminiResponseText returns empty string when only thought or missing parts exist", () => {
  const payload = {
    candidates: [
      {
        finishReason: "MAX_TOKENS",
        content: {
          parts: [{ thought: true, text: "Only reasoning" }]
        }
      }
    ]
  };

  assert.equal(extractGeminiResponseText(payload), "");
  assert.deepEqual(summarizeEmptyGeminiResponse(payload), {
    candidateCount: 1,
    partsCount: 1,
    thoughtPartsCount: 1,
    finishReason: "MAX_TOKENS"
  });
  assert.equal(geminiFinishReason(payload), "MAX_TOKENS");
});

test("isLikelyMalformedJsonOutput rejects truncated JSON while allowing plain-text transcripts", () => {
  assert.equal(isLikelyMalformedJsonOutput("{\"text\": \"cut off"), true);
  assert.equal(isLikelyMalformedJsonOutput("```json\n{\"text\": \"cut off"), true);
  assert.equal(isLikelyMalformedJsonOutput("Here is \"text\" truncated"), true);
  assert.equal(isLikelyMalformedJsonOutput("Plain spoken transcript without JSON wrapper."), false);
  assert.equal(isLikelyMalformedJsonOutput("[applause] Welcome back everyone."), false);
  assert.equal(isLikelyMalformedJsonOutput(""), false);
});
