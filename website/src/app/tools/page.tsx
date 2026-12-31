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

export default function ToolsPage() {
  const videoTools = tools.filter(t => t.category === "video");
  const podcastTools = tools.filter(t => t.category === "podcast");
  const popularTranscripts = getAllTranscriptEntries().slice(0, 4);

  return (
    <MarketingShell>
      <div className="tools-page">
        <header className="tools-hero">
          <h1>{c.hubTitle}</h1>
          <p>{c.hubDescription}</p>
        </header>

        <FreeTool tool={universalTool} />

        <section className="tools-group" aria-labelledby="video-tools-heading">
          <h2 className="tools-section-title" id="video-tools-heading">
            {c.videoGroupTitle}
          </h2>
          <div className="tools-compact-grid">
            {videoTools.map(tool => (
              <a key={tool.slug} href={`/${tool.slug}`} className="tool-compact-card">
                <div>
                  <h3>{tool.name}</h3>
                  <span>{tool.shortTag}</span>
                </div>
                <ChevronRight size={17} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <section className="tools-group" aria-labelledby="podcast-tools-heading">
          <h2 className="tools-section-title" id="podcast-tools-heading">
            {c.podcastGroupTitle}
          </h2>
          <div className="tools-compact-grid">
            {podcastTools.map(tool => (
              <a key={tool.slug} href={`/${tool.slug}`} className="tool-compact-card">
                <div>
                  <h3>{tool.name}</h3>
                  <span>{tool.shortTag}</span>
                </div>
                <ChevronRight size={17} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <section className="tools-group" aria-labelledby="utilities-tools-heading">
          <h2 className="tools-section-title" id="utilities-tools-heading">
            Voice, RSS &amp; Script Utilities
          </h2>
          <div className="tools-compact-grid">
            <a href="/speech-to-text" className="tool-compact-card">
              <div>
                <h3>Speech to Text</h3>
                <span>Live browser voice dictation</span>
              </div>
              <ChevronRight size={17} aria-hidden />
            </a>
            <a href="/podcast-rss-finder" className="tool-compact-card">
              <div>
                <h3>Podcast RSS Feed Finder</h3>
                <span>Apple Podcasts &amp; Spotify to XML RSS</span>
              </div>
              <ChevronRight size={17} aria-hidden />
            </a>
            <a href="/words-to-minutes" className="tool-compact-card">
              <div>
                <h3>Words to Minutes Calculator</h3>
                <span>Speaking time for videos &amp; speeches</span>
              </div>
              <ChevronRight size={17} aria-hidden />
            </a>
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
