import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { AppleDownloadCTA } from "@/components/apple-download-cta";
import { TranscriptsDirectory } from "@/components/transcripts-directory";
import { toolMetadata } from "@/lib/free-tools-seo";
import {
  TRANSCRIPT_CATEGORIES,
  creatorSlug,
  getAllCreatorClusters,
  getAllTranscriptEntries,
  getCategoryLabel,
  getShortCreatorLabel,
  resolveTranscriptCategory,
  transcriptArchiveCopy as c,
} from "@/lib/transcript-pages";

export const metadata = toolMetadata(
  "Podcast Summaries & Transcripts Library",
  c.hubDescription,
  "/transcripts"
);

export default function TranscriptsHubPage() {
  const entries = getAllTranscriptEntries();
  const creators = getAllCreatorClusters();

  const directoryEpisodes = entries.map(entry => {
    const category = resolveTranscriptCategory(entry);
    return {
      slug: entry.slug,
      title: entry.title,
      creator: entry.creator,
      creatorSlug: creatorSlug(entry.creator),
      shortCreator: getShortCreatorLabel(entry.creator),
      category,
      categoryLabel: getCategoryLabel(category),
      publishedAt: entry.publishedAt,
      durationHuman: entry.durationHuman,
      estimatedWords: entry.estimatedWords,
      summary: entry.aiSummary?.overview || entry.summary || "",
    };
  });

  const directoryCreators = creators.map(show => ({
    slug: show.slug,
    name: show.name,
    shortName: show.shortName,
    category: show.category,
    count: show.count,
  }));

  const groupedShows = TRANSCRIPT_CATEGORIES.map(cat => ({
    ...cat,
    shows: creators.filter(show => show.category === cat.id),
  })).filter(group => group.shows.length > 0);

  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero transcripts-hub-hero">
          <h1>{c.hubTitle}</h1>
          <p>{c.hubDescription}</p>
        </header>

        <TranscriptsDirectory
          episodes={directoryEpisodes}
          creators={directoryCreators}
          categories={TRANSCRIPT_CATEGORIES}
        />

        {groupedShows.length > 0 && (
          <section className="shows-by-topic" aria-label="Browse shows by topic">
            <h2>Browse by show</h2>
            <div className="shows-by-topic-grid">
              {groupedShows.map(group => (
                <div key={group.id} className="shows-topic-col">
                  <h3>{group.label}</h3>
                  <p className="shows-topic-desc">{group.description}</p>
                  <ul>
                    {group.shows.map(show => (
                      <li key={show.slug}>
                        <a href={`/transcripts/creator/${show.slug}`}>
                          <span>{show.name}</span>
                          <span className="shows-topic-count">
                            {show.count} <ChevronRight size={13} aria-hidden />
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        <AppleDownloadCTA slug="transcripts_hub" />
      </div>
    </MarketingShell>
  );
}
