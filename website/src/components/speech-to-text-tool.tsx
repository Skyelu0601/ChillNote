"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, CornerDownLeft, Download, Mic, Square, Trash2 } from "lucide-react";

type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

type SpeechRecognitionErrorEventLike = {
  error: string;
};

type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

const DRAFT_STORAGE_KEY = "chillscript_stt_draft_v1";

const LANGUAGES = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "zh-CN", label: "中文 (普通话)" },
  { code: "es-ES", label: "Español" },
  { code: "fr-FR", label: "Français" },
  { code: "de-DE", label: "Deutsch" },
  { code: "ja-JP", label: "日本語" },
  { code: "ko-KR", label: "한국어" },
  { code: "pt-BR", label: "Português" },
  { code: "it-IT", label: "Italiano" },
] as const;

function track(event: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: "speech-to-text", ...extra });
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function countSpokenWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjkChars = (trimmed.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) || []).length;
  const withoutCjk = trimmed.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g, " ");
  const latinWords = withoutCjk.trim() ? withoutCjk.trim().split(/\s+/).filter(Boolean).length : 0;
  return cjkChars + latinWords;
}

export function SpeechToTextTool() {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<string>("en-US");
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const shouldKeepListeningRef = useRef(false);

  useEffect(() => {
    const w = window as Window & {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) {
      setSupported(false);
    }
    try {
      const saved = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) setTranscript(saved);
    } catch {
      /* ignore */
    }
    setDraftHydrated(true);

    return () => {
      shouldKeepListeningRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    if (!draftHydrated) return;
    try {
      if (transcript.trim()) {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, transcript);
      } else {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      /* ignore */
    }
  }, [transcript, draftHydrated]);

  useEffect(() => {
    if (!listening) return;
    const id = setInterval(() => setElapsedSec(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [listening]);

  const combinedText = useMemo(() => {
    const base = transcript.trim();
    const live = interim.trim();
    if (!base) return live;
    if (!live) return base;
    return `${base} ${live}`;
  }, [transcript, interim]);

  const wordCount = useMemo(() => countSpokenWords(combinedText), [combinedText]);
  const charCount = combinedText.length;

  function startListening() {
    setError("");
    const w = window as Window & {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setSupported(false);
      setError("Live browser speech recognition isn't supported here. Try Chrome, Safari, or Edge—or record in the ChillScript App.");
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;

    rec.onresult = event => {
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res[0]?.transcript || "";
        if (res.isFinal) {
          finalChunk += piece;
        } else {
          interimChunk += piece;
        }
      }
      if (finalChunk.trim()) {
        setTranscript(prev => {
          if (!prev.trim()) return finalChunk.trim();
          const separator = /\n\s*$/.test(prev) ? "" : " ";
          return `${prev.replace(/[ \t]+$/, "")}${separator}${finalChunk.trim()}`;
        });
      }
      setInterim(interimChunk);
    };

    rec.onerror = event => {
      if (event.error === "no-speech") {
        // Keep listening quietly during natural pauses
        return;
      }
      shouldKeepListeningRef.current = false;
      setListening(false);
      setInterim("");
      try {
        rec.stop();
      } catch {
        /* ignore */
      }

      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setError("Microphone access was blocked. Allow microphone permission in your browser settings and try again.");
      } else if (event.error === "audio-capture") {
        setError("No microphone was detected. Connect a microphone, check your system audio input, and try again.");
      } else if (event.error === "network") {
        setError(
          "Your browser's speech service couldn't connect (common when offline or in privacy browsers like Brave). Try Chrome or Safari, or record offline inside the ChillScript App."
        );
      } else if (event.error !== "aborted") {
        setError(`Speech recognition paused (${event.error}). Click Start speaking to resume.`);
      }
    };

    rec.onend = () => {
      setInterim("");
      if (shouldKeepListeningRef.current) {
        try {
          rec.start();
          return;
        } catch {
          shouldKeepListeningRef.current = false;
        }
      }
      setListening(false);
    };

    recognitionRef.current = rec;
    shouldKeepListeningRef.current = true;
    try {
      rec.start();
      setListening(true);
      track("free_tool_transcript_started", { lang });
    } catch {
      shouldKeepListeningRef.current = false;
      setListening(false);
      setError("Could not start microphone capture. Refresh the page and try again.");
    }
  }

  function stopListening() {
    shouldKeepListeningRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      /* ignore */
    }
    setListening(false);
    setInterim("");
  }

  function toggleListening() {
    if (listening) {
      stopListening();
    } else {
      startListening();
    }
  }

  function insertNewParagraph() {
    setTranscript(prev => {
      const cleaned = prev.replace(/[ \t]+$/, "");
      if (!cleaned) return "";
      if (cleaned.endsWith("\n\n")) return cleaned;
      if (cleaned.endsWith("\n")) return `${cleaned}\n`;
      return `${cleaned}\n\n`;
    });
  }

  async function copyText() {
    if (!combinedText) return;
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopied(true);
      track("free_tool_result_copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }

  function downloadFile(ext: "txt" | "md") {
    if (!combinedText) return;
    const content =
      ext === "md"
        ? `# Voice Note\n- **Language:** ${lang}\n- **Words:** ${wordCount}\n\n${combinedText}\n`
        : `${combinedText}\n`;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `speech-to-text.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    track("free_tool_exported", { format: ext });
  }

  return (
    <section className="tool-workspace" aria-label="Speech to text workspace">
      <div className="tool-form">
        <div className="stt-controls-row">
          <button
            type="button"
            className={`stt-mic-btn${listening ? " recording" : ""}`}
            onClick={toggleListening}
            disabled={!supported}
          >
            {listening ? <Square size={15} aria-hidden /> : <Mic size={16} aria-hidden />}
            <span>{listening ? "Stop dictating" : "Start speaking"}</span>
          </button>

          <label className="stt-lang-wrap">
            <span className="stt-lang-label">Language</span>
            <select
              value={lang}
              disabled={listening}
              onChange={e => setLang(e.target.value)}
              aria-label="Dictation language"
            >
              {LANGUAGES.map(item => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <div className="stt-live-stats" role="status">
            {listening && <span className="stt-live-dot" aria-hidden />}
            <span>{formatClock(elapsedSec)}</span>
            <span aria-hidden>·</span>
            <span>{wordCount.toLocaleString("en-US")} words</span>
            {charCount > 0 && (
              <>
                <span aria-hidden>·</span>
                <span>{charCount.toLocaleString("en-US")} chars</span>
              </>
            )}
          </div>
        </div>

        {!supported && (
          <p className="tool-error" style={{ margin: "14px 0 0" }}>
            Your current browser doesn&apos;t support live Web Speech dictation. Open this page in Chrome, Safari, or Edge—or record offline voice notes inside the ChillScript iOS &amp; Android App.
          </p>
        )}

        {error && (
          <p className="tool-error" role="alert" style={{ margin: "14px 0 0" }}>
            {error}
          </p>
        )}
      </div>

      <div className="tool-results">
        <textarea
          className="stt-textarea"
          value={transcript}
          onChange={e => setTranscript(e.target.value)}
          placeholder="Click “Start speaking” and talk naturally—your words appear here in real time. You can also edit or type directly."
          rows={9}
          aria-label="Dictated text"
        />

        {interim && (
          <p className="stt-interim" aria-live="polite">
            Listening: <em>{interim}</em>
          </p>
        )}

        <div className="stt-footer-bar">
          <div className="tool-actions-bar">
            <button
              type="button"
              className="tool-pill-btn primary"
              onClick={() => void copyText()}
              disabled={!combinedText}
            >
              <Copy size={14} aria-hidden />
              <span>{copied ? "Copied ✓" : "Copy text"}</span>
            </button>
            <button
              type="button"
              className="tool-pill-btn"
              onClick={insertNewParagraph}
              disabled={!transcript.trim()}
              title="Insert paragraph break"
            >
              <CornerDownLeft size={14} aria-hidden />
              <span>New paragraph</span>
            </button>
            <button
              type="button"
              className="tool-pill-btn"
              onClick={() => downloadFile("txt")}
              disabled={!combinedText}
            >
              <Download size={14} aria-hidden />
              <span>.txt</span>
            </button>
            <button
              type="button"
              className="tool-pill-btn"
              onClick={() => downloadFile("md")}
              disabled={!combinedText}
            >
              <Download size={14} aria-hidden />
              <span>.md</span>
            </button>
            <button
              type="button"
              className="tool-pill-btn"
              onClick={() => {
                setTranscript("");
                setInterim("");
                setElapsedSec(0);
                try {
                  window.localStorage.removeItem(DRAFT_STORAGE_KEY);
                } catch {
                  /* ignore */
                }
              }}
              disabled={!combinedText}
            >
              <Trash2 size={14} aria-hidden />
              <span>Clear</span>
            </button>
          </div>
          <p className="tool-caption" style={{ margin: 0 }}>
            Auto-saved locally in your browser · Free · No sign-up
          </p>
        </div>
      </div>
    </section>
  );
}
