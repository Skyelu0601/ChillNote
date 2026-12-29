import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import { comparisons, getComparisonBySlug } from "@/lib/seo-content";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return comparisons.map(item => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const page = getComparisonBySlug(slug);
  if (!page) return {};
  return toolMetadata(page.title, page.description, `/compare/${page.slug}`);
}

export default async function ComparisonDetailPage({ params }: Props) {
  const { slug } = await params;
  const page = getComparisonBySlug(slug);
  if (!page) notFound();

  const otherComparisons = comparisons.filter(item => item.slug !== page.slug);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: page.title,
        description: page.description,
        url: `${siteURL}/compare/${page.slug}`,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Compare", item: `${siteURL}/compare` },
          { "@type": "ListItem", position: 2, name: `ChillScript vs ${page.competitor}`, item: `${siteURL}/compare/${page.slug}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: page.faqs.map(([q, a]) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a },
        })),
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

        <a href="/compare" className="tool-back">‹ All comparisons</a>

        <header className="clean-article-head">
          <p className="note-meta">ChillScript vs {page.competitor}</p>
          <h1>{page.headline}</h1>
          <p className="clean-article-sub">{page.intro}</p>
        </header>

        <section className="clean-article-block" aria-label="Feature comparison">
          <h2>Side-by-side workflow comparison</h2>
          <div className="comparison-table-wrap">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th>Workflow</th>
                  <th>ChillScript</th>
                  <th>{page.competitor}</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map(row => (
                  <tr key={row.capability}>
                    <th scope="row">{row.capability}</th>
                    <td>{row.chillscript}</td>
                    <td>{row.competitor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="tool-guide" aria-label="Which tool fits best">
          <div>
            <h2>When ChillScript is the better fit</h2>
            <p>{page.whenChillScriptFits}</p>
          </div>
          <div>
            <h2>When {page.competitor} is the better fit</h2>
            <p>{page.whenCompetitorFits}</p>
          </div>
        </section>

        <ToolDownload
          slug={`compare_${page.slug}`}
          title={`Try ChillScript free for 7 days.`}
          body="Capture TikToks, Reels, YouTube videos, and podcasts in one tap, search with Chillo, and film with the built-in teleprompter on iOS and Android."
        />

        <section className="contextual-tools-strip" aria-label="Try free tools">
          <h2>Try our free browser tools (no sign-up)</h2>
          <div className="chip-links-row">
            {page.relatedTools.map(tool => (
              <a key={tool.href} href={tool.href} className="chip-link">
                <span>{tool.label}</span>
                <ChevronRight size={14} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <section className="tool-faq">
          <h2>FAQ</h2>
          {page.faqs.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>

        {otherComparisons.length > 0 && (
          <section className="tools-related">
            <h2>More comparisons</h2>
            <div className="chip-links-row">
              {otherComparisons.map(other => (
                <a key={other.slug} href={`/compare/${other.slug}`} className="chip-link">
                  <span>ChillScript vs {other.competitor}</span>
                  <ChevronRight size={14} aria-hidden />
                </a>
              ))}
            </div>
          </section>
        )}
      </article>
    </MarketingShell>
  );
}
