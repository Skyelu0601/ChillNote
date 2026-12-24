import type { MetadataRoute } from "next";
import { tools } from "@/lib/free-tools-copy";
import { siteURL } from "@/lib/free-tools-seo";
import { getAllTranscriptEntries } from "@/lib/transcript-pages";
export default function sitemap(): MetadataRoute.Sitemap {
  const transcriptPaths = getAllTranscriptEntries().map(entry => `/transcripts/${entry.slug}`);
  return ["", "/pricing", "/privacy", "/delete-account", "/terms", "/tools", "/transcripts", ...tools.map(t => `/${t.slug}`), ...transcriptPaths].map(path => ({ url: `${siteURL}${path}`, changeFrequency: "monthly", priority: path === "" ? 1 : path === "/tools" || path === "/transcripts" || tools.some(t => path === `/${t.slug}`) ? 0.8 : path.startsWith("/transcripts/") ? 0.7 : 0.4 }));
}
