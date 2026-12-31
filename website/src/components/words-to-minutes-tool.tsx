"use client";

import { useMemo, useState } from "react";
import { Clock, FileText, Hash, Sparkles } from "lucide-react";

const WORD_PRESETS = [150, 300, 500, 1000, 1500, 3000, 5000] as const;

const TARGET_PRESETS = [
  { label: "30s Reel", words: 80 },
  { label: "60s TikTok", words: 165 },
  { label: "5m YouTube", words: 675 },
  { label: "10m Video", words: 1350 },
] as const;

const PACES = [
  { id: "slow", label: "Slow / Keynote", wpm: 110, hint: "Deliberate speeches & teaching" },
  { id: "average", label: "Conversational", wpm: 135, hint: "YouTube videos & podcasts" },
  { id: "fast", label: "Fast / Short-Form", wpm: 165, hint: "TikTok, Reels & YouTube Shorts" },
] as const;

function countSpokenWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjkChars = (trimmed.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) || []).length;
  const withoutCjk = trimmed.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g, " ");
  const latinWords = withoutCjk.trim() ? withoutCjk.trim().split(/\s+/).filter(Boolean).length : 0;
  return cjkChars + latinWords;
}

function formatDuration(words: number, wpm: number): string {
  if (words <= 0 || wpm <= 0) return "0s";
  const totalSec = Math.round((words / wpm) * 60);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  if (mins > 0) return secs > 0 ? `${mins}m ${String(secs).padStart(2, "0")}s` : `${mins} min`;
  return `${secs}s`;
}

export function WordsToMinutesTool() {
  const [mode, setMode] = useState<"count" | "script">("count");
  const [manualWords, setManualWords] = useState<string>("500");
  const [scriptText, setScriptText] = useState<string>("");
  const [customWpm, setCustomWpm] = useState<number>(135);

  const scriptMetrics = useMemo(() => {
    const trimmed = scriptText.trim();
    if (!trimmed) {
      return { words: 0, chars: 0, hookWords: 0, sentences: 0, longSentences: 0 };
    }
    const words = countSpokenWords(trimmed);
    const sentences = trimmed
      .split(/[.!?。！？]+/)
      .map(s => s.trim())
      .filter(Boolean);
    const firstSentence = sentences[0] || trimmed;
    const hookWords = countSpokenWords(firstSentence);
    const longSentences = sentences.filter(s => countSpokenWords(s) > 22).length;
    return {
      words,
      chars: trimmed.length,
      hookWords,
      sentences: sentences.length,
      longSentences,
    };
  }, [scriptText]);

  const activeWords = useMemo(() => {
    if (mode === "script") return scriptMetrics.words;
    const parsed = parseInt(manualWords.replace(/[^0-9]/g, ""), 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 500_000) : 0;
  }, [mode, manualWords, scriptMetrics.words]);

  return (
    <section className="tool-workspace" aria-label="Words to minutes calculator">
      <div className="tool-form">
        <div className="wtm-mode-bar" role="tablist" aria-label="Calculator input mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "count"}
            className={`dir-tab${mode === "count" ? " active" : ""}`}
            onClick={() => setMode("count")}
          >
            <Hash size={14} aria-hidden />
            <span>Word count</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "script"}
            className={`dir-tab${mode === "script" ? " active" : ""}`}
            onClick={() => setMode("script")}
          >
            <FileText size={14} aria-hidden />
            <span>Paste script</span>
          </button>
        </div>

        {mode === "count" ? (
          <div className="wtm-count-input-wrap">
            <label htmlFor="wtm-words-input" className="wtm-field-label">
              Number of words
            </label>
            <input
              id="wtm-words-input"
              type="number"
              min={0}
              max={500000}
              value={manualWords}
              onChange={e => setManualWords(e.target.value)}
              className="wtm-number-input"
              placeholder="e.g. 500"
            />
            <div className="wtm-presets">
              {WORD_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  className={`dir-show-chip${activeWords === preset ? " active" : ""}`}
                  onClick={() => setManualWords(String(preset))}
                >
                  {preset.toLocaleString("en-US")} words
                </button>
              ))}
            </div>
            <div className="wtm-target-row">
              <span className="wtm-target-label">Target length:</span>
              {TARGET_PRESETS.map(target => (
                <button
                  key={target.label}
                  type="button"
                  className="tool-sample-trigger"
                  onClick={() => setManualWords(String(target.words))}
                >
                  <span>{target.label}</span>
                  <small>~{target.words.toLocaleString("en-US")}w</small>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="wtm-script-wrap">
            <textarea
              className="stt-textarea"
              value={scriptText}
              onChange={e => setScriptText(e.target.value)}
              placeholder="Paste your TikTok, YouTube, podcast, or presentation script here…"
              rows={7}
              aria-label="Script text"
            />
            <div className="wtm-script-meta">
              <span>
                <strong>{scriptMetrics.words.toLocaleString("en-US")}</strong> words ·{" "}
                {scriptMetrics.chars.toLocaleString("en-US")} chars
              </span>
              {scriptMetrics.words > 0 && (
                <div className="wtm-badges-row">
                  <span className="wtm-hook-badge">
                    <Sparkles size={12} aria-hidden />
                    Opening hook: {scriptMetrics.hookWords} words{" "}
                    {scriptMetrics.hookWords <= 14 ? "(punchy 3s hook ✓)" : "(trim to ≤14w for 3s hook)"}
                  </span>
                  {scriptMetrics.longSentences > 0 && (
                    <span className="wtm-breath-badge">
                      {scriptMetrics.longSentences}{" "}
                      {scriptMetrics.longSentences === 1 ? "sentence" : "sentences"} &gt;22 words (consider splitting for easier delivery)
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="tool-results">
        <div className="wtm-cards-grid">
          {PACES.map(pace => (
            <div
              key={pace.id}
              className={`wtm-result-card${pace.id === "average" ? " featured" : ""}`}
            >
              <span className="wtm-pace-label">{pace.label}</span>
              <strong className="wtm-time-value">{formatDuration(activeWords, pace.wpm)}</strong>
              <span className="wtm-pace-meta">
                {pace.wpm} WPM · {pace.hint}
              </span>
            </div>
          ))}
        </div>

        <div className="wtm-slider-box">
          <div className="wtm-slider-head">
            <label htmlFor="wtm-custom-wpm">
              <Clock size={14} aria-hidden />
              <span>Custom speed: <strong>{customWpm} WPM</strong></span>
            </label>
            <strong className="wtm-custom-time">{formatDuration(activeWords, customWpm)}</strong>
          </div>
          <input
            id="wtm-custom-wpm"
            type="range"
            min={80}
            max={240}
            step={5}
            value={customWpm}
            onChange={e => setCustomWpm(Number(e.target.value))}
            className="wtm-range"
          />
          <div className="wtm-range-labels">
            <span>80 (slow)</span>
            <span>135 (average)</span>
            <span>240 (rapid)</span>
          </div>
        </div>
      </div>
    </section>
  );
}
