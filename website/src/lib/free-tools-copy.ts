export type ToolCategory = "video" | "podcast";

export type Tool = {
  slug: string;
  category: ToolCategory;
  name: string;
  shortTag: string;
  title: string;
  description: string;
  placeholder: string;
  intro: string;
  faqs: [string, string][];
};

export const tools: Tool[] = [
  {
    slug: "youtube-transcript",
    category: "video",
    name: "YouTube Transcript",
    shortTag: "Videos & interviews",
    title: "Free YouTube Transcript Generator",
    placeholder: "Paste a YouTube link (youtube.com/watch?v=...)",
    description:
      "Get a clean, searchable transcript from any public YouTube video link. Search keywords, strip timestamps, copy or export .txt and .md for free.",
    intro: "Turn any public YouTube video into clean, searchable text.",
    faqs: [
      [
        "Can I copy a YouTube transcript without timestamps?",
        "Yes. Toggle Timestamps off in the reader toolbar to copy or export clean paragraphs.",
      ],
      [
        "What if a YouTube video has no manual subtitles?",
        "The tool checks captions first and falls back to speech transcription on public videos within preview limits.",
      ],
    ],
  },
  {
    slug: "youtube-shorts-transcript",
    category: "video",
    name: "YouTube Shorts Transcript",
    shortTag: "Vertical Shorts",
    title: "Free YouTube Shorts Transcript Generator",
    placeholder: "Paste a YouTube Shorts link (youtube.com/shorts/...)",
    description:
      "Extract spoken text from any public YouTube Short in seconds. Read the exact hook, copy clean text, or save Shorts in ChillScript.",
    intro: "Extract the exact spoken hook and voiceover from any YouTube Short.",
    faqs: [
      [
        "Why doesn't YouTube show transcripts on Shorts?",
        "YouTube hides the transcript panel on vertical Shorts. Paste the youtube.com/shorts/ link here to read and copy the spoken words.",
      ],
      [
        "Does this work on music-only Shorts?",
        "It transcribes spoken dialogue and voiceovers; music-only or silent clips may not return text.",
      ],
    ],
  },
  {
    slug: "tiktok-transcript",
    category: "video",
    name: "TikTok Transcript",
    shortTag: "TikTok videos",
    title: "Free TikTok Transcript Generator",
    placeholder: "Paste a TikTok link (tiktok.com/... or vm.tiktok.com/...)",
    description:
      "Convert any public TikTok video link to text for free. Copy the spoken hook and full voiceover, search keywords, and export .txt or .md.",
    intro: "Get every spoken word from a public TikTok link.",
    faqs: [
      [
        "Do short vm.tiktok.com mobile share links work?",
        "Yes. Both full desktop URLs and short mobile share links (vm.tiktok.com or tiktok.com/t/) work.",
      ],
      [
        "Can I transcribe private TikToks?",
        "No. Only public TikTok videos are accessible.",
      ],
    ],
  },
  {
    slug: "instagram-reel-transcript",
    category: "video",
    name: "Instagram Reels Transcript",
    shortTag: "Reels & video posts",
    title: "Free Instagram Reels Transcript Generator",
    placeholder: "Paste an Instagram Reel link (instagram.com/reel/...)",
    description:
      "Get a clean text transcript from any public Instagram Reel URL. Copy spoken voiceovers, search quotes, and save Reels in ChillScript.",
    intro: "Copy the spoken voiceover from any public Instagram Reel.",
    faqs: [
      [
        "Which Instagram links are supported?",
        "Public Instagram Reel (/reel/) and video post (/p/) URLs are supported. Private accounts and Stories are not accessible.",
      ],
      [
        "Does it transcribe spoken audio or on-screen text?",
        "It transcribes spoken dialogue and voiceovers.",
      ],
    ],
  },
  {
    slug: "video-to-text",
    category: "video",
    name: "Video Link to Text",
    shortTag: "No file upload",
    title: "Free Online Video Link to Text Converter",
    placeholder: "Paste a YouTube, TikTok, Instagram Reel, or podcast link",
    description:
      "Convert online video and podcast links to text in your browser without uploading MP4 files. Supports YouTube, Shorts, TikTok, Reels, and podcasts.",
    intro: "Convert public video links to text—no MP4 upload needed.",
    faqs: [
      [
        "Do I need to upload a video or audio file?",
        "No. Paste a public link directly. Local audio and video file imports are supported in the ChillScript App.",
      ],
      [
        "Which export formats are available?",
        "One-click plain text copy, .txt, .md (Markdown for Notion/Obsidian), and .srt subtitles when timestamps exist.",
      ],
    ],
  },
  {
    slug: "podcast-transcript",
    category: "podcast",
    name: "Podcast Transcript",
    shortTag: "Apple, Spotify & RSS",
    title: "Free Podcast Transcript Generator",
    placeholder: "Paste an Apple Podcasts, Spotify, Pocket Casts, or Overcast link",
    description:
      "Generate a searchable transcript from a public podcast episode link. Search exact quotes, download Markdown notes, and follow shows in ChillScript.",
    intro: "Turn long podcast episodes into searchable, exportable text.",
    faqs: [
      [
        "Which podcast links work here?",
        "Public episode links from Apple Podcasts, Spotify (shows with public RSS feeds), Pocket Casts, Overcast, Podbean, Transistor, Simplecast, and YouTube.",
      ],
      [
        "What if a multi-hour episode times out?",
        "Browser previews have a processing time cap. Follow long shows directly inside the ChillScript App for full background transcription.",
      ],
    ],
  },
  {
    slug: "apple-podcasts-transcript",
    category: "podcast",
    name: "Apple Podcasts Transcript",
    shortTag: "Works on any device",
    title: "Free Apple Podcasts Transcript Generator",
    placeholder: "Paste an Apple Podcasts link (podcasts.apple.com/...)",
    description:
      "Read and copy Apple Podcasts episode transcripts in any browser—even on Windows or Android. Search keywords and export .txt or .md.",
    intro: "Read and export Apple Podcasts episodes in any browser.",
    faqs: [
      [
        "Can I use this on Windows or Android?",
        "Yes. Paste any public podcasts.apple.com link right in your browser—and ChillScript runs natively on both iOS and Android.",
      ],
      [
        "What if I paste a show link instead of an episode link?",
        "Show links without a specific ?i= episode ID automatically transcribe the latest public episode.",
      ],
    ],
  },
  {
    slug: "spotify-podcast-transcript",
    category: "podcast",
    name: "Spotify Podcast Transcript",
    shortTag: "Search & export .md",
    title: "Free Spotify Podcast Transcript Generator",
    placeholder: "Paste a Spotify episode link (open.spotify.com/episode/...)",
    description:
      "Get a searchable, copyable transcript from a Spotify podcast episode link. Search quotes, toggle timestamps, and export .txt or Markdown notes.",
    intro: "Search and export transcripts from Spotify podcast episode links.",
    faqs: [
      [
        "Why do some Spotify-exclusive shows fail?",
        "Most podcasts on Spotify use open RSS feeds and work cleanly. DRM-locked Spotify Originals without public RSS audio cannot be accessed externally.",
      ],
      [
        "Can I export to Notion or Obsidian?",
        "Yes. Use the .md button to download a clean Markdown note with title, creator, source URL, and paragraphs.",
      ],
    ],
  },
];

export type SampleTranscript = {
  title: string;
  author: string;
  sourceUrl: string;
  durationSec: number;
  transcript: string;
};

export const sampleTranscripts: Record<ToolCategory, SampleTranscript> = {
  podcast: {
    title: "The Deep Work Routine That Changed My Life",
    author: "Dan Koe",
    sourceUrl: "https://www.chillnoteai.com/transcripts/dan-koe-the-deep-work-routine-that-changed-my-life-1-hour",
    durationSec: 2040,
    transcript: [
      "[00:00] Most people don't have a focus problem. They have a clarity problem. When you sit down at your desk without knowing the single lever that moves your life forward, distraction becomes the rational choice.",
      "[01:14] Look at how an ordinary day goes. You wake up, check notifications before your feet hit the floor, and immediately rent out your attention to twenty other people's priorities.",
      "[02:38] The deep work routine that changed everything for me wasn't eight hours locked in a cabin. It was ninety uninterrupted minutes first thing in the morning—spent building one public piece of value.",
      "[04:05] Every high-leverage creator runs three blocks: fill your mind through books or podcasts, empty your mind by writing in your own words, and use your mind by shipping.",
    ].join("\n\n"),
  },
  video: {
    title: "Why 90% of Short-Form Hooks Fail in the First 2 Seconds",
    author: "Sample Clip",
    sourceUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    durationSec: 68,
    transcript: [
      "[00:00] Stop starting your videos with 'Hey guys, today I want to talk about...'—the viewer already scrolled past you in half a second.",
      "[00:09] Open on the tension or the counter-intuitive result first. Give people a clear reason to care in the very first sentence.",
      "[00:24] Write for the ear, not for an essay. Read your transcript out loud: if a sentence takes more than one breath, cut it in half.",
      "[00:41] Save every video that stops your scroll and read its spoken structure line by line. Writing your own script takes ten minutes instead of two hours.",
    ].join("\n\n"),
  },
};

export const universalTool: Tool = {
  slug: "tools",
  category: "video",
  name: "Free Transcript Tool",
  shortTag: "All platforms",
  title: "Free Video & Podcast Transcript Generator",
  placeholder: "Paste a YouTube, TikTok, Reel, Apple Podcasts, or Spotify link…",
  description:
    "Paste a public YouTube, Shorts, TikTok, Instagram Reel, Apple Podcasts, or Spotify episode link to read, search, and export its transcript for free.",
  intro: "YouTube, Shorts, TikTok, Reels, Apple Podcasts, and Spotify.",
  faqs: [],
};

export const toolCopy = {
  downloadLabel: "Download on",
  appStoreLabel: "App Store",
  googlePlayLabel: "Google Play",
  nav: "Free Tools",
  hubTitle: "Videos and podcasts, transcribed.",
  hubDescription: "YouTube, Shorts, TikTok, Reels, Apple Podcasts, and Spotify.",
  videoGroupTitle: "Video",
  podcastGroupTitle: "Podcast",
  popularTranscriptsTitle: "Popular podcast transcripts",
  popularTranscriptsViewAll: "All transcripts",
  back: "All tools",
  inputLabel: "Video or podcast URL",
  submit: "Transcribe",
  processing: "Transcribing audio…",
  trySampleAction: "Try sample",
  sampleBadge: "Sample",
  clearSample: "Clear",
  metaLine: "Free · No sign-up · 3 links/day",
  privacyLink: "Privacy",
  transcript: "Transcript",
  searchPlaceholder: "Search…",
  clearSearch: "Clear",
  timestampsOn: "Timestamps",
  timestampsOff: "Clean text",
  wordsUnit: "words",
  minReadUnit: "min read",
  matchesUnit: "matches",
  noMatches: "No matches.",
  copy: "Copy",
  copied: "Copied",
  downloadTxt: ".txt",
  downloadMd: ".md",
  downloadSrt: ".srt",
  exportedStatus: "Saved",
  copyFailed: "Copy failed.",
  disclaimer: "Auto-generated · Verify quotes against original audio.",
  faq: "FAQ",
  related: "All transcript tools",
  ctaTitle: "Save every transcript in ChillScript.",
  ctaBody: "Follow channels, search with Chillo, and record with the teleprompter. 7-day free trial.",
  ios: "Download for iOS",
  android: "Download for Android",
  copySource: "Copy source link",
  commonFaqs: [
    [
      "Is this transcript tool free?",
      "Yes—up to 3 public link previews per day with no account required, including search and .txt / .md / .srt export. The ChillScript iOS and Android App requires a subscription with a 7-day free trial.",
    ],
    [
      "Are transcripts stored on the website?",
      "No. Preview sessions stay in temporary memory for up to 30 minutes and are not saved to an account.",
    ],
  ] as [string, string][],
  errors: {
    invalid_url: "Paste a public YouTube, Shorts, TikTok, Reel, Apple Podcasts, or Spotify https:// URL.",
    invalid_request: "Could not process that request. Try again.",
    limit: "Daily free limit reached (3/day). Try ChillScript free for 7 days on iOS or Android.",
    busy: "Busy right now—please try again in a moment.",
    unavailable: "Temporarily unavailable. Try again shortly or use the ChillScript App.",
    transcript_failed: "Couldn't access a transcript for this link (private, DRM-locked, silent, or too long).",
    expired: "Session expired. Paste the link again.",
    timeout: "Timed out. Follow long podcast episodes directly in the ChillScript App.",
  },
};
