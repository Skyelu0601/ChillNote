"use client";

import { ArrowUpRight } from "lucide-react";
import { AppleSymbol, GooglePlaySymbol } from "./store-symbols";
import { DesktopQRStrip } from "./desktop-qr-strip";
import { attributedStoreLink } from "@/lib/links";

function track(event: string, slug: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: slug, ...extra });
}

export function AppleDownloadCTA({
  slug,
  title = "Read any podcast in minutes.",
  subtitle = "Share any YouTube video, TikTok, Reel, or podcast straight to ChillScript for clean AI summaries and searchable transcripts.",
  showFreeToolLink = true,
}: {
  slug: string;
  title?: string;
  subtitle?: string;
  showFreeToolLink?: boolean;
}) {
  const campaign = slug.slice(0, 28);

  return (
    <section className="transcript-hub-closing" aria-label={title}>
      <h2>{title}</h2>
      <p>{subtitle}</p>
      <div className="apple-cta-row">
        <a
          className="pill-primary"
          href={attributedStoreLink("appStore", "transcript", campaign)}
          onClick={() => track("free_tool_download_clicked", slug, { platform: "ios" })}
        >
          <AppleSymbol />
          <span>App Store</span>
        </a>
        <a
          className="pill-secondary"
          href={attributedStoreLink("googlePlay", "transcript", campaign)}
          onClick={() => track("free_tool_download_clicked", slug, { platform: "android" })}
        >
          <GooglePlaySymbol />
          <span>Google Play</span>
        </a>
      </div>
      <div className="transcript-closing-meta">
        <span>7-day free trial · Cancel anytime</span>
        {showFreeToolLink && (
          <>
            <span aria-hidden>·</span>
            <a href="/podcast-transcript" className="transcript-copy-link">
              <span>Or try the free web tool</span>
              <ArrowUpRight size={13} aria-hidden />
            </a>
          </>
        )}
      </div>
      <DesktopQRStrip />
    </section>
  );
}
