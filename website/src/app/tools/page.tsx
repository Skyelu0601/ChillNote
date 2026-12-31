import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { FreeTool, ToolDownload } from "@/components/free-tool";
import { tools, toolCopy as c, universalTool } from "@/lib/free-tools-copy";
import { toolMetadata } from "@/lib/free-tools-seo";
import { getAllTranscriptEntries } from "@/lib/transcript-pages";

export const metadata = toolMetadata(
  "Free Video & Podcast Transcript Generator — YouTube, TikTok, Reels & Spotify",
  universalTool.description,
  "/tools"
);

const creatorUtilities = [
  { href: "/speech-to-text", name: "Speech to Text", tag: "Live voice dictation" },
  { href: "/podcast-rss-finder", name: "Podcast RSS Finder", tag: "Apple & Spotify to RSS" },
  { href: "/words-to-minutes", name: "Words to Minutes", tag: "Script speaking timer" },
];

export default function ToolsPage() {
  const popularTranscripts = getAllTranscriptEntries().slice(0, 4);

  return (
    <MarketingShell>
      <div className="tools-page">
        <header className="tools-hero">
          <h1>{c.hubTitle}</h1>
          <p>{c.hubDescription}</p>
        </header>

        <FreeTool tool={universalTool} />

        <section className="tools-group" aria-labelledby="utilities-tools-heading">
          <h2 className="tools-section-title" id="utilities-tools-heading">
            More free tools
          </h2>
          <div className="tools-trio-grid">
            {creatorUtilities.map(item => (
              <a key={item.href} href={item.href} className="tool-compact-card">
                <div>
                  <h3>{item.name}</h3>
                  <span>{item.tag}</span>
                </div>
                <ChevronRight size={17} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <section className="tools-group" aria-labelledby="platform-tools-heading">
          <h2 className="tools-section-title" id="platform-tools-heading">
            By platform
          </h2>
          <div className="chip-links-row">
            {tools.map(tool => (
              <a key={tool.slug} href={`/${tool.slug}`} className="chip-link">
                <span>{tool.name}</span>
              </a>
            ))}
          </div>
        </section>

        {popularTranscripts.length > 0 && (
          <section className="tools-group" aria-labelledby="popular-transcripts-heading">
            <div className="apple-section-head">
              <h2 className="tools-section-title" id="popular-transcripts-heading">
                {c.popularTranscriptsTitle}
              </h2>
              <a className="apple-link" href="/transcripts">
                {c.popularTranscriptsViewAll} <ChevronRight size={15} aria-hidden />
              </a>
            </div>
            <div className="apple-notes-grid">
              {popularTranscripts.map(entry => (
                <a className="apple-note-card" key={entry.slug} href={`/transcripts/${entry.slug}`}>
                  <span className="note-meta">
                    {entry.creator} · {entry.durationHuman}
                  </span>
                  <h3>{entry.title}</h3>
                </a>
              ))}
            </div>
          </section>
        )}

        <ToolDownload slug="tools" />
      </div>
    </MarketingShell>
  );
}
