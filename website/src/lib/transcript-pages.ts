import fs from "node:fs";
import path from "node:path";

export type TranscriptCategoryId = "mindset-health" | "creator-growth" | "ai-business";

export type TranscriptCategoryMeta = {
  id: TranscriptCategoryId;
  label: string;
  description: string;
};

export const TRANSCRIPT_CATEGORIES: TranscriptCategoryMeta[] = [
  {
    id: "mindset-health",
    label: "Mindset & Health",
    description: "Psychology, health, philosophy, and long-form interviews.",
  },
  {
    id: "creator-growth",
    label: "Creator & Growth",
    description: "Audience building, solo business, offers, and strategy.",
  },
  {
    id: "ai-business",
    label: "AI & Business",
    description: "Founders, tech, startups, and long-form interviews.",
  },
];

export type TranscriptHighlight = {
  timestamp: string;
  text: string;
  keySentence?: string;
};

export type TranscriptSummaryBullet = {
  label: string;
  detail: string;
};

export type TranscriptAISummary = {
  overview: string;
  bullets: TranscriptSummaryBullet[];
};

export type TranscriptSegmentPreview = {
  timestamp: string;
  speaker?: string;
  text: string;
};

export type TranscriptEntry = {
  slug: string;
  mode?: string;
  category?: TranscriptCategoryId;
  title: string;
  summary?: string;
  aiSummary?: TranscriptAISummary;
  creator: string;
  creatorBio?: string;
  platform: string;
  sourceUrl: string;
  publishedAt: string;
  durationHuman: string;
  estimatedWords: number;
  wpm: number;
  topTerms: string[];
  highlights: TranscriptHighlight[];
  previewSegments: TranscriptSegmentPreview[];
};

export type CreatorCluster = {
  slug: string;
  name: string;
  shortName: string;
  category: TranscriptCategoryId;
  bio?: string;
  count: number;
  latestPublishedAt: string;
  entries: TranscriptEntry[];
};

export type ContextualToolLink = {
  href: string;
  label: string;
};

export const transcriptArchiveCopy = {
  eyebrow: "Podcast transcripts",
  hubTitle: "Podcast transcripts.",
  hubDescription:
    "Searchable AI summaries and timestamped transcripts from top mindset, creator, and business shows.",
  tryPodcastTool: "Transcribe another podcast link →",
  backToHub: "All podcast transcripts",
  openEntry: "Read summary & transcript",
  emptyHub:
    "New podcast transcripts are being indexed. Use our free podcast transcript tool to transcribe any public episode link right now.",
  sourceCreditPrefix: "Original episode:",
  watchOriginal: "Listen on original source",
  highlightsHeading: "Notable quotes & timestamps",
  transcriptHeading: "Timestamped transcript",
  midCtaTitle: "Turn this episode into searchable notes & scripts.",
  midCtaBody:
    "Follow this show in ChillScript so new episodes arrive transcribed, search every quote with Chillo, and record in your own voice with the built-in teleprompter.",
  midCtaButton: "Try ChillScript Free (7 days)",
  continueInAppNotice:
    "Want the complete episode searchable on your phone? Follow this show and transcribe full episodes in one tap inside the ChillScript App (7-day free trial).",
  attributionNotice:
    "Transcript excerpt provided for research, accessibility, and study. All rights to the original audio belong to the respective creator and show. Verify names and quotes against the original recording.",
  moreTranscriptsHeading: "Related podcast transcripts",
  browseByCreatorHeading: "Browse by creator & podcast",
  relatedToolsHeading: "Try our free transcript tools",
} as const;

const DATA_DIR = path.join(process.cwd(), "src", "data", "transcripts");

export function creatorSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "creator";
}

export function resolveTranscriptCategory(entry: Pick<TranscriptEntry, "category" | "creator">): TranscriptCategoryId {
  if (entry.category === "ai-business" || entry.category === "creator-growth" || entry.category === "mindset-health") {
    return entry.category;
  }
  const c = (entry.creator || "").toLowerCase();
  if (/(lex fridman|dwarkesh|all-in|lenny|my first million|acquired|naval|founders|no priors|bg2|how i built this|ezra klein)/.test(c)) {
    return "ai-business";
  }
  if (/(colin and samir|alex hormozi|greg isenberg|dan koe)/.test(c)) {
    return "creator-growth";
  }
  return "mindset-health";
}

export function getCategoryLabel(category: TranscriptCategoryId): string {
  return TRANSCRIPT_CATEGORIES.find(c => c.id === category)?.label || "Podcasts";
}

export function getShortCreatorLabel(creator: string): string {
  if (creator === "The Joe Rogan Experience") return "Joe Rogan";
  if (creator === "On Purpose with Jay Shetty") return "Jay Shetty";
  if (creator === "Founders (David Senra)") return "Founders";
  if (creator === "The Knowledge Project (Shane Parrish)") return "Knowledge Project";
  if (creator === "BG2Pod (Brad Gerstner & Bill Gurley)") return "BG2Pod";
  if (creator === "The Shawn Ryan Show") return "Shawn Ryan";
  if (creator === "The Jordan B. Peterson Podcast") return "Jordan Peterson";
  if (creator === "How I Built This with Guy Raz") return "How I Built This";
  if (creator === "The Tucker Carlson Show") return "Tucker Carlson";
  if (creator === "The Ezra Klein Show") return "Ezra Klein";
  const m = creator.match(/\(([^)]+)\)/);
  if (m && m[1]) {
    const inner = m[1].trim();
    if (inner === "The Game") return "Alex Hormozi";
    if (inner === "The Startup Ideas Podcast") return "Greg Isenberg";
    return inner;
  }
  return creator;
}

export function extractGuestName(entry: Pick<TranscriptEntry, "title" | "creator">): string | null {
  const title = (entry.title || "").trim();
  const creatorLower = (entry.creator || "").toLowerCase();
  const patterns = [
    /\|\s*((?:Dr\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,3})\s*$/,
    /\b(?:with|w\/|ft\.?|feat\.?)\s+((?:Dr\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,3})(?=$|[|,:–—\-])/,
    /[—–]\s*((?:Dr\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,3})\s*$/,
  ];
  const blocked = /\b(full course|episode|part|reset|podcast|lessons|youtube|instagram|tiktok|claude|chatgpt|ai agents|new year|how to|why)\b/i;
  for (const re of patterns) {
    const m = title.match(re);
    const candidate = m?.[1]?.trim();
    if (!candidate) continue;
    if (blocked.test(candidate)) continue;
    if (creatorLower.includes(candidate.toLowerCase())) continue;
    return candidate;
  }
  return null;
}

export function getAllTranscriptEntries(): TranscriptEntry[] {
  if (!fs.existsSync(DATA_DIR)) return [];
  const files = fs.readdirSync(DATA_DIR).filter(name => name.endsWith(".json"));
  const entries: TranscriptEntry[] = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(DATA_DIR, file), "utf-8");
      const parsed = JSON.parse(raw) as TranscriptEntry;
      if (parsed?.slug && parsed?.title) entries.push(parsed);
    } catch {
      // Ignore malformed file
    }
  }
  return entries.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug));
}

export function getTranscriptBySlug(slug: string): TranscriptEntry | undefined {
  return getAllTranscriptEntries().find(entry => entry.slug === slug);
}

export function getAllCreatorClusters(): CreatorCluster[] {
  const bySlug = new Map<string, CreatorCluster>();
  for (const entry of getAllTranscriptEntries()) {
    const slug = creatorSlug(entry.creator);
    const existing = bySlug.get(slug);
    if (existing) {
      existing.entries.push(entry);
      existing.count += 1;
      if (entry.publishedAt > existing.latestPublishedAt) {
        existing.latestPublishedAt = entry.publishedAt;
      }
      if (!existing.bio && entry.creatorBio) existing.bio = entry.creatorBio;
    } else {
      bySlug.set(slug, {
        slug,
        name: entry.creator,
        shortName: getShortCreatorLabel(entry.creator),
        category: resolveTranscriptCategory(entry),
        bio: entry.creatorBio,
        count: 1,
        latestPublishedAt: entry.publishedAt,
        entries: [entry],
      });
    }
  }
  return Array.from(bySlug.values()).sort(
    (a, b) => b.count - a.count || b.latestPublishedAt.localeCompare(a.latestPublishedAt) || a.name.localeCompare(b.name)
  );
}

export function getCreatorClusterBySlug(slug: string): CreatorCluster | undefined {
  return getAllCreatorClusters().find(cluster => cluster.slug === slug);
}

export function getRelatedTranscriptEntries(entry: TranscriptEntry, limit = 6): TranscriptEntry[] {
  const all = getAllTranscriptEntries().filter(item => item.slug !== entry.slug);
  const myCreator = creatorSlug(entry.creator);
  const myTerms = new Set((entry.topTerms || []).map(t => t.toLowerCase()));

  return all
    .map(candidate => {
      let score = 0;
      if (creatorSlug(candidate.creator) === myCreator) score += 100;
      for (const term of candidate.topTerms || []) {
        if (myTerms.has(term.toLowerCase())) score += 8;
      }
      if (candidate.mode && candidate.mode === entry.mode) score += 4;
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score || b.candidate.publishedAt.localeCompare(a.candidate.publishedAt))
    .slice(0, limit)
    .map(item => item.candidate);
}

export function getContextualToolsForEntry(entry: TranscriptEntry): ContextualToolLink[] {
  const haystack = `${entry.title} ${entry.creator} ${entry.summary || ""} ${(entry.topTerms || []).join(" ")}`.toLowerCase();
  const links: ContextualToolLink[] = [];
  const add = (href: string, label: string) => {
    if (!links.some(l => l.href === href)) links.push({ href, label });
  };

  if (/\byoutube\b|\bshorts\b|\bthink media\b|\bvidiq\b|\bmrbeast\b|\bmonetiz/i.test(haystack)) {
    add("/youtube-transcript", "Free YouTube Transcript Generator");
    add("/youtube-shorts-transcript", "YouTube Shorts Transcript");
  }
  if (/\binstagram\b|\breels?\b|\bcarousel\b|\bbrock johnson\b/i.test(haystack)) {
    add("/instagram-reel-transcript", "Free Instagram Reels Transcript");
  }
  if (/\btiktok\b|\bshort-form\b|\bhook\b|\bviral\b|\bcreator\b/i.test(haystack)) {
    add("/tiktok-transcript", "Free TikTok Transcript Generator");
  }

  add("/podcast-summary-generator", "Free Podcast Summary & Transcript");
  add("/podcast-transcript", "Free Podcast Transcript Generator");
  add("/spotify-podcast-transcript", "Spotify Podcast Transcript");
  add("/apple-podcasts-transcript", "Apple Podcasts Transcript");
  add("/video-to-text", "Online Video Link to Text");
  if (links.length < 5) add("/youtube-transcript", "Free YouTube Transcript Generator");
  return links.slice(0, 5);
}
