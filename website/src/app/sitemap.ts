import type { MetadataRoute } from "next";
import { tools } from "@/lib/free-tools-copy";
import { siteURL } from "@/lib/free-tools-seo";
import { comparisons, guides } from "@/lib/seo-content";
import { getAllCreatorClusters, getAllTranscriptEntries } from "@/lib/transcript-pages";

export default function sitemap(): MetadataRoute.Sitemap {
  const entries = getAllTranscriptEntries();
  const creators = getAllCreatorClusters();
  const latestTranscriptDate = entries[0]?.publishedAt ? new Date(entries[0].publishedAt) : new Date();
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${siteURL}`, lastModified: now, changeFrequency: "weekly", priority: 1.0 },
    { url: `${siteURL}/tools`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteURL}/speech-to-text`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteURL}/podcast-rss-finder`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteURL}/words-to-minutes`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteURL}/transcripts`, lastModified: latestTranscriptDate, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteURL}/compare`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteURL}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteURL}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteURL}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteURL}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteURL}/delete-account`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];

  const toolPages: MetadataRoute.Sitemap = tools.map(tool => ({
    url: `${siteURL}/${tool.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  const comparisonPages: MetadataRoute.Sitemap = comparisons.map(item => ({
    url: `${siteURL}/compare/${item.slug}`,
    lastModified: now,
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const guidePages: MetadataRoute.Sitemap = guides.map(guide => ({
    url: `${siteURL}/guides/${guide.slug}`,
    lastModified: new Date(guide.updatedAt),
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const creatorPages: MetadataRoute.Sitemap = creators.map(cluster => ({
    url: `${siteURL}/transcripts/creator/${cluster.slug}`,
    lastModified: new Date(cluster.latestPublishedAt),
    changeFrequency: "weekly",
    priority: 0.75,
  }));

  const transcriptPages: MetadataRoute.Sitemap = entries.map(entry => ({
    url: `${siteURL}/transcripts/${entry.slug}`,
    lastModified: entry.publishedAt ? new Date(entry.publishedAt) : latestTranscriptDate,
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  return [
    ...staticPages,
    ...toolPages,
    ...comparisonPages,
    ...guidePages,
    ...creatorPages,
    ...transcriptPages,
  ];
}
