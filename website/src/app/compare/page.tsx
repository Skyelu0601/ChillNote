import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { toolMetadata } from "@/lib/free-tools-seo";
import { comparisons } from "@/lib/seo-content";

export const metadata = toolMetadata(
  "ChillScript Comparisons & Alternatives",
  "Compare ChillScript against Otter.ai, Notta, TurboScribe, and Captions. See which tool fits video & podcast creators best.",
  "/compare"
);

export default function CompareHubPage() {
  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero">
          <h1>How ChillScript compares.</h1>
          <p>
            Honest, workflow-first comparisons for creators choosing between meeting recorders, file uploaders, video editors, and an all-in-one creator research &amp; scripting studio.
          </p>
        </header>

        <div className="apple-notes-grid">
          {comparisons.map(item => (
            <a key={item.slug} href={`/compare/${item.slug}`} className="apple-note-card">
              <span className="note-meta">ChillScript vs {item.competitor}</span>
              <h2>{item.headline}</h2>
              <p className="note-summary">{item.intro}</p>
              <span className="apple-link-inline">
                Read comparison <ChevronRight size={14} aria-hidden />
              </span>
            </a>
          ))}
        </div>

        <ToolDownload slug="compare_hub" />
      </div>
    </MarketingShell>
  );
}
