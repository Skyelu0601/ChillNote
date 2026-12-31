import type { Metadata } from "next";
import Image from "next/image";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { AppleSymbol, GooglePlaySymbol } from "@/components/store-symbols";
import { copy } from "@/lib/copy";
import { attributedStoreLink } from "@/lib/links";
import { getAllTranscriptEntries } from "@/lib/transcript-pages";

export const metadata: Metadata = {
  title: "ChillScript — Videos and Podcasts, in Words",
  description:
    "Transcribe TikToks, Instagram Reels, YouTube videos, and podcasts in one tap. Follow favorite shows, search your library with Chillo, and record with a built-in teleprompter.",
  alternates: { canonical: "https://www.chillnoteai.com" },
};

function StorePills({ campaign = "hero" }: { campaign?: string }) {
  const h = copy.landing.hero;
  return (
    <div className="apple-cta-row">
      <a className="pill-primary" href={attributedStoreLink("appStore", "home", campaign)}>
        <AppleSymbol />
        <span>{h.ios}</span>
      </a>
      <a className="pill-secondary" href={attributedStoreLink("googlePlay", "home", campaign)}>
        <GooglePlaySymbol />
        <span>{h.android}</span>
      </a>
    </div>
  );
}

function PhoneFrame({
  src,
  alt,
  priority = false,
  className = "",
}: {
  src: string;
  alt: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={`iphone-bezel ${className}`.trim()}>
      <Image src={src} alt={alt} width={580} height={1256} priority={priority} />
    </div>
  );
}

export default function LandingPage() {
  const l = copy.landing;
  const digests = getAllTranscriptEntries().slice(0, 4);

  return (
    <MarketingShell>
      {/* HERO */}
      <section className="apple-hero">
        <div className="apple-hero-copy">
          <h1>{l.hero.title}</h1>
          <p>{l.hero.subtitle}</p>
          <StorePills />
          <p className="hero-trial-note">{l.hero.trialNote}</p>
          <a className="apple-link" href="/tools">
            {l.hero.webTool} <ChevronRight size={15} aria-hidden />
          </a>
        </div>

        <div className="hero-trio-stage" aria-label="ChillScript on iPhone">
          <div className="hero-trio">
            <PhoneFrame
              src="/assets/screens/inbox.png"
              alt="ChillScript Inbox with saved video transcripts"
              className="trio-side"
            />
            <PhoneFrame
              src="/assets/screens/transcript.png"
              alt="Clean spoken transcript inside ChillScript"
              priority
              className="trio-center"
            />
            <PhoneFrame
              src="/assets/screens/teleprompter.png"
              alt="Built-in teleprompter camera in ChillScript"
              className="trio-side"
            />
          </div>
        </div>
      </section>

      {/* CLEAN PRODUCT BENTO */}
      <section className="apple-bento" id="how-it-works">
        {/* Wide 1: Save & Follow */}
        <article className="apple-card apple-card-wide">
          <div className="apple-card-copy">
            <h2>{l.bento.follow.title}</h2>
            <p>{l.bento.follow.body}</p>
          </div>
          <div className="apple-card-phone">
            <PhoneFrame src="/assets/screens/following.png" alt={l.bento.follow.imageAlt} />
          </div>
        </article>

        {/* Split Pair: Chillo + AI Skills */}
        <div className="apple-card-pair">
          <article className="apple-card apple-card-tall">
            <div className="apple-card-copy">
              <h2>{l.bento.chillo.title}</h2>
              <p>{l.bento.chillo.body}</p>
            </div>
            <div className="apple-card-phone">
              <PhoneFrame src="/assets/screens/chillo.png" alt="Chillo searching across notes" />
            </div>
          </article>

          <article className="apple-card apple-card-tall">
            <div className="apple-card-copy">
              <h2>{l.bento.skills.title}</h2>
              <p>{l.bento.skills.body}</p>
            </div>
            <div className="apple-card-phone">
              <PhoneFrame src="/assets/screens/skills.png" alt="Creator AI Skills in ChillScript" />
            </div>
          </article>
        </div>

        {/* Wide 2: Teleprompter */}
        <article className="apple-card apple-card-wide">
          <div className="apple-card-copy">
            <h2>{l.bento.teleprompter.title}</h2>
            <p>{l.bento.teleprompter.body}</p>
          </div>
          <div className="apple-card-phone">
            <PhoneFrame src="/assets/screens/teleprompter.png" alt="Teleprompter recording view" />
          </div>
        </article>
      </section>

      {/* PODCAST NOTES */}
      {digests.length > 0 && (
        <section className="apple-notes-section">
          <div className="apple-section-head">
            <h2>{l.notes.title}</h2>
            <a className="apple-link" href="/transcripts">
              {l.notes.viewAll} <ChevronRight size={15} aria-hidden />
            </a>
          </div>
          <div className="apple-notes-grid">
            {digests.map(entry => (
              <a className="apple-note-card" key={entry.slug} href={`/transcripts/${entry.slug}`}>
                <span className="note-meta">
                  {entry.creator} · {entry.durationHuman} · ~{entry.estimatedWords.toLocaleString("en-US")} words
                </span>
                <h3>{entry.title}</h3>
                <span className="apple-link-inline">
                  Read transcript <ChevronRight size={14} aria-hidden />
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* CLOSING */}
      <section className="apple-closing">
        <h2>{l.closing.title}</h2>
        <p>{l.closing.body}</p>
        <StorePills campaign="closing" />
      </section>
    </MarketingShell>
  );
}
