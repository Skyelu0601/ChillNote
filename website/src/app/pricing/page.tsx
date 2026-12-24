import type { Metadata } from "next";
import { Check } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { AppleSymbol, GooglePlaySymbol } from "@/components/store-symbols";
import { copy } from "@/lib/copy";
import { attributedStoreLink } from "@/lib/links";

export const metadata: Metadata = {
  title: "Pricing — ChillScript",
  description:
    "Try ChillScript free for 7 days on iOS and Android. Full access to video and podcast transcription, channel following, Chillo library AI, and teleprompter recording.",
};

type Plan = {
  name: string;
  badge: string;
  price: string;
  period: string;
  features: readonly string[];
  note?: string;
};

const plans: Plan[] = [copy.pricing.annual, copy.pricing.weekly];

export default function PricingPage() {
  return (
    <MarketingShell>
      <div className="subpage-container">
        <header className="subpage-hero">
          <h1>{copy.pricing.title}</h1>
          <p>{copy.pricing.subtitle}</p>
        </header>

        <section className="apple-pricing-grid two-up" aria-label="Plans">
          {plans.map((plan, idx) => (
            <article className={idx === 0 ? "apple-plan-card featured" : "apple-plan-card"} key={plan.name}>
              <div className="plan-top-row">
                <span className="plan-name">{plan.name}</span>
                <span className="plan-pill">{plan.badge}</span>
              </div>
              <p className="plan-price">{plan.price}</p>
              <p className="plan-period">{plan.period}</p>
              <ul>
                {plan.features.map(f => (
                  <li key={f}>
                    <Check size={15} aria-hidden />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {plan.note && <p className="plan-footnote">{plan.note}</p>}
            </article>
          ))}
        </section>

        <section className="apple-closing">
          <h2>{copy.pricing.downloadTitle}</h2>
          <div className="apple-cta-row">
            <a className="pill-primary" href={attributedStoreLink("appStore", "pricing", "plans")}>
              <AppleSymbol />
              <span>{copy.landing.hero.ios}</span>
            </a>
            <a className="pill-secondary" href={attributedStoreLink("googlePlay", "pricing", "plans")}>
              <GooglePlaySymbol />
              <span>{copy.landing.hero.android}</span>
            </a>
          </div>
        </section>
      </div>
    </MarketingShell>
  );
}
