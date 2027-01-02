"use client";

import { useMemo, useState } from "react";
import { Clock, Copy, Download, Search, X } from "lucide-react";
import { AppleSymbol, GooglePlaySymbol } from "./store-symbols";
import { DesktopQRStrip } from "./desktop-qr-strip";
import { attributedStoreLink } from "@/lib/links";
import type { TranscriptEntry } from "@/lib/transcript-pages";

function track(event: string, slug: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: slug, ...extra });
}

function parseTimestampToSeconds(ts?: string): number {
  if (!ts) return 0;
  const parts = ts
    .trim()
    .split(":")
    .map(p => parseInt(p, 10));
  if (parts.some(n => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function parseDurationHumanToSeconds(dur?: string): number {
  if (!dur) return 0;
  const h = dur.match(/(\d+)\s*h/i);
  const m = dur.match(/(\d+)\s*m/i);
  const hrs = h ? parseInt(h[1], 10) : 0;
  const mins = m ? parseInt(m[1], 10) : 0;
  return hrs * 3600 + mins * 60;
}

function formatRemainingDuration(sec: number): string {
  const totalMin = Math.max(1, Math.round(sec / 60));
  if (totalMin >= 60) {
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  return `${totalMin} min`;
}

function renderHighlighted(text: string, query: string) {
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

export function TranscriptReader({
  entry,
  guest,
}: {
  entry: TranscriptEntry;
  guest?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [exportedMd, setExportedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const summaryOverview = entry.aiSummary?.overview?.trim() || entry.summary?.trim() || "";
  const summaryBullets = entry.aiSummary?.bullets?.filter(b => b.label?.trim() && b.detail?.trim()) || [];
  const hasSummary = Boolean(summaryOverview || summaryBullets.length > 0);

  const speakerList = useMemo(() => {
    const seen: string[] = [];
    for (const seg of entry.previewSegments) {
      const spk = seg.speaker?.trim();
      if (spk && !seen.includes(spk)) seen.push(spk);
    }
    return seen;
  }, [entry.previewSegments]);

  const hasMultipleSpeakers = speakerList.length >= 2;

  const lastTimestamp = entry.previewSegments[entry.previewSegments.length - 1]?.timestamp?.trim() || "";
  const lastSec = parseTimestampToSeconds(lastTimestamp);
  const totalDurSec = parseDurationHumanToSeconds(entry.durationHuman);
  const remainingSec = totalDurSec - lastSec;
  const hasReliableRemaining = totalDurSec > 0 && remainingSec >= 300;
  const remainingLabel = hasReliableRemaining ? formatRemainingDuration(remainingSec) : "";

  const visibleSegments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entry.previewSegments;
    return entry.previewSegments.filter(
      seg =>
        seg.text.toLowerCase().includes(q) ||
        seg.timestamp.includes(q) ||
        (seg.speaker ? seg.speaker.toLowerCase().includes(q) : false)
    );
  }, [entry.previewSegments, query]);

  function buildPlainTranscript(withTs: boolean): string {
    return entry.previewSegments
      .map(seg => {
        const spk = hasMultipleSpeakers && seg.speaker?.trim() ? seg.speaker.trim() : "";
        const prefix = spk
          ? withTs
            ? `${spk} [${seg.timestamp}]\n`
            : `${spk}\n`
          : withTs
            ? `[${seg.timestamp}] `
            : "";
        return `${prefix}${seg.text}`;
      })
      .join("\n\n");
  }

  async function copySummary() {
    const parts: string[] = [];
    if (summaryOverview) parts.push(summaryOverview);
    if (summaryBullets.length > 0) {
      parts.push(summaryBullets.map(b => `• ${b.label}: ${b.detail}`).join("\n"));
    }
    const payload = parts.join("\n\n");
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedSummary(true);
      track("free_tool_result_copied", `summary_${entry.slug}`);
      setTimeout(() => setCopiedSummary(false), 1400);
    } catch {
      /* ignore */
    }
  }

  function buildContinuationSuffix(): string {
    return hasReliableRemaining
      ? `past ${lastTimestamp} (${remainingLabel} remaining)`
      : lastTimestamp
        ? `past ${lastTimestamp}`
        : "beyond this excerpt";
  }

  async function copyTranscript() {
    const body = buildPlainTranscript(showTimestamps);
    const continuationSuffix = buildContinuationSuffix();
    const episodeLink = entry.sourceUrl?.trim();
    const footer = episodeLink
      ? `\n\n---\nTranscript continues ${continuationSuffix}. Copy this episode link into ChillScript (https://www.chillnoteai.com) for the full transcript:\n${episodeLink}`
      : `\n\n---\nTranscript continues ${continuationSuffix}. Open ChillScript (https://www.chillnoteai.com) for the full transcript.`;
    try {
      await navigator.clipboard.writeText(`${body}${footer}`);
      setCopiedTranscript(true);
      track("free_tool_result_copied", `transcript_${entry.slug}`);
      setTimeout(() => setCopiedTranscript(false), 1400);
    } catch {
      /* ignore */
    }
  }

  function downloadMarkdown() {
    const lines = [
      `# ${entry.title}`,
      `- **Show:** ${entry.creator}`,
      guest ? `- **Guest:** ${guest}` : "",
      `- **Duration:** ${entry.durationHuman} (~${entry.estimatedWords.toLocaleString("en-US")} words)`,
      `- **Source:** ${entry.sourceUrl}`,
      "",
    ].filter((line, idx, arr) => line !== "" || arr[idx - 1] !== "");

    if (hasSummary) {
      lines.push("## AI Summary", "");
      if (summaryOverview) lines.push(summaryOverview, "");
      if (summaryBullets.length > 0) {
        for (const b of summaryBullets) {
          lines.push(`- **${b.label}** — ${b.detail}`);
        }
        lines.push("");
      }
    }

    lines.push("## Transcript", "", buildPlainTranscript(showTimestamps), "");

    const continuationSuffix = buildContinuationSuffix();
    const episodeLink = entry.sourceUrl?.trim();
    lines.push(
      "---",
      "",
      episodeLink
        ? `*Transcript continues ${continuationSuffix}. Copy this episode link into the [ChillScript App](https://www.chillnoteai.com) (iOS & Android) for the full searchable transcript:*\n*${episodeLink}*`
        : `*Transcript continues ${continuationSuffix}. Open the [ChillScript App](https://www.chillnoteai.com) (iOS & Android) for the full searchable transcript.*`,
      ""
    );

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${entry.slug.slice(0, 64)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportedMd(true);
    track("free_tool_exported", `transcript_${entry.slug}`, { format: "md" });
    setTimeout(() => setExportedMd(false), 1400);
  }

  async function copyEpisodeLink() {
    try {
      await navigator.clipboard.writeText(entry.sourceUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1500);
    } catch {
      /* ignore */
    }
  }

  const campaign = entry.slug.slice(0, 28);
  const showFadeVeil = !query.trim() && visibleSegments.length >= 4;

  return (
    <>
      {hasSummary && (
        <section className="clean-article-block" aria-label="AI Summary">
          <div className="summary-head">
            <h2>AI Summary</h2>
            <button
              type="button"
              className="takeaway-copy-btn"
              onClick={() => void copySummary()}
            >
              <Copy size={12} aria-hidden />
              <span>{copiedSummary ? "Copied ✓" : "Copy summary"}</span>
            </button>
          </div>
          <div className="ai-summary-card">
            {summaryOverview && <p className="ai-summary-overview">{summaryOverview}</p>}
            {summaryBullets.length > 0 && (
              <ul className="ai-summary-list">
                {summaryBullets.map((b, idx) => (
                  <li key={`${b.label}-${idx}`}>
                    <strong>{b.label}</strong>
                    {" — "}
                    <span>{b.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="summary-inline-cta">
            <span>Copy any podcast or video link into ChillScript for instant AI summaries:</span>
            <span className="summary-inline-cta-links">
              <a
                href={attributedStoreLink("appStore", "transcript_summary", campaign)}
                onClick={() => track("free_tool_download_clicked", `transcript_summary_${entry.slug}`, { platform: "ios" })}
              >
                <AppleSymbol />
                <span>App Store</span>
              </a>
              <span aria-hidden>·</span>
              <a
                href={attributedStoreLink("googlePlay", "transcript_summary", campaign)}
                onClick={() => track("free_tool_download_clicked", `transcript_summary_${entry.slug}`, { platform: "android" })}
              >
                <GooglePlaySymbol />
                <span>Google Play</span>
              </a>
            </span>
          </div>
        </section>
      )}

      {entry.previewSegments.length > 0 && (
        <section
          className={`clean-article-block${showFadeVeil ? " transcript-section-fade" : ""}`}
          aria-label="Transcript"
        >
          <h2>Transcript</h2>

          <div className="transcript-toolbar">
            <div className="tool-search-box">
              <Search size={14} aria-hidden />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search transcript…"
                aria-label="Search transcript"
              />
              {query && (
                <button
                  type="button"
                  className="tool-search-clear"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                >
                  <X size={13} aria-hidden />
                </button>
              )}
            </div>

            <button
              type="button"
              aria-pressed={showTimestamps}
              className={`tx-btn tx-btn-toggle${showTimestamps ? " active" : ""}`}
              onClick={() => setShowTimestamps(v => !v)}
            >
              <Clock size={13} aria-hidden />
              <span>{showTimestamps ? "Timestamps: On" : "Timestamps: Off"}</span>
            </button>

            <button
              type="button"
              className="tx-btn tx-btn-primary"
              onClick={() => void copyTranscript()}
            >
              <Copy size={13} aria-hidden />
              <span>{copiedTranscript ? "Copied ✓" : "Copy text"}</span>
            </button>

            <button
              type="button"
              className="tx-btn"
              onClick={downloadMarkdown}
            >
              <Download size={13} aria-hidden />
              <span>{exportedMd ? "Saved .md ✓" : "Download .md"}</span>
            </button>
          </div>

          {query.trim() && (
            <p className="tool-match-count" role="status">
              {visibleSegments.length} {visibleSegments.length === 1 ? "match" : "matches"}
            </p>
          )}

          <div className={showFadeVeil ? "transcript-fade-wrap" : undefined}>
            {hasMultipleSpeakers ? (
              <div className="transcript-dialogue">
                {visibleSegments.length === 0 ? (
                  <p className="tool-no-matches">No matches in this excerpt.</p>
                ) : (
                  visibleSegments.map((seg, idx) => {
                    const spk = seg.speaker?.trim() || "Speaker";
                    const spkIdx = Math.max(0, speakerList.indexOf(spk)) % 4;
                    return (
                      <div className="dialogue-turn" key={`${seg.timestamp}-${idx}`}>
                        <div className="dialogue-turn-head">
                          <span className={`dialogue-speaker spk-${spkIdx}`}>{spk}</span>
                          {showTimestamps && <time>{seg.timestamp}</time>}
                        </div>
                        <p className="dialogue-turn-text">{renderHighlighted(seg.text, query)}</p>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className={`transcript-paragraphs${showTimestamps ? "" : " no-timestamps"}`}>
                {visibleSegments.length === 0 ? (
                  <p className="tool-no-matches">No matches in this excerpt.</p>
                ) : (
                  visibleSegments.map((seg, idx) => (
                    <p key={`${seg.timestamp}-${idx}`}>
                      {showTimestamps && <time>{seg.timestamp}</time>}
                      <span>{renderHighlighted(seg.text, query)}</span>
                    </p>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <section
        className={`transcript-closing${showFadeVeil ? " transcript-closing-joined" : ""}`}
        aria-label="Read full transcript in ChillScript"
      >
        {lastTimestamp && (
          <div className="transcript-continue-pill">
            <span>
              Continues at {lastTimestamp}
              {remainingLabel ? ` · ${remainingLabel} left` : ""}
            </span>
          </div>
        )}
        <h2>
          {hasReliableRemaining
            ? `Read the full ${entry.durationHuman} transcript in ChillScript.`
            : "Read the full episode transcript in ChillScript."}
        </h2>
        <p>
          Copy this episode link—or any YouTube, TikTok, Reel, or podcast—and paste it into ChillScript for clean transcripts you can search anytime.
        </p>
        <div className="apple-cta-row">
          <a
            className="pill-primary"
            href={attributedStoreLink("appStore", "transcript", campaign)}
            onClick={() => track("free_tool_download_clicked", `transcript_${entry.slug}`, { platform: "ios" })}
          >
            <AppleSymbol />
            <span>App Store</span>
          </a>
          <a
            className="pill-secondary"
            href={attributedStoreLink("googlePlay", "transcript", campaign)}
            onClick={() => track("free_tool_download_clicked", `transcript_${entry.slug}`, { platform: "android" })}
          >
            <GooglePlaySymbol />
            <span>Google Play</span>
          </a>
        </div>
        <div className="transcript-closing-meta">
          <button type="button" className="transcript-copy-link" onClick={() => void copyEpisodeLink()}>
            <Copy size={12} aria-hidden />
            <span>{copiedLink ? "Episode link copied ✓" : "Copy episode link"}</span>
          </button>
          <span aria-hidden>·</span>
          <span>7-day free trial · Cancel anytime</span>
        </div>
        <DesktopQRStrip />
        <p className="transcript-closing-legal">
          Excerpt for research &amp; study · All rights belong to the original creator. Verify names and quotes against the original recording.
        </p>
      </section>
    </>
  );
}
