import Image from "next/image";
import { copy } from "@/lib/copy";
import { attributedStoreLink } from "@/lib/links";
import { StickyAppBanner } from "./sticky-app-banner";
import { Wordmark } from "./wordmark";

export function MarketingHeader() {
  return (
    <header className="marketing-header">
      <div className="marketing-header-inner">
        <a className="brand-lockup" href="/">
          <Image src="/assets/chillscript-logo.png" alt="" width={24} height={24} />
          <Wordmark />
        </a>
        <nav aria-label="Main navigation">
          <a href="/transcripts">{copy.nav.transcripts}</a>
          <a href="/tools">{copy.nav.tools}</a>
          <a className="nav-desktop-only" href="/pricing">{copy.nav.pricing}</a>
          <a className="nav-download" href={attributedStoreLink("appStore", "nav", "header")}>{copy.nav.getApp}</a>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="marketing-footer">
      <div className="marketing-footer-inner">
        <span>{copy.footer.copyright}</span>
        <nav aria-label="Footer navigation">
          <a href="/transcripts">{copy.nav.transcripts}</a>
          <a href="/tools">{copy.nav.tools}</a>
          <a href="/guides">Guides</a>
          <a href="/compare">Compare</a>
          <a href="/pricing">{copy.nav.pricing}</a>
          <a href="/privacy">{copy.nav.privacy}</a>
          <a href="/terms">{copy.nav.terms}</a>
          <a href="/delete-account">{copy.nav.deleteAccount}</a>
        </nav>
      </div>
    </footer>
  );
}

export function MarketingShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="site-shell">
      <MarketingHeader />
      {children}
      <MarketingFooter />
      <StickyAppBanner />
    </main>
  );
}
