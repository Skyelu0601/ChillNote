import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { FreeTool, ToolDownload } from "@/components/free-tool";
import { tools, toolCopy as c } from "@/lib/free-tools-copy";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import { getAllTranscriptEntries } from "@/lib/transcript-pages";

export const dynamicParams = false;
export function generateStaticParams() {
  return tools.map(t => ({ tool: t.slug }));
}

type Props = { params: Promise<{ tool: string }> };

export async function generateMetadata({ params }: Props) {
  const slug = (await params).tool;
  const entry = tools.find(t => t.slug === slug);
  if (!entry) return {};
  return toolMetadata(entry.title, entry.description, `/${entry.slug}`);
}

export default async function ToolPage({ params }: Props) {
  const slug = (await params).tool;
  const tool = tools.find(t => t.slug === slug);
  if (!tool) notFound();

  const faqs = [...tool.faqs, ...c.commonFaqs];
  const relatedTools = [
    ...tools.filter(t => t.slug !== slug && t.category === tool.category),
    ...tools.filter(t => t.slug !== slug && t.category !== tool.category),
  ];
  const popularTranscripts = tool.category === "podcast" ? getAllTranscriptEntries().slice(0, 4) : [];

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: tool.title,
        url: `${siteURL}/${tool.slug}`,
        description: tool.description,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Any",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: c.nav, item: `${siteURL}/tools` },
          { "@type": "ListItem", position: 2, name: tool.name, item: `${siteURL}/${tool.slug}` },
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
          ‹ {c.back}
        </a>

        <header className="tools-hero">
          <h1>{tool.title}</h1>
          <p>{tool.intro}</p>
        </header>

        <FreeTool tool={tool} />

        {tool.steps.length > 0 && (
          <section className="tool-guide" aria-label={c.howItWorksTitle}>
            <div>
              <h2>{c.howItWorksTitle}</h2>
              <ol>
                {tool.steps.map(step => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <div>
              <h2>{c.bestForTitle}</h2>
              <p>{tool.bestFor}</p>
            </div>
          </section>
        )}

        {popularTranscripts.length > 0 && (
          <section className="tools-group" aria-labelledby="tool-popular-transcripts">
            <div className="apple-section-head">
              <h2 className="tools-section-title" id="tool-popular-transcripts">
                {c.popularTranscriptsTitle}
              </h2>
              <a className="apple-link" href="/transcripts">
                {c.popularTranscriptsViewAll} <ChevronRight size={15} aria-hidden />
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
          <h2 className="tools-section-title">{c.faq}</h2>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>

        <section className="tools-group">
          <h2 className="tools-section-title">{c.related}</h2>
          <div className="tools-compact-grid">
            {relatedTools.map(t => (
              <a className="tool-compact-card" key={t.slug} href={`/${t.slug}`}>
                <div>
                  <h3>{t.name}</h3>
                  <span>{t.shortTag}</span>
                </div>
                <ChevronRight size={17} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <ToolDownload slug={tool.slug} />
      </div>
    </MarketingShell>
  );
}
