"use client";

import { useMemo, useState } from "react";
import { Clock, Copy, Download, Search, X } from "lucide-react";
import { AppleSymbol, GooglePlaySymbol } from "./store-symbols";
import { attributedStoreLink } from "@/lib/links";
import type { TranscriptEntry } from "@/lib/transcript-pages";

function track(event: string, slug: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: slug, ...extra });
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
  const [copiedQuoteIdx, setCopiedQuoteIdx] = useState<number | null>(null);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [exportedMd, setExportedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const visibleSegments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entry.previewSegments;
    return entry.previewSegments.filter(
      seg => seg.text.toLowerCase().includes(q) || seg.timestamp.includes(q)
    );
  }, [entry.previewSegments, query]);

  function buildPlainTranscript(withTs: boolean): string {
    return entry.previewSegments
      .map(seg => (withTs ? `[${seg.timestamp}] ${seg.text}` : seg.text))
      .join("\n\n");
  }

  async function copyTakeaway(idx: number) {
    const item = entry.highlights[idx];
    if (!item) return;
    const headline = item.keySentence?.trim();
    const quote = item.text.trim();
    const attribution = guest ? `${guest} (${entry.creator})` : entry.creator;
    const payload =
      headline && headline !== quote
        ? `${headline}\n[${item.timestamp}] "${quote}" — ${attribution}`
        : `[${item.timestamp}] "${quote}" — ${attribution}`;
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedQuoteIdx(idx);
      track("free_tool_result_copied", `transcript_${entry.slug}`);
      setTimeout(() => setCopiedQuoteIdx(prev => (prev === idx ? null : prev)), 1400);
    } catch {
      /* ignore */
    }
  }

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(buildPlainTranscript(showTimestamps));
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

    if (entry.highlights.length > 0) {
      lines.push("## Key takeaways", "");
      for (const h of entry.highlights) {
        const point = h.keySentence?.trim();
        if (point && point !== h.text.trim()) {
          lines.push(`- **${point}**`, `  - [${h.timestamp}] "${h.text.trim()}"`);
        } else {
          lines.push(`- [${h.timestamp}] "${h.text.trim()}"`);
        }
      }
      lines.push("");
    }

    lines.push("## Transcript", "", buildPlainTranscript(showTimestamps), "");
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

  return (
    <>
      {entry.highlights.length > 0 && (
        <section className="clean-article-block" aria-label="Key takeaways">
          <h2>Key takeaways</h2>
          <div className="takeaways-list">
            {entry.highlights.map((h, idx) => {
              const point = h.keySentence?.trim();
              const quote = h.text.trim();
              const showDistinctQuote = Boolean(point && point !== quote);
              return (
                <div className="takeaway-card" key={`${h.timestamp}-${idx}`}>
                  <div className="takeaway-head">
                    <p className="takeaway-point">{showDistinctQuote ? point : `“${quote}”`}</p>
                    <button
                      type="button"
                      className="takeaway-copy-btn"
                      onClick={() => void copyTakeaway(idx)}
                    >
                      <Copy size={12} aria-hidden />
                      <span>{copiedQuoteIdx === idx ? "Copied ✓" : "Copy"}</span>
                    </button>
                  </div>
                  <p className="takeaway-quote">
                    <time>{h.timestamp}</time>
                    {showDistinctQuote ? <span>“{quote}”</span> : null}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {entry.previewSegments.length > 0 && (
        <section className="clean-article-block" aria-label="Transcript">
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

          <p className="tool-caption" style={{ marginTop: 20 }}>
            Excerpt for research &amp; study · All rights belong to the original creator. Verify names and quotes against the original recording.
          </p>
        </section>
      )}

      <section className="transcript-closing" aria-label="Read full transcript in ChillScript">
        <h2>Read the full {entry.durationHuman} transcript in ChillScript.</h2>
        <p>
          Share this link—or any YouTube, TikTok, Reel, or podcast—straight to ChillScript for clean transcripts you can search anytime.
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
      </section>
    </>
  );
}
