"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, Mic, Square, Trash2 } from "lucide-react";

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

export function SpeechToTextTool() {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<string>("en-US");
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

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
    return () => {
      shouldKeepListeningRef.current = false;
      recognitionRef.current?.stop();
    };
  }, []);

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

  const wordCount = useMemo(() => {
    const t = combinedText.trim();
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  }, [combinedText]);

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
          const trimmed = prev.trim();
          const addition = finalChunk.trim();
          return trimmed ? `${trimmed} ${addition}` : addition;
        });
      }
      setInterim(interimChunk);
    };

    rec.onerror = event => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        shouldKeepListeningRef.current = false;
        setListening(false);
        setError("Microphone access was blocked. Allow microphone permission in your browser settings and try again.");
      } else if (event.error === "no-speech") {
        // Keep listening quietly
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
          // Fall through to stopped state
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
    recognitionRef.current?.stop();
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
          </div>
        </div>

        {!supported && (
          <p className="tool-error" style={{ margin: "14px 0 0" }}>
            Your current browser doesn&apos;t support live Web Speech dictation. Open this page in Chrome, Safari, or Edge—or record offline voice notes inside the ChillScript iOS &amp; Android App.
          </p>
        )}

        {error && (
          <p className="tool-error" style={{ margin: "14px 0 0" }}>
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
              }}
              disabled={!combinedText}
            >
              <Trash2 size={14} aria-hidden />
              <span>Clear</span>
            </button>
          </div>
          <p className="tool-caption" style={{ margin: 0 }}>
            Runs privately in your browser · Free · No sign-up
          </p>
        </div>
      </div>
    </section>
  );
}
