import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { toolMetadata } from "@/lib/free-tools-seo";
import {
  getAllCreatorClusters,
  getAllTranscriptEntries,
  transcriptArchiveCopy as c,
} from "@/lib/transcript-pages";

export const metadata = toolMetadata(
  "Popular Podcast Transcripts & Quotes",
  c.hubDescription,
  "/transcripts"
);

export default function TranscriptsHubPage() {
  const entries = getAllTranscriptEntries();
  const creators = getAllCreatorClusters();

  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero">
          <h1>{c.hubTitle}</h1>
          <p>{c.hubDescription}</p>
          <div className="chip-links-row centered" style={{ marginTop: 20 }}>
            <a className="chip-link" href="/podcast-transcript">
              <span>Podcast Transcript Tool</span>
              <ChevronRight size={14} aria-hidden />
            </a>
            <a className="chip-link" href="/youtube-transcript">
              <span>YouTube Transcript</span>
              <ChevronRight size={14} aria-hidden />
            </a>
            <a className="chip-link" href="/tiktok-transcript">
              <span>TikTok Transcript</span>
              <ChevronRight size={14} aria-hidden />
            </a>
            <a className="chip-link" href="/instagram-reel-transcript">
              <span>Instagram Reels Transcript</span>
              <ChevronRight size={14} aria-hidden />
            </a>
          </div>
        </header>

        {creators.length > 0 && (
          <section className="creator-clusters-strip" aria-label={c.browseByCreatorHeading}>
            <h2 className="tools-section-title">{c.browseByCreatorHeading}</h2>
            <div className="chip-links-row">
              {creators.map(creator => (
                <a key={creator.slug} href={`/transcripts/creator/${creator.slug}`} className="chip-link">
                  <span>{creator.name}</span>
                  <small>{creator.count}</small>
                </a>
              ))}
            </div>
          </section>
        )}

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
