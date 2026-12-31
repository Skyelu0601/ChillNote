import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { WordsToMinutesTool } from "@/components/words-to-minutes-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";

const pageTitle = "Words to Minutes Calculator — Speech, Video & Podcast Script Timer";
const pageDescription =
  "Convert any word count or pasted script into exact speaking time for speeches, YouTube videos, podcasts, TikToks, and Reels. Free instant calculator with custom WPM.";

export const metadata = toolMetadata(pageTitle, pageDescription, "/words-to-minutes");

const referenceRows = [
  { words: 150, slow: "1m 22s", average: "1m 07s", fast: "55s" },
  { words: 300, slow: "2m 44s", average: "2m 13s", fast: "1m 49s" },
  { words: 500, slow: "4m 33s", average: "3m 42s", fast: "3m 02s" },
  { words: 750, slow: "6m 49s", average: "5m 33s", fast: "4m 33s" },
  { words: 1000, slow: "9m 05s", average: "7m 24s", fast: "6m 04s" },
  { words: 1500, slow: "13m 38s", average: "11m 07s", fast: "9m 05s" },
  { words: 2000, slow: "18m 11s", average: "14m 49s", fast: "12m 07s" },
  { words: 3000, slow: "27m 16s", average: "22m 13s", fast: "18m 11s" },
  { words: 5000, slow: "45m 27s", average: "37m 02s", fast: "30m 18s" },
];

const faqs: [string, string][] = [
  [
    "How many minutes is 500 words spoken out loud?",
    "At a natural conversational pace (135 words per minute), 500 words takes about 3 minutes and 42 seconds. Delivered slowly for a keynote (110 WPM), it takes ~4.5 minutes; at fast TikTok/Reels pace (165 WPM), it takes ~3 minutes.",
  ],
  [
    "How many minutes is 1,000 words in a speech or YouTube video?",
    "1,000 words takes roughly 7 minutes and 24 seconds at an average 135 WPM YouTube or presentation pace, or about 9 minutes at a deliberate 110 WPM speaking pace.",
  ],
  [
    "How many words fit in a 60-second TikTok or Instagram Reel?",
    "Most high-retention 60-second TikToks, Reels, and YouTube Shorts contain 145 to 170 words—with the opening 3-second hook kept under 12–14 words.",
  ],
  [
    "How do I record my timed script smoothly without memorizing it?",
    "Paste or draft your script inside the ChillScript App (iOS & Android) and record directly with the built-in floating teleprompter matched to your exact speaking pace.",
  ],
];

const related = [
  { href: "/speech-to-text", name: "Speech to Text", tag: "Draft scripts by voice" },
  { href: "/tiktok-transcript", name: "TikTok Transcript", tag: "Study viral hooks" },
  { href: "/youtube-transcript", name: "YouTube Transcript", tag: "Analyze creator pacing" },
  { href: "/guides/ai-teleprompter-workflow-for-creators", name: "AI Teleprompter Guide", tag: "Record scripts faster" },
];

export default function WordsToMinutesPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "Words to Minutes Calculator",
        url: `${siteURL}/words-to-minutes`,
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
          { "@type": "ListItem", position: 2, name: "Words to Minutes", item: `${siteURL}/words-to-minutes` },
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
          <h1>Words to Minutes Calculator</h1>
          <p>Convert word count or a full script into exact speaking time for speeches, YouTube, podcasts, and TikTok.</p>
        </header>

        <WordsToMinutesTool />

        <section className="tools-group" aria-labelledby="wtm-table-heading">
          <h2 className="tools-section-title" id="wtm-table-heading">
            Words to speaking time reference chart
          </h2>
          <div className="comparison-table-wrap">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th>Word count</th>
                  <th>Conversational (135 WPM)</th>
                  <th>Slow / Keynote (110 WPM)</th>
                  <th>Fast / Short-Form (165 WPM)</th>
                </tr>
              </thead>
              <tbody>
                {referenceRows.map(row => (
                  <tr key={row.words}>
                    <th>{row.words.toLocaleString("en-US")} words</th>
                    <td>{row.average}</td>
                    <td>{row.slow}</td>
                    <td>{row.fast}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="tool-guide" aria-label="How it works">
          <div>
            <h2>How it works</h2>
            <ol>
              <li>Enter any word count (or pick a common preset like 500 or 1,000 words), or switch to Paste script to analyze your exact draft.</li>
              <li>Compare Slow (110 WPM), Conversational (135 WPM), and Fast Short-Form (165 WPM) durations side by side.</li>
              <li>Drag the custom WPM slider to match your personal speaking rhythm—and check your opening sentence word count for a punchy 3-second hook.</li>
            </ol>
          </div>
          <div>
            <h2>Best for</h2>
            <p>
              Ideal for YouTube creators hitting target video lengths, TikTok and Reels creators tightening 60-second hooks, podcasters planning solo episodes, and speakers rehearsing timed presentations.
            </p>
          </div>
        </section>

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
          <h2 className="tools-section-title">Related creator tools</h2>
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
          slug="words-to-minutes"
          title="Turn saved ideas into timed scripts & record with ChillScript."
          body="Save TikToks, Reels, YouTube videos, and podcasts into your AI library, draft scripts in your own voice, and record smoothly with the built-in teleprompter."
        />
      </div>
    </MarketingShell>
  );
}
