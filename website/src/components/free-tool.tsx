"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Clock, Copy, Download, Search, Sparkles, X } from "lucide-react";
import { AppleSymbol, GooglePlaySymbol } from "./store-symbols";
import { DesktopQRStrip } from "./desktop-qr-strip";
import { sampleTranscripts, toolCopy as c, type Tool } from "@/lib/free-tools-copy";
import { storeLinks } from "@/lib/links";

type Job = {
  id?: string;
  status?: string;
  transcript?: string;
  title?: string;
  author?: string;
  durationSec?: number;
  error?: string;
};

type ParsedParagraph = {
  timestamp?: string;
  seconds?: number;
  text: string;
};

function track(event: string, slug: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: slug, ...extra });
}

function storeURL(platform: "appStore" | "googlePlay", slug: string) {
  const url = new URL(storeLinks[platform]);
  if (platform === "googlePlay") {
    url.searchParams.set(
      "referrer",
      new URLSearchParams({
        utm_source: "website",
        utm_medium: "free_tool",
        utm_campaign: slug,
      }).toString()
    );
  } else {
    url.searchParams.set("ct", `free_tool_${slug}`);
    url.searchParams.set("mt", "8");
  }
  return url.toString();
}

function parseTimestampToSeconds(ts: string): number {
  const parts = ts.split(":").map(Number);
  if (parts.some(n => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function formatSrtTime(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const hrs = String(Math.floor(clamped / 3600)).padStart(2, "0");
  const mins = String(Math.floor((clamped % 3600) / 60)).padStart(2, "0");
  const secs = String(clamped % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs},000`;
}

function formatAudioDuration(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null;
  if (sec < 60) return `${Math.round(sec)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${hrs}h ${m}m` : `${hrs}h`;
  }
  return rem > 0 && mins < 10 ? `${mins}m ${String(rem).padStart(2, "0")}s` : `${mins}m`;
}

function parseTranscriptParagraphs(raw: string): ParsedParagraph[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const nonEmptyLines = normalized
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);
  const tsLineRegex = /^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?(?:\s*[-–—:]\s*|\s+)([\s\S]+)$/;
  const timestampedLineCount = nonEmptyLines.filter(l => tsLineRegex.test(l)).length;

  const chunks =
    timestampedLineCount >= 2 && timestampedLineCount >= nonEmptyLines.length * 0.5
      ? nonEmptyLines
      : normalized
          .split(/\n{2,}/)
          .map(block => block.trim())
          .filter(Boolean);

  return chunks.map(chunk => {
    const match = chunk.match(tsLineRegex);
    if (match?.[1] && match?.[2]) {
      return {
        timestamp: match[1],
        seconds: parseTimestampToSeconds(match[1]),
        text: match[2].trim(),
      };
    }
    return { text: chunk };
  });
}

function buildSrtContent(paragraphs: ParsedParagraph[], totalDurationSec?: number): string {
  const timed = paragraphs.filter(p => p.timestamp !== undefined && p.seconds !== undefined);
  return timed
    .map((item, idx) => {
      const start = item.seconds ?? 0;
      const nextStart = timed[idx + 1]?.seconds;
      const end =
        nextStart && nextStart > start
          ? nextStart
          : totalDurationSec && totalDurationSec > start
            ? totalDurationSec
            : start + Math.max(4, Math.min(20, Math.ceil(item.text.split(/\s+/).length / 2.5)));
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${item.text}`;
    })
    .join("\n\n");
}

function renderHighlightedText(text: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark key={idx} className="tool-highlight">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function isValidHttpURL(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function extractSubmittedURL(raw: string): string {
  const trimmed = raw.trim();
  const embedded = trimmed.match(/https?:\/\/[^\s<>"'`]+/i);
  if (embedded?.[0]) {
    const cleaned = embedded[0].replace(/[),.;!?]+$/, "");
    return cleaned.replace(/^http:\/\//i, "https://");
  }
  const bare = trimmed.match(
    /(?:www\.)?(?:youtube\.com|youtu\.be|m\.youtube\.com|music\.youtube\.com|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|m\.tiktok\.com|instagram\.com|podcasts\.apple\.com|open\.spotify\.com|spotify\.link|spoti\.fi|pca\.st|overcast\.fm)\/[^\s<>"'`]+/i
  );
  if (bare?.[0]) {
    return `https://${bare[0].replace(/[),.;!?]+$/, "")}`;
  }
  return trimmed;
}

export function ToolDownload({
  slug,
  source,
  title,
  body,
}: {
  slug: string;
  source?: string;
  title?: string;
  body?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="transcript-hub-closing" aria-label={title || c.ctaTitle}>
      <h2>{title || c.ctaTitle}</h2>
      <p>{body || c.ctaBody}</p>
      <div className="apple-cta-row">
        <a
          className="pill-primary"
          aria-label={c.ios}
          href={storeURL("appStore", slug)}
          onClick={() => track("free_tool_download_clicked", slug, { platform: "ios" })}
        >
          <AppleSymbol />
          <span>{c.appStoreLabel}</span>
        </a>
        <a
          className="pill-secondary"
          aria-label={c.android}
          href={storeURL("googlePlay", slug)}
          onClick={() => track("free_tool_download_clicked", slug, { platform: "android" })}
        >
          <GooglePlaySymbol />
          <span>{c.googlePlayLabel}</span>
        </a>
      </div>
      <div className="transcript-closing-meta">
        {source && (
          <>
            <button
              type="button"
              className="transcript-copy-link"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(source);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  /* ignore */
                }
              }}
            >
              <Copy size={12} aria-hidden />
              <span>{copied ? `${c.copied} ✓` : c.copySource}</span>
            </button>
            <span aria-hidden>·</span>
          </>
        )}
        <span>7-day free trial · Cancel anytime</span>
      </div>
      <DesktopQRStrip />
    </section>
  );
}

export function FreeTool({ tool }: { tool: Tool }) {
  const [url, setURL] = useState("");
  const [source, setSource] = useState("");
  const [job, setJob] = useState<Job>({});
  const [isSample, setIsSample] = useState(false);
  const [pending, setPending] = useState(false);
  const [pendingSec, setPendingSec] = useState(0);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [showCopyNudge, setShowCopyNudge] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showTimestamps, setShowTimestamps] = useState(true);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    track("free_tool_viewed", tool.slug);
    try {
      const prefill = new URLSearchParams(window.location.search).get("url");
      if (prefill?.trim()) {
        setURL(prefill.trim().slice(0, 2048));
      }
    } catch {
      /* ignore */
    }
    return () => controller.current?.abort();
  }, [tool.slug]);

  useEffect(() => {
    if (!pending) {
      setPendingSec(0);
      return;
    }
    const id = setInterval(() => setPendingSec(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [pending]);

  const errorText = (code: string) => c.errors[code as keyof typeof c.errors] || c.errors.unavailable;

  async function request(path: string, signal: AbortSignal, body?: object): Promise<Job> {
    const response = await fetch(`/api/free-tools/jobs${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store",
    });
    const data = (await response.json()) as Job;
    if (!response.ok) throw new Error(data.error || "unavailable");
    return data;
  }

  async function poll(id: string, signal: AbortSignal) {
    const deadline = Date.now() + 10 * 60_000;
    while (!signal.aborted) {
      const data = await request(`/${id}`, signal);
      setJob({ ...data, id });
      if (data.error) throw new Error(data.error);
      if (data.status === "ready") return;
      if (Date.now() > deadline) throw new Error("timeout");
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          signal.removeEventListener("abort", abort);
          resolve();
        };
        const timer = setTimeout(done, 2500);
        const abort = () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        };
        signal.addEventListener("abort", abort, { once: true });
      });
    }
  }

  function cancelPending() {
    controller.current?.abort();
    controller.current = null;
    setPending(false);
    setPendingSec(0);
  }

  async function run() {
    const normalizedUrl = extractSubmittedURL(url);
    if (!isValidHttpURL(normalizedUrl)) {
      setError(errorText("invalid_url"));
      setErrorCode("invalid_url");
      track("free_tool_failed", tool.slug, { reason: "invalid_url" });
      return;
    }

    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setError("");
    setErrorCode("");
    setCopyStatus("");
    setShowCopyNudge(false);
    setSearchQuery("");
    setIsSample(false);
    setPending(true);
    try {
      if (normalizedUrl !== url) setURL(normalizedUrl);
      setJob({});
      setSource(normalizedUrl);
      track("free_tool_transcript_started", tool.slug);
      const data = await request("", ac.signal, { url: normalizedUrl });
      if (!data.id) throw new Error("unavailable");
      await poll(data.id, ac.signal);
      track("free_tool_transcript_completed", tool.slug);
    } catch (err) {
      if (!ac.signal.aborted) {
        const code = err instanceof Error ? err.message : "unavailable";
        const normalizedCode = code in c.errors ? code : "unavailable";
        setError(errorText(normalizedCode));
        setErrorCode(normalizedCode);
        track("free_tool_failed", tool.slug, { reason: normalizedCode });
      }
    } finally {
      if (!ac.signal.aborted) setPending(false);
    }
  }

  function loadSample() {
    controller.current?.abort();
    setPending(false);
    setError("");
    setErrorCode("");
    setCopyStatus("");
    setShowCopyNudge(false);
    setSearchQuery("");
    setShowTimestamps(true);
    const sample = sampleTranscripts[tool.category];
    setIsSample(true);
    setSource(sample.sourceUrl);
    setJob({
      status: "ready",
      title: sample.title,
      author: sample.author,
      durationSec: sample.durationSec,
      transcript: sample.transcript,
    });
    track("free_tool_sample_loaded", tool.slug);
  }

  function clearWorkspace() {
    setJob({});
    setIsSample(false);
    setSource("");
    setSearchQuery("");
    setCopyStatus("");
    setShowCopyNudge(false);
    setError("");
    setErrorCode("");
  }

  const paragraphs = useMemo(
    () => (job.transcript ? parseTranscriptParagraphs(job.transcript) : []),
    [job.transcript]
  );

  const hasTimestamps = useMemo(
    () => paragraphs.some(p => Boolean(p.timestamp)),
    [paragraphs]
  );

  const wordCount = useMemo(() => {
    if (!paragraphs.length) return 0;
    return paragraphs
      .map(p => p.text)
      .join(" ")
      .split(/\s+/)
      .filter(Boolean).length;
  }, [paragraphs]);

  const readingMinutes = Math.max(1, Math.ceil(wordCount / 220));
  const formattedAudioDuration = formatAudioDuration(job.durationSec);

  const visibleParagraphs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return paragraphs;
    return paragraphs.filter(
      p => p.text.toLowerCase().includes(q) || (p.timestamp && p.timestamp.includes(q))
    );
  }, [paragraphs, searchQuery]);

  function buildExportText(includeTimestamps: boolean): string {
    return paragraphs
      .map(p => (includeTimestamps && p.timestamp ? `[${p.timestamp}] ${p.text}` : p.text))
      .join("\n\n");
  }

  async function copyCurrentText() {
    const textToCopy = buildExportText(hasTimestamps && showTimestamps);
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopyStatus(c.copied);
      setShowCopyNudge(true);
      track("free_tool_result_copied", tool.slug);
    } catch {
      setCopyStatus(c.copyFailed);
    }
  }

  function downloadFile(format: "txt" | "md" | "srt") {
    const baseSlug =
      (job.title || tool.slug)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) || "transcript";

    let content = "";
    let mime = "text/plain;charset=utf-8";
    if (format === "txt") {
      content = buildExportText(hasTimestamps && showTimestamps);
    } else if (format === "md") {
      const headerLines = [
        `# ${job.title || tool.title}`,
        job.author ? `- **Creator:** ${job.author}` : "",
        source ? `- **Source:** ${source}` : "",
        `- **Words:** ${wordCount.toLocaleString("en-US")} (${readingMinutes} ${c.minReadUnit})`,
        "",
        "## Transcript",
        "",
      ].filter((line, idx, arr) => line !== "" || arr[idx - 1] !== "");
      content = `${headerLines.join("\n")}\n${buildExportText(hasTimestamps && showTimestamps)}\n`;
      mime = "text/markdown;charset=utf-8";
    } else {
      content = buildSrtContent(paragraphs, job.durationSec);
      mime = "application/x-subrip;charset=utf-8";
    }

    const blob = new Blob([content], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `${baseSlug}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
    setCopyStatus(`${c.exportedStatus} .${format}`);
    track("free_tool_exported", tool.slug, { format });
  }

  return (
    <>
      <section className="tool-workspace" aria-label={tool.name}>
        <form
          onSubmit={e => {
            e.preventDefault();
            void run();
          }}
          className={`tool-form ${!job.transcript && !pending && !error ? "compact" : ""}`}
        >
          <div className="tool-url-row">
            <input
              id="video-url"
              type="text"
              inputMode="url"
              required
              maxLength={2048}
              aria-label={c.inputLabel}
              value={url}
              onChange={e => setURL(e.target.value)}
              placeholder={tool.placeholder}
              disabled={pending}
              autoComplete="off"
            />
            <button className="home-button primary" disabled={pending} type="submit">
              {c.submit}
              <ArrowRight size={16} aria-hidden />
            </button>
          </div>
          <div className="tool-subrow">
            <p className="tool-caption">
              {c.metaLine} · <a href="/privacy">{c.privacyLink}</a>
            </p>
            {!job.transcript && !pending && (
              <button type="button" className="tool-sample-trigger" onClick={loadSample}>
                <Sparkles size={13} aria-hidden />
                <span>{c.trySampleAction}</span>
              </button>
            )}
          </div>
        </form>

        {pending && !job.transcript && (
          <div className="tool-status" role="status">
            <span className="tool-status-label">
              <span className="tool-pulse" aria-hidden />
              <span>
                {c.processing}
                {pendingSec >= 2 ? ` (${pendingSec}s)` : ""}
              </span>
            </span>
            <button type="button" className="tool-cancel-btn" onClick={cancelPending}>
              Cancel
            </button>
          </div>
        )}
        {error && (
          errorCode === "limit" ? (
            <div className="tool-error tool-error-limit" role="alert">
              <p className="tool-error-title">{c.limitCtaTitle}</p>
              <p className="tool-error-body">{c.limitCtaBody}</p>
              <div className="tool-error-actions">
                <a
                  className="pill-primary tool-error-pill"
                  aria-label={c.ios}
                  href={storeURL("appStore", `${tool.slug}_limit`)}
                  onClick={() => track("free_tool_download_clicked", `${tool.slug}_limit`, { platform: "ios" })}
                >
                  <AppleSymbol />
                  <span>{c.appStoreLabel}</span>
                </a>
                <a
                  className="pill-secondary tool-error-pill"
                  aria-label={c.android}
                  href={storeURL("googlePlay", `${tool.slug}_limit`)}
                  onClick={() => track("free_tool_download_clicked", `${tool.slug}_limit`, { platform: "android" })}
                >
                  <GooglePlaySymbol />
                  <span>{c.googlePlayLabel}</span>
                </a>
              </div>
              <DesktopQRStrip compact />
            </div>
          ) : (
            <div className="tool-error" role="alert">
              <p className="tool-error-body">{error}</p>
              {errorCode && errorCode !== "invalid_url" && errorCode !== "invalid_request" && errorCode !== "busy" && errorCode !== "expired" && (
                <div className="tool-error-actions">
                  <a
                    className="pill-primary tool-error-pill"
                    aria-label={c.ios}
                    href={storeURL("appStore", `${tool.slug}_fallback`)}
                    onClick={() => track("free_tool_download_clicked", `${tool.slug}_fallback`, { platform: "ios" })}
                  >
                    <AppleSymbol />
                    <span>{c.appStoreLabel}</span>
                  </a>
                  <a
                    className="pill-secondary tool-error-pill"
                    aria-label={c.android}
                    href={storeURL("googlePlay", `${tool.slug}_fallback`)}
                    onClick={() => track("free_tool_download_clicked", `${tool.slug}_fallback`, { platform: "android" })}
                  >
                    <GooglePlaySymbol />
                    <span>{c.googlePlayLabel}</span>
                  </a>
                </div>
              )}
            </div>
          )
        )}

        {job.transcript && (
          <div className="tool-results">
            <div className="tool-result-meta">
              <div>
                <div className="tool-title-row">
                  <h2>{job.title || c.transcript}</h2>
                  {isSample && (
                    <span className="tool-sample-pill">
                      {c.sampleBadge}
                      <button type="button" onClick={clearWorkspace} aria-label="Clear sample">
                        <X size={12} aria-hidden />
                      </button>
                    </span>
                  )}
                </div>
                <p className="tool-stats-line">
                  {job.author && <strong>{job.author}</strong>}
                  {job.author && " · "}
                  <span>
                    {wordCount.toLocaleString("en-US")} {c.wordsUnit}
                  </span>
                  {" · "}
                  <span>
                    {readingMinutes} {c.minReadUnit}
                  </span>
                  {formattedAudioDuration && (
                    <>
                      {" · "}
                      <span>{formattedAudioDuration}</span>
                    </>
                  )}
                </p>
              </div>

              <div className="tool-actions-bar">
                <button type="button" className="tool-pill-btn primary" onClick={copyCurrentText}>
                  <Copy size={14} aria-hidden />
                  {copyStatus === c.copied ? c.copied : c.copy}
                </button>
                <button
                  type="button"
                  className="tool-pill-btn"
                  onClick={() => downloadFile("txt")}
                  aria-label="Download plain text"
                >
                  <Download size={13} aria-hidden />
                  {c.downloadTxt}
                </button>
                <button
                  type="button"
                  className="tool-pill-btn"
                  onClick={() => downloadFile("md")}
                  aria-label="Download Markdown"
                >
                  <Download size={13} aria-hidden />
                  {c.downloadMd}
                </button>
                {hasTimestamps && (
                  <button
                    type="button"
                    className="tool-pill-btn"
                    onClick={() => downloadFile("srt")}
                    aria-label="Download SRT subtitles"
                  >
                    <Download size={13} aria-hidden />
                    {c.downloadSrt}
                  </button>
                )}
              </div>
            </div>

            {showCopyNudge && (
              <div className="tool-copy-nudge" role="status">
                <p className="tool-copy-nudge-text">
                  <strong>{c.copied} ✓</strong> · {c.postCopyNudge}
                </p>
                <div className="tool-copy-nudge-actions">
                  <a
                    className="tool-copy-nudge-link"
                    href={storeURL("appStore", `${tool.slug}_post_copy`)}
                    onClick={() => track("free_tool_download_clicked", `${tool.slug}_post_copy`, { platform: "ios" })}
                  >
                    <AppleSymbol />
                    <span>{c.appStoreLabel}</span>
                  </a>
                  <a
                    className="tool-copy-nudge-link"
                    href={storeURL("googlePlay", `${tool.slug}_post_copy`)}
                    onClick={() => track("free_tool_download_clicked", `${tool.slug}_post_copy`, { platform: "android" })}
                  >
                    <GooglePlaySymbol />
                    <span>{c.googlePlayLabel}</span>
                  </a>
                  <button
                    type="button"
                    className="tool-copy-nudge-close"
                    onClick={() => setShowCopyNudge(false)}
                    aria-label="Dismiss tip"
                  >
                    <X size={13} aria-hidden />
                  </button>
                </div>
              </div>
            )}

            <div className="tool-reader-controls">
              <div className="tool-search-box">
                <Search size={14} aria-hidden />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={c.searchPlaceholder}
                  aria-label={c.searchPlaceholder}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="tool-search-clear"
                    onClick={() => setSearchQuery("")}
                    aria-label={c.clearSearch}
                  >
                    <X size={13} aria-hidden />
                  </button>
                )}
              </div>

              {hasTimestamps && (
                <button
                  type="button"
                  aria-pressed={showTimestamps}
                  className={`tool-pill-toggle ${showTimestamps ? "active" : ""}`}
                  onClick={() => setShowTimestamps(v => !v)}
                >
                  <Clock size={13} aria-hidden />
                  {showTimestamps ? c.timestampsOn : c.timestampsOff}
                </button>
              )}
            </div>

            {searchQuery.trim() && (
              <p className="tool-match-count" role="status">
                {visibleParagraphs.length} {c.matchesUnit}
              </p>
            )}

            <div className="tool-output" tabIndex={0}>
              {visibleParagraphs.length === 0 ? (
                <p className="tool-no-matches">{c.noMatches}</p>
              ) : (
                visibleParagraphs.map((para, index) => (
                  <p key={`${para.timestamp || "p"}-${index}`} className="tool-para">
                    {hasTimestamps && showTimestamps && para.timestamp && (
                      <time className="tool-ts">{para.timestamp}</time>
                    )}
                    <span>{renderHighlightedText(para.text, searchQuery)}</span>
                  </p>
                ))
              )}
            </div>

            <p className="tool-caption">
              {copyStatus && copyStatus !== c.copied ? `${copyStatus} · ` : ""}
              {c.disclaimer}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
