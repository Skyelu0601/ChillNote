import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { PodcastRssFinderTool } from "@/components/podcast-rss-finder-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import { getAllTranscriptEntries } from "@/lib/transcript-pages";

const pageTitle = "Free Podcast RSS Feed Finder — Apple Podcasts & Spotify to RSS";
const pageDescription =
  "Find the public RSS feed URL for any podcast in one click. Search by show name or paste an Apple Podcasts or Spotify link to copy the XML RSS feed for free.";

export const metadata = toolMetadata(pageTitle, pageDescription, "/podcast-rss-finder");

const faqs: [string, string][] = [
  [
    "How do I find the RSS feed URL for an Apple Podcast?",
    "Search the podcast name above or paste its podcasts.apple.com link directly. We look up the official Apple Podcasts directory and return the show's public XML RSS feed URL instantly.",
  ],
  [
    "Does this work with Spotify podcast links?",
    "Yes for any show that publishes a public RSS feed—paste an open.spotify.com/show/ or episode link and we resolve the show title to find its public RSS feed. Spotify-exclusive DRM shows do not publish public RSS feeds.",
  ],
  [
    "What can I do with a podcast RSS feed URL?",
    "You can subscribe in any third-party podcast player (Overcast, Pocket Casts, Castro), automate episode summaries in Notion or Zapier, or paste episode links into ChillScript to get clean AI summaries and searchable transcripts.",
  ],
  [
    "Can I transcribe podcast episodes automatically without managing RSS feeds?",
    "Yes. Follow your favorite podcasts directly inside the ChillScript App (iOS & Android) so new episodes arrive transcribed and searchable—or browse 220+ ready-made AI summaries in our podcast library.",
  ],
];

const related = [
  { href: "/podcast-transcript", name: "Podcast Transcript Generator", tag: "Apple, Spotify & RSS" },
  { href: "/podcast-summary-generator", name: "Podcast Summary & Transcript", tag: "Key points & full text" },
  { href: "/apple-podcasts-transcript", name: "Apple Podcasts Transcript", tag: "Works on any device" },
  { href: "/spotify-podcast-transcript", name: "Spotify Podcast Transcript", tag: "Search & export .md" },
];

export default function PodcastRssFinderPage() {
  const popularTranscripts = getAllTranscriptEntries().slice(0, 4);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "Free Podcast RSS Feed Finder",
        url: `${siteURL}/podcast-rss-finder`,
        description: pageDescription,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Free Tools", item: `${siteURL}/tools` },
          { "@type": "ListItem", position: 2, name: "Podcast RSS Feed Finder", item: `${siteURL}/podcast-rss-finder` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map(([q, a]) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a },
        })),
      },
    ],
  };

  return (
    <MarketingShell>
      <div className="tools-page">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
        />

        <a href="/tools" className="tool-back">
          ‹ All tools
        </a>

        <header className="tools-hero">
          <h1>Free Podcast RSS Feed Finder</h1>
          <p>Look up the public XML RSS feed URL for any podcast from Apple Podcasts or Spotify.</p>
        </header>

        <PodcastRssFinderTool />

        <section className="tool-guide" aria-label="How it works">
          <div>
            <h2>How it works</h2>
            <ol>
              <li>Type any podcast name (like Huberman Lab, All-In, or Joe Rogan) or paste an Apple Podcasts / Spotify URL.</li>
              <li>Click Find RSS to pull the show&apos;s verified public RSS XML feed straight from the podcast directory.</li>
              <li>Copy the RSS link in one click, open the XML feed, or jump straight to transcribing episodes.</li>
            </ol>
          </div>
          <div>
            <h2>Best for</h2>
            <p>
              Built for podcast listeners moving shows between players, creators and researchers pulling raw episode audio or transcripts, and builders wiring podcast feeds into Notion, Obsidian, or automation workflows.
            </p>
          </div>
        </section>

        {popularTranscripts.length > 0 && (
          <section className="tools-group" aria-labelledby="rss-popular-transcripts">
            <div className="apple-section-head">
              <h2 className="tools-section-title" id="rss-popular-transcripts">
                Ready-made AI podcast summaries
              </h2>
              <a className="apple-link" href="/transcripts">
                Browse all 220+ <ChevronRight size={15} aria-hidden />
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

        <section className="tool-faq">
          <h2 className="tools-section-title">FAQ</h2>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>

        <section className="tools-group">
          <h2 className="tools-section-title">Related podcast tools</h2>
          <div className="tools-compact-grid">
            {related.map(item => (
              <a className="tool-compact-card" key={item.href} href={item.href}>
                <div>
                  <h3>{item.name}</h3>
                  <span>{item.tag}</span>
                </div>
                <ChevronRight size={17} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <ToolDownload
          slug="podcast-rss-finder"
          title="Skip manual RSS feeds. Follow shows in ChillScript."
          body="Subscribe to your favorite podcasts, YouTube channels, TikToks, and Reels in ChillScript so every episode arrives with clean AI summaries and searchable transcripts."
        />
      </div>
    </MarketingShell>
  );
}
