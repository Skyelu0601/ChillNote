import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { toolMetadata } from "@/lib/free-tools-seo";
import { guides } from "@/lib/seo-content";

export const metadata = toolMetadata(
  "Creator Transcription & Scripting Guides",
  "Practical step-by-step workflows for transcribing TikToks, Instagram Reels, YouTube videos, and podcasts into searchable notes and camera-ready scripts.",
  "/guides"
);

export default function GuidesHubPage() {
  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero">
          <h1>Creator workflow guides.</h1>
          <p>
            Practical playbooks for turning short-form videos and long podcasts into searchable research, natural scripts, and one-take teleprompter videos.
          </p>
        </header>

        <div className="apple-notes-grid">
          {guides.map(guide => (
            <a key={guide.slug} href={`/guides/${guide.slug}`} className="apple-note-card">
              <span className="note-meta">{guide.eyebrow} · {guide.readTime}</span>
              <h2>{guide.title}</h2>
              <p className="note-summary">{guide.intro}</p>
              <span className="apple-link-inline">
                Read guide <ChevronRight size={14} aria-hidden />
              </span>
            </a>
          ))}
        </div>

        <ToolDownload slug="guides_hub" />
      </div>
    </MarketingShell>
  );
}
