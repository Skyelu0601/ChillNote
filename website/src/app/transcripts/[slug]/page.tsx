import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { TranscriptReader } from "@/components/transcript-reader";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import {
  creatorSlug,
  extractGuestName,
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

function compactTitle(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).replace(/[\s,.:;|—–-]+$/, "");
  const lastSpace = sliced.lastIndexOf(" ");
  const trimmed = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return trimmed.replace(/[\s,.:;|—–-]+$/, "");
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const entry = getTranscriptBySlug(slug);
  if (!entry) return {};
  const guest = extractGuestName(entry);
  const shortCreator = entry.creator.replace(/\s*\([^)]*\)\s*/g, "").trim();
  const titleLower = entry.title.toLowerCase();
  const hasCreator = shortCreator && titleLower.includes(shortCreator.toLowerCase());
  const baseTitle =
    !hasCreator && shortCreator && shortCreator.length <= 22
      ? `${shortCreator}: ${compactTitle(entry.title, Math.max(20, 40 - shortCreator.length))}`
      : compactTitle(entry.title, 42);
  const pageTitle = `${baseTitle} — Transcript & Summary`;
  const firstHighlight = entry.highlights?.[0]?.text?.slice(0, 100);
  const summarySnippet = (entry.aiSummary?.overview || entry.summary || firstHighlight || "").trim();
  const description = compactTitle(
    `Free AI summary, searchable transcript & Markdown download for ${entry.creator}'s "${compactTitle(entry.title, 52)}"${guest ? ` with ${guest}` : ""} (${entry.durationHuman}). ${summarySnippet}`,
    158
  );
  return toolMetadata(pageTitle, description, `/transcripts/${entry.slug}`);
}

export default async function TranscriptDetailPage({ params }: Props) {
  const { slug } = await params;
  const entry = getTranscriptBySlug(slug);
  if (!entry) notFound();

  const cSlug = creatorSlug(entry.creator);
  const guest = extractGuestName(entry);
  const relatedEntries = getRelatedTranscriptEntries(entry, 6);
  const contextualTools = getContextualToolsForEntry(entry);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: `${entry.title} — ${entry.creator} Summary & Transcript`,
        description: entry.aiSummary?.overview || entry.summary || entry.title,
        datePublished: entry.publishedAt,
        dateModified: entry.publishedAt,
        about: entry.creator,
        ...(guest ? { mentions: [{ "@type": "Person", name: guest }] } : {}),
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
            {entry.creator}
          </a>
        </div>

        <header className="clean-article-head">
          <h1>{entry.title}</h1>
          <p className="clean-article-meta-row">
            {guest && (
              <>
                <strong className="clean-article-guest">{guest}</strong>
                <span aria-hidden>·</span>
              </>
            )}
            <span>{entry.durationHuman}</span>
            <span aria-hidden>·</span>
            <span>~{entry.estimatedWords.toLocaleString("en-US")} words</span>
            <span aria-hidden>·</span>
            <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-link">
              Listen ↗
            </a>
          </p>
        </header>

        <TranscriptReader entry={entry} guest={guest} />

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
