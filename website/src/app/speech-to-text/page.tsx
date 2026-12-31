import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { SpeechToTextTool } from "@/components/speech-to-text-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";

const pageTitle = "Free Online Speech to Text — Live Voice Dictation & Notes";
const pageDescription =
  "Turn spoken voice into clean text in real time directly in your browser. Free online speech-to-text dictation in 10 languages with instant copy and .txt / .md export.";

export const metadata = toolMetadata(pageTitle, pageDescription, "/speech-to-text");

const faqs: [string, string][] = [
  [
    "Is this online speech to text tool free and private?",
    "Yes. It runs directly inside your browser with no sign-up required and zero server storage. Your dictated notes stay on your screen until you copy or download them.",
  ],
  [
    "Which browsers support live voice dictation?",
    "Google Chrome, Apple Safari, and Microsoft Edge support real-time Web Speech dictation on desktop and mobile. For offline recording, long audio files, or transcribing videos and podcasts, use the ChillScript iOS & Android App.",
  ],
  [
    "Can I export my voice notes to Notion or Obsidian?",
    "Yes. Click the .md button to download a clean Markdown note ready to drop straight into Notion, Obsidian, or Apple Notes.",
  ],
  [
    "How do I transcribe pre-recorded audio, podcasts, or videos instead?",
    "Use our free Audio to Text, Video Link to Text, or Podcast Transcript tools below—or share any link directly into the ChillScript App.",
  ],
];

const related = [
  { href: "/audio-to-text", name: "Audio to Text", tag: "Podcast & audio links" },
  { href: "/video-to-text", name: "Video Link to Text", tag: "YouTube, TikTok & Reels" },
  { href: "/words-to-minutes", name: "Words to Minutes Calculator", tag: "Check speaking time" },
  { href: "/podcast-transcript", name: "Podcast Transcript", tag: "Apple, Spotify & RSS" },
];

export default function SpeechToTextPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "Free Online Speech to Text",
        url: `${siteURL}/speech-to-text`,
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
          { "@type": "ListItem", position: 2, name: "Speech to Text", item: `${siteURL}/speech-to-text` },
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
          <h1>Free Online Speech to Text</h1>
          <p>Dictate ideas, scripts, and voice notes directly into clean text in your browser.</p>
        </header>

        <SpeechToTextTool />

        <section className="tool-guide" aria-label="How it works">
          <div>
            <h2>How it works</h2>
            <ol>
              <li>Pick your spoken language (English, Chinese, Spanish, Japanese, and more) and click Start speaking.</li>
              <li>Talk naturally—words transcribe in real time while tracking your live word count and timer.</li>
              <li>Edit directly in the box, copy clean text, or export .txt and .md files in one click.</li>
            </ol>
          </div>
          <div>
            <h2>Best for</h2>
            <p>
              Ideal for drafting YouTube or TikTok scripts out loud, capturing quick voice notes without typing, and brainstorming essays faster than keyboard typing. Want background recording, AI cleanup, and a built-in teleprompter on your phone? Capture voice notes right inside ChillScript.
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
          <h2 className="tools-section-title">Related free tools</h2>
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
          slug="speech-to-text"
          title="Capture voice notes & videos in one AI library."
          body="Record voice memos, share TikToks, Reels, YouTube videos, or podcasts straight to ChillScript for clean transcripts and searchable notes."
        />
      </div>
    </MarketingShell>
  );
}
