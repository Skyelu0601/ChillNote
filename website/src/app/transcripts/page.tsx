import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { toolMetadata } from "@/lib/free-tools-seo";
import { getAllTranscriptEntries, transcriptArchiveCopy as c } from "@/lib/transcript-pages";

export const metadata = toolMetadata(
  "Popular Podcast Transcripts",
  c.hubDescription,
  "/transcripts"
);

export default function TranscriptsHubPage() {
  const entries = getAllTranscriptEntries();
  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero">
          <h1>{c.hubTitle}</h1>
          <p>{c.hubDescription}</p>
          <p style={{ marginTop: 18 }}>
            <a className="apple-link" href="/podcast-transcript">
              {c.tryPodcastTool}
            </a>
          </p>
        </header>

        {entries.length === 0 ? (
          <p style={{ textAlign: "center", color: "var(--secondary)" }}>{c.emptyHub}</p>
        ) : (
          <div className="apple-notes-grid">
            {entries.map(entry => (
              <a key={entry.slug} href={`/transcripts/${entry.slug}`} className="apple-note-card">
                <span className="note-meta">
                  {entry.creator} · {entry.durationHuman} · ~{entry.estimatedWords.toLocaleString("en-US")} words
                </span>
                <h2>{entry.title}</h2>
                {entry.summary && <p className="note-summary">{entry.summary}</p>}
                <span className="apple-link-inline">
                  {c.openEntry} <ChevronRight size={14} aria-hidden />
                </span>
              </a>
            ))}
          </div>
        )}

        <ToolDownload slug="transcripts_hub" />
      </div>
    </MarketingShell>
  );
}
