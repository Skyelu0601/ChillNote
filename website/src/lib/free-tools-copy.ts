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
  bestFor: string;
  steps: string[];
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
    bestFor:
      "Ideal for long YouTube interviews, tutorials, product reviews, and creator breakdowns when you want exact quotes, searchable timestamps, or clean Markdown notes for Notion and Obsidian.",
    steps: [
      "Copy any public youtube.com/watch, youtu.be, or youtube.com/live link from desktop or mobile.",
      "Paste the link above—we check original captions first and fall back to speech transcription when subtitles are missing.",
      "Search inside the transcript, toggle timestamps off for clean paragraphs, or export .txt, .md, and .srt subtitles in one click.",
    ],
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
    bestFor:
      "Built for short-form creators studying 15–60 second YouTube Shorts hooks, pacing, and call-to-action structures—since YouTube's default player hides the transcript panel on vertical Shorts.",
    steps: [
      "Tap Share on any public YouTube Short and copy the youtube.com/shorts/ link.",
      "Paste it into the input above (mobile share text with a link is cleaned automatically).",
      "Read the opening hook line by line, copy the clean voiceover, or save it in ChillScript to rewrite in your own voice.",
    ],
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
    title: "Free TikTok Transcript & Video to Text (No Login)",
    placeholder: "Paste a TikTok link (tiktok.com/... or vm.tiktok.com/...)",
    description:
      "Turn any public TikTok video link into clean text in seconds—free, no login required. Copy the spoken hook and script, search keywords, or export .txt, .md, and .srt.",
    intro: "Get every spoken word from a public TikTok link.",
    bestFor:
      "Made for TikTok creators, UGC editors, and marketers who want to study viral hooks, pull exact quotes from talking-head clips, or turn saved TikTok inspiration into camera-ready scripts without rewatching on loop.",
    steps: [
      "Tap Share → Copy Link on any public TikTok video (full desktop links, vm.tiktok.com, vt.tiktok.com, and /t/ short links all work).",
      "Paste the link or mobile share text above and click Transcribe.",
      "Copy the clean voiceover or export .md / .srt—or share TikToks directly into the ChillScript App with one tap from the iOS/Android share sheet.",
    ],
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
    bestFor:
      "Designed for Instagram creators and social media strategists saving spoken Reels, storytelling frameworks, and creator tips into searchable text without screen-recording or manual typing.",
    steps: [
      "Tap the Share icon on any public Instagram Reel and select Copy Link (/reel/, /p/, and mobile /share/ links are supported).",
      "Paste the URL into the box above to extract the spoken dialogue.",
      "Search keywords, copy clean paragraphs, or use the ChillScript mobile share sheet to build a searchable library of your favorite Reels.",
    ],
    faqs: [
      [
        "Which Instagram links are supported?",
        "Public Instagram Reel (/reel/), mobile share (/share/reel/), and video post (/p/) URLs are supported. Private accounts and Stories are not accessible.",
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
    bestFor:
      "Perfect when you want fast browser transcription straight from a URL without downloading gigabyte MP4 files first—supporting YouTube, Shorts, TikTok, Instagram Reels, and public podcasts in one workspace.",
    steps: [
      "Copy any public video or podcast episode URL from YouTube, TikTok, Instagram, Apple Podcasts, or Spotify.",
      "Paste the link above—no sign-up, browser extension, or MP4 file upload required.",
      "Read with clickable search highlights, toggle timestamps on or off, and export plain text, Markdown (.md), or .srt subtitles.",
    ],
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
    slug: "audio-to-text",
    category: "podcast",
    name: "Audio to Text",
    shortTag: "Podcast & audio links",
    title: "Free Online Audio to Text Converter",
    placeholder: "Paste podcast, RSS, or YouTube link",
    description:
      "Convert public audio links, podcast episodes, and spoken clips into clean, searchable text for free. Toggle timestamps, search keywords, and export .txt, .md, or .srt.",
    intro: "Turn public podcast and audio links into clean, searchable text.",
    bestFor:
      "Built for researchers, journalists, students, and creators converting public podcast episodes, interviews, and online audio links into readable transcripts—no desktop software or sign-up needed.",
    steps: [
      "Copy any public Apple Podcasts, Spotify, RSS feed, Pocket Casts, Overcast, or YouTube audio link.",
      "Paste it above to transcribe the spoken audio online—no account or software install required.",
      "Search keywords, copy clean paragraphs without timestamps, or download .txt, .md, and .srt files. Need local MP3/M4A file uploads? Import files straight in the ChillScript App.",
    ],
    faqs: [
      [
        "Can I convert local MP3 or voice memo files to text?",
        "This browser tool converts public audio and podcast links without uploads. To import local MP3, M4A, WAV, or Apple Voice Memos files directly, use the ChillScript iOS or Android App (7-day free trial).",
      ],
      [
        "Which export formats does Audio to Text support?",
        "One-click plain text copy plus .txt, .md (Markdown for Notion and Obsidian), and .srt subtitle downloads.",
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
    bestFor:
      "Built for researchers, founders, and creators pulling exact timestamped quotes from hour-long podcast interviews across Apple Podcasts, Spotify, Pocket Casts, Overcast, and open RSS feeds.",
    steps: [
      "Copy an episode link from Apple Podcasts, Spotify, Pocket Casts, Overcast, or an open RSS feed.",
      "Paste it above to resolve the public audio and generate a timestamped transcript.",
      "Search topics inside the episode, export Markdown notes, or follow the show in ChillScript so every new episode arrives ready to read.",
    ],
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
    bestFor:
      "Useful when Apple Podcasts doesn't allow full-episode copy/export or when you want to read and export an Apple Podcasts episode as clean Markdown on Windows, Mac, or Android.",
    steps: [
      "Open any episode in Apple Podcasts, tap Share, and copy the podcasts.apple.com link.",
      "Paste the link above (even with the episode title attached in the copied text).",
      "Search quotes, hide timestamps for clean reading, and download .txt, .md, or .srt files immediately.",
    ],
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
    slug: "podcast-summary-generator",
    category: "podcast",
    name: "Podcast Summary & Transcript",
    shortTag: "Key points & full text",
    title: "Free Podcast Summary & Transcript Generator",
    placeholder: "Paste an Apple Podcasts, Spotify, Pocket Casts, or RSS link",
    description:
      "Turn any public podcast episode link into a clean, searchable transcript and browse 220+ AI podcast summaries from top shows—free, no sign-up.",
    intro: "Turn long podcast episodes into clean notes you can scan in minutes.",
    bestFor:
      "Built for busy founders, students, and creators who want the key ideas and exact quotes from 2-hour podcasts without listening end-to-end—paste any public link below or browse our 220+ ready-made AI episode summaries.",
    steps: [
      "Copy any public Apple Podcasts, Spotify, Pocket Casts, Overcast, or RSS episode link.",
      "Paste it above to generate a clean, searchable transcript you can scan by keyword or export to Notion and Obsidian (.md).",
      "Share any episode straight to the ChillScript App for full AI summaries, speaker separation, and instant Q&A with Chillo.",
    ],
    faqs: [
      [
        "How can I summarize a long podcast episode quickly?",
        "Browse our 220+ ready-made AI summaries of top shows below, paste a public link above for a searchable web transcript, or share any episode directly into the ChillScript App for automatic AI summaries.",
      ],
      [
        "Does it work with both Spotify and Apple Podcasts links?",
        "Yes. Public episodes from Apple Podcasts, Spotify (shows with open RSS feeds), Pocket Casts, Overcast, and YouTube all work.",
      ],
    ],
  },
  {
    slug: "spotify-podcast-transcript",
    category: "podcast",
    name: "Spotify Podcast Transcript",
    shortTag: "Search & export .md",
    title: "Free Spotify Podcast Transcript & Export (No Sign-Up)",
    placeholder: "Paste a Spotify episode link (open.spotify.com/episode/...)",
    description:
      "Get a searchable, copyable transcript from any public Spotify podcast episode link—free, no sign-up. Toggle timestamps and export .txt or Markdown notes.",
    intro: "Search and export transcripts from Spotify podcast episode links.",
    bestFor:
      "Made for listeners who want to copy, search, and export Spotify podcast transcripts to Notion, Obsidian, or content drafts—something Spotify's built-in reader restricts.",
    steps: [
      "Tap Share → Copy Link on any public Spotify podcast episode (open.spotify.com/episode/... or spotify.link/...).",
      "Paste the link above—we locate the show's public RSS audio and build a clean timestamped transcript.",
      "Copy paragraphs or export .md for your notes, or follow the podcast in ChillScript for automatic new-episode transcripts.",
    ],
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
    durationSec: 260,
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
    "Convert YouTube, Shorts, TikTok, Instagram Reels, Apple Podcasts, and Spotify links to clean text for free—no sign-up. Search quotes and export .txt, .md, or .srt.",
  intro: "YouTube, Shorts, TikTok, Reels, Apple Podcasts, and Spotify.",
  bestFor:
    "Paste any public video or podcast episode link from desktop or mobile to read, search, and export clean text without uploading files.",
  steps: [
    "Copy any public YouTube, Shorts, TikTok, Instagram Reel, Apple Podcasts, Spotify, or RSS link.",
    "Paste it above (mobile share text with a link is extracted automatically).",
    "Search quotes, copy clean text, or download .txt, .md, and .srt subtitles.",
  ],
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
  howItWorksTitle: "How it works",
  bestForTitle: "Best for",
  ctaTitle: "Save every transcript in ChillScript.",
  ctaBody: "Share any YouTube video, TikTok, Reel, or podcast straight to ChillScript for clean AI summaries and searchable transcripts.",
  limitCtaTitle: "You’ve used today’s 3 free web previews.",
  limitCtaBody:
    "Keep going in the ChillScript App—just share any TikTok, Reel, YouTube video, or podcast straight from your phone for instant transcripts. 7-day free trial.",
  postCopyNudge:
    "Faster on mobile: share any TikTok, Reel, YouTube video, or podcast straight to ChillScript—no link copying needed.",
  failureCtaTitle: "Try this link directly in the ChillScript App.",
  failureCtaBody:
    "Share straight from TikTok, YouTube, Instagram, or Apple Podcasts for full background processing, longer episodes, and your searchable library.",
  qrHeading: "Scan with your phone",
  qrCaption: "Point your camera to install ChillScript directly on iPhone or Android.",
  ios: "Download for iOS",
  android: "Download for Android",
  copySource: "Copy source link",
  commonFaqs: [
    [
      "Is this transcript tool free?",
      "Yes—up to 3 successful public link previews per day with no account required (failed attempts don't consume your 3/day quota), including search and .txt / .md / .srt export. The ChillScript iOS and Android App includes a 7-day free trial.",
    ],
    [
      "Are transcripts stored on the website?",
      "No. Preview sessions stay in temporary memory for up to 30 minutes and are not saved to an account.",
    ],
  ] as [string, string][],
  errors: {
    invalid_url:
      "Paste a public YouTube, Shorts, TikTok, Instagram Reel, Apple Podcasts, Spotify, or RSS link (copied share text works too).",
    invalid_request: "Could not process that request. Try again.",
    limit: "Daily free limit reached (3/day). Continue with a 7-day free trial in the ChillScript App on iOS or Android.",
    busy: "High traffic right now—please try again in a few seconds.",
    unavailable: "Temporarily unavailable. Try again shortly or open the link in the ChillScript App.",
    private_or_unavailable:
      "This video is private, login-gated, or restricted from browser preview. Try sharing it directly into the ChillScript App.",
    live_stream: "Live streams can't be transcribed while broadcasting. Try again after the stream finishes.",
    podcast_exclusive:
      "This podcast episode is DRM-locked without a public RSS feed, so browser tools can't access its audio.",
    too_long:
      "This link exceeds the browser preview size limit. Follow or import long episodes directly in the ChillScript App.",
    no_speech: "No spoken dialogue or readable captions were detected in this clip.",
    transcript_failed:
      "Couldn't extract a transcript for this link in the browser preview. Try sharing it directly in the ChillScript App.",
    expired: "Session expired. Paste the link again.",
    timeout: "Browser preview timed out. Follow long episodes in the ChillScript App for full background transcription.",
  },
};
