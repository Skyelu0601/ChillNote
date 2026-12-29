import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { ToolDownload } from "@/components/free-tool";
import { siteURL, toolMetadata } from "@/lib/free-tools-seo";
import { getGuideBySlug, guides } from "@/lib/seo-content";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return guides.map(guide => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return {};
  return toolMetadata(guide.title, guide.description, `/guides/${guide.slug}`);
}

export default async function GuideDetailPage({ params }: Props) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const otherGuides = guides.filter(item => item.slug !== guide.slug);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: guide.title,
        description: guide.description,
        datePublished: guide.updatedAt,
        dateModified: guide.updatedAt,
        url: `${siteURL}/guides/${guide.slug}`,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Guides", item: `${siteURL}/guides` },
          { "@type": "ListItem", position: 2, name: guide.title, item: `${siteURL}/guides/${guide.slug}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: guide.faqs.map(([q, a]) => ({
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

        <a href="/guides" className="tool-back">‹ All creator guides</a>

        <header className="clean-article-head">
          <p className="note-meta">{guide.eyebrow} · {guide.readTime} · Updated {guide.updatedAt}</p>
          <h1>{guide.title}</h1>
          <p className="clean-article-sub">{guide.intro}</p>
        </header>

        <div className="guide-body">
          {guide.sections.map(section => (
            <section key={section.heading} className="clean-article-block">
              <h2>{section.heading}</h2>
              {section.paragraphs.map(p => (
                <p key={p.slice(0, 32)}>{p}</p>
              ))}
              {section.bullets && (
                <ul>
                  {section.bullets.map(item => (
                    <li key={item.slice(0, 32)}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <section className="contextual-tools-strip" aria-label="Try these free tools">
          <h2>Tools mentioned in this guide</h2>
          <div className="chip-links-row">
            {guide.relatedTools.map(tool => (
              <a key={tool.href} href={tool.href} className="chip-link">
                <span>{tool.label}</span>
                <ChevronRight size={14} aria-hidden />
              </a>
            ))}
          </div>
        </section>

        <ToolDownload slug={`guide_${guide.slug}`} />

        <section className="tool-faq">
          <h2>FAQ</h2>
          {guide.faqs.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>

        {otherGuides.length > 0 && (
          <section className="tools-related">
            <h2>More creator guides</h2>
            <div className="apple-notes-grid">
              {otherGuides.map(other => (
                <a key={other.slug} href={`/guides/${other.slug}`} className="apple-note-card">
                  <span className="note-meta">{other.eyebrow} · {other.readTime}</span>
                  <h3>{other.title}</h3>
                  <span className="apple-link-inline">
                    Read guide <ChevronRight size={14} aria-hidden />
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}
      </article>
    </MarketingShell>
  );
}
