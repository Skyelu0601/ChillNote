import fs from "node:fs";
import path from "node:path";

export type TranscriptHighlight = {
  timestamp: string;
  text: string;
  keySentence?: string;
};

export type TranscriptSegmentPreview = {
  timestamp: string;
  text: string;
};

export type TranscriptEntry = {
  slug: string;
  mode?: string;
  title: string;
  summary?: string;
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

export const transcriptArchiveCopy = {
  eyebrow: "Podcast transcripts",
  hubTitle: "Popular podcast transcripts.",
  hubDescription:
    "Read timestamped transcripts and verbatim quotes from top creator, business, and mindset podcasts—or transcribe any episode link with our free podcast transcript tool.",
  tryPodcastTool: "Transcribe another podcast link →",
  backToHub: "All podcast transcripts",
  openEntry: "Read transcript",
  emptyHub:
    "New podcast transcripts are being indexed. Use our free podcast transcript tool to transcribe any public episode link right now.",
  sourceCreditPrefix: "Original episode:",
  watchOriginal: "Listen on original source",
  highlightsHeading: "Notable quotes & timestamps",
  transcriptHeading: "Timestamped transcript",
  continueInAppNotice:
    "Want the complete episode searchable on your phone? Follow this show and transcribe full episodes in one tap inside the ChillScript App (7-day free trial).",
  attributionNotice:
    "Transcript excerpt provided for research, accessibility, and study. All rights to the original audio belong to the respective creator and show. Verify names and quotes against the original recording.",
  moreTranscriptsHeading: "More podcast transcripts",
} as const;

const DATA_DIR = path.join(process.cwd(), "src", "data", "transcripts");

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
