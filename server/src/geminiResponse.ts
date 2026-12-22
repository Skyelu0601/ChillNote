type GeminiResponsePart = {
  text?: unknown;
  thought?: unknown;
};

type GeminiGenerateContentPayload = {
  candidates?: Array<{
    finishReason?: unknown;
    content?: {
      parts?: GeminiResponsePart[];
    };
  }>;
};

/**
 * Extracts visible text from Gemini `generateContent` responses, skipping model
 * thought parts and joining multi-part text chunks.
 */
export function extractGeminiResponseText(payload: GeminiGenerateContentPayload | null | undefined): string {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part) => Boolean(part) && !part.thought && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
}

export function geminiFinishReason(payload: GeminiGenerateContentPayload | null | undefined): string | undefined {
  const reason = payload?.candidates?.[0]?.finishReason;
  return typeof reason === "string" ? reason : undefined;
}

export function isLikelyMalformedJsonOutput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^(\{|```)/.test(trimmed) || trimmed.includes("\"text\"");
}

export function summarizeEmptyGeminiResponse(payload: GeminiGenerateContentPayload | null | undefined): {
  candidateCount: number;
  partsCount: number;
  thoughtPartsCount: number;
  finishReason: string | undefined;
} {
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  const first = candidates[0];
  const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
  return {
    candidateCount: candidates.length,
    partsCount: parts.length,
    thoughtPartsCount: parts.filter((part) => Boolean(part?.thought)).length,
    finishReason: typeof first?.finishReason === "string" ? first.finishReason : undefined
  };
}
