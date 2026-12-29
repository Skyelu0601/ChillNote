import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import {
  getAllCreatorClusters,
  getCreatorClusterBySlug,
  transcriptArchiveCopy as c,
} from "@/lib/transcript-pages";

type Props = { params: Promise<{ creator: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllCreatorClusters().map(cluster => ({ creator: cluster.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { creator } = await params;
  const cluster = getCreatorClusterBySlug(creator);
  if (!cluster) return {};
  const title = `${cluster.name} Podcast Transcripts & Key Quotes`;
  const description = `Read ${cluster.count} searchable timestamped podcast transcript${cluster.count > 1 ? "s" : ""} and verbatim quotes from ${cluster.name}. Follow ${cluster.name} in ChillScript for automatic new-episode transcripts.`;
  return toolMetadata(title, description, `/transcripts/creator/${cluster.slug}`);
}

export default async function CreatorTranscriptsPage({ params }: Props) {
  const { creator } = await params;
  const cluster = getCreatorClusterBySlug(creator);
  if (!cluster) notFound();

  const otherCreators = getAllCreatorClusters()
    .filter(item => item.slug !== cluster.slug)
    .slice(0, 8);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: `${cluster.name} Podcast Transcripts & Key Quotes`,
        description: cluster.bio || `Timestamped podcast transcripts and verbatim quotes from ${cluster.name}.`,
        url: `${siteURL}/transcripts/creator/${cluster.slug}`,
        mainEntity: {
          "@type": "ItemList",
          itemListElement: cluster.entries.map((entry, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: entry.title,
            url: `${siteURL}/transcripts/${entry.slug}`,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Podcast Transcripts", item: `${siteURL}/transcripts` },
          { "@type": "ListItem", position: 2, name: cluster.name, item: `${siteURL}/transcripts/creator/${cluster.slug}` },
        ],
      },
    ],
  };

  return (
    <MarketingShell>
      <div className="subpage-container">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
        />

        <a href="/transcripts" className="tool-back">‹ {c.backToHub}</a>

        <header className="subpage-hero" style={{ textAlign: "left", margin: "12px 0 36px" }}>
          <p className="note-meta">
            {cluster.count} podcast transcript{cluster.count > 1 ? "s" : ""} · Updated {cluster.latestPublishedAt}
          </p>
          <h1>{cluster.name} Podcast Transcripts.</h1>
          <p style={{ marginLeft: 0 }}>
            {cluster.bio || `Searchable timestamped transcripts and verbatim quotes from ${cluster.name}.`}
          </p>
          <div className="chip-links-row" style={{ marginTop: 18 }}>
            <a className="chip-link" href="/podcast-transcript">
              <span>Transcribe any episode</span>
              <ChevronRight size={14} aria-hidden />
            </a>
            <a className="chip-link" href="/youtube-transcript">
              <span>YouTube Transcript Tool</span>
              <ChevronRight size={14} aria-hidden />
            </a>
          </div>
        </header>

        <div className="apple-notes-grid">
          {cluster.entries.map(entry => (
            <a key={entry.slug} href={`/transcripts/${entry.slug}`} className="apple-note-card">
              <span className="note-meta">
                {entry.publishedAt} · {entry.durationHuman} · ~{entry.estimatedWords.toLocaleString("en-US")} words
              </span>
              <h2>{entry.title}</h2>
              {entry.summary && <p className="note-summary">{entry.summary}</p>}
              <span className="apple-link-inline">
                {c.openEntry} <ChevronRight size={14} aria-hidden />
              </span>
            </a>
          ))}
        </div>

        <ToolDownload
          slug={`creator_${cluster.slug}`}
          title={`Follow ${cluster.name} in ChillScript.`}
          body="Subscribe to your favorite podcasts and YouTube channels so new episodes arrive transcribed, searchable with Chillo, and ready for your next script. 7-day free trial."
        />

        {otherCreators.length > 0 && (
          <section className="tools-related">
            <h2>Explore more creators</h2>
            <div className="chip-links-row">
              {otherCreators.map(other => (
                <a key={other.slug} href={`/transcripts/creator/${other.slug}`} className="chip-link">
                  <span>{other.name}</span>
                  <small>{other.count}</small>
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </MarketingShell>
  );
}
