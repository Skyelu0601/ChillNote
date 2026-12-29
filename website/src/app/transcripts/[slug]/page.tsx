import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import { attributedStoreLink } from "@/lib/links";
import {
  creatorSlug,
  getAllTranscriptEntries,
  getContextualToolsForEntry,
  getRelatedTranscriptEntries,
  getTranscriptBySlug,
  transcriptArchiveCopy as c,
} from "@/lib/transcript-pages";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return getAllTranscriptEntries().map(entry => ({ slug: entry.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const entry = getTranscriptBySlug(slug);
  if (!entry) return {};
  const pageTitle = `"${entry.title}" — ${entry.creator} Transcript & Key Quotes`;
  const firstHighlight = entry.highlights?.[0]?.text?.slice(0, 110);
  const description =
    entry.summary ||
    (firstHighlight
      ? `Timestamped transcript & key quotes from ${entry.creator} (${entry.durationHuman}): "${firstHighlight}…"`
      : `Read the timestamped transcript and verbatim quotes from ${entry.creator}: "${entry.title}" (${entry.durationHuman}).`);
  return toolMetadata(pageTitle, description, `/transcripts/${entry.slug}`);
}

export default async function TranscriptDetailPage({ params }: Props) {
  const { slug } = await params;
  const entry = getTranscriptBySlug(slug);
  if (!entry) notFound();

  const cSlug = creatorSlug(entry.creator);
  const relatedEntries = getRelatedTranscriptEntries(entry, 6);
  const contextualTools = getContextualToolsForEntry(entry);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: `${entry.title} — ${entry.creator} Transcript & Key Quotes`,
        description: entry.summary || entry.title,
        datePublished: entry.publishedAt,
        dateModified: entry.publishedAt,
        about: entry.creator,
        url: `${siteURL}/transcripts/${entry.slug}`,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Podcast Transcripts", item: `${siteURL}/transcripts` },
          { "@type": "ListItem", position: 2, name: entry.creator, item: `${siteURL}/transcripts/creator/${cSlug}` },
          { "@type": "ListItem", position: 3, name: entry.title, item: `${siteURL}/transcripts/${entry.slug}` },
        ],
      },
    ],
  };

  return (
    <MarketingShell>
      <article className="article-container">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
        />

        <div className="article-breadcrumbs">
          <a href="/transcripts" className="tool-back">‹ {c.backToHub}</a>
          <span aria-hidden>·</span>
          <a href={`/transcripts/creator/${cSlug}`} className="inline-link">
            More from {entry.creator}
          </a>
        </div>

        <header className="clean-article-head">
          <p className="note-meta">
            <a href={`/transcripts/creator/${cSlug}`} className="inline-link">{entry.creator}</a>
            {" · "}{entry.durationHuman} · ~{entry.estimatedWords.toLocaleString("en-US")} spoken words
          </p>
          <h1>{entry.title} — Transcript</h1>
          {entry.creatorBio && <p className="clean-article-sub">{entry.creatorBio}</p>}
          <p className="clean-article-source">
            {c.sourceCreditPrefix}{" "}
            <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-link">
              {c.watchOriginal} ↗
            </a>
            {" · "}
            <a href="/podcast-transcript" className="inline-link">
              {c.tryPodcastTool}
            </a>
          </p>
        </header>

        {entry.highlights.length > 0 && (
          <section className="clean-article-block" aria-label={c.highlightsHeading}>
            <h2>{c.highlightsHeading}</h2>
            <div className="clean-quotes">
              {entry.highlights.map(h => (
                <blockquote key={`${h.timestamp}-${h.text.slice(0, 20)}`}>
                  <time>{h.timestamp}</time>
                  <p>“{h.text}”</p>
                </blockquote>
              ))}
            </div>
          </section>
        )}

        <aside className="mid-article-cta" aria-label={c.midCtaTitle}>
          <div>
            <strong>{c.midCtaTitle}</strong>
            <p>{c.midCtaBody}</p>
          </div>
          <div className="mid-article-cta-actions">
            <a
              className="pill-primary"
              href={attributedStoreLink("appStore", "transcript_mid", entry.slug.slice(0, 24))}
            >
              <span>{c.midCtaButton}</span>
              <ArrowRight size={15} aria-hidden />
            </a>
            <a
              className="pill-secondary"
              href={attributedStoreLink("googlePlay", "transcript_mid", entry.slug.slice(0, 24))}
            >
              <span>Google Play</span>
            </a>
          </div>
        </aside>

        {entry.previewSegments.length > 0 && (
          <section className="clean-article-block" aria-label={c.transcriptHeading}>
            <h2>{c.transcriptHeading}</h2>
            <div className="transcript-paragraphs">
              {entry.previewSegments.map(seg => (
                <p key={`${seg.timestamp}-${seg.text.slice(0, 20)}`}>
                  <time>{seg.timestamp}</time>
                  <span>{seg.text}</span>
                </p>
              ))}
            </div>
            <p className="transcript-handoff-note">{c.continueInAppNotice}</p>
            <p className="tool-caption">{c.attributionNotice}</p>
          </section>
        )}

        <ToolDownload slug={`transcript_${entry.slug}`} source={entry.sourceUrl} />

        <section className="contextual-tools-strip" aria-label={c.relatedToolsHeading}>
          <h2>{c.relatedToolsHeading}</h2>
          <div className="chip-links-row">
            {contextualTools.map(tool => (
              <a key={tool.href} href={tool.href} className="chip-link">
                <span>{tool.label}</span>
                <ChevronRight size={14} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        {relatedEntries.length > 0 && (
          <section className="tools-related">
            <h2>{c.moreTranscriptsHeading}</h2>
            <div className="apple-notes-grid">
              {relatedEntries.map(other => (
                <a className="apple-note-card" key={other.slug} href={`/transcripts/${other.slug}`}>
                  <span className="note-meta">
                    {other.creator} · {other.durationHuman} · ~{other.estimatedWords.toLocaleString("en-US")} words
                  </span>
                  <h3>{other.title}</h3>
                  <span className="apple-link-inline">
                    {c.openEntry} <ChevronRight size={14} aria-hidden />
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}
      </article>
    </MarketingShell>
  );
}
