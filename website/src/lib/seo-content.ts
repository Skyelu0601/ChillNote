export type ComparisonRow = {
  capability: string;
  chillscript: string;
  competitor: string;
};

export type ComparisonPage = {
  slug: string;
  competitor: string;
  title: string;
  headline: string;
  description: string;
  intro: string;
  whenCompetitorFits: string;
  whenChillScriptFits: string;
  rows: ComparisonRow[];
  relatedTools: { href: string; label: string }[];
  faqs: [string, string][];
};

export type GuideSection = {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
};

export type GuidePage = {
  slug: string;
  eyebrow: string;
  title: string;
  description: string;
  intro: string;
  readTime: string;
  updatedAt: string;
  sections: GuideSection[];
  relatedTools: { href: string; label: string }[];
  faqs: [string, string][];
};

export const comparisons: ComparisonPage[] = [
  {
    slug: "otter-alternative",
    competitor: "Otter.ai",
    title: "ChillScript vs Otter.ai — Best Otter Alternative for Creators",
    headline: "ChillScript vs Otter.ai for video & podcast creators.",
    description:
      "Compare ChillScript and Otter.ai. See why creators choose ChillScript for one-tap TikTok, YouTube, Reels, and podcast transcription, Chillo AI library search, and a built-in teleprompter.",
    intro:
      "Otter.ai was built for Zoom and Google Meet calls. ChillScript is built from the ground up for creators who turn TikToks, Instagram Reels, YouTube videos, podcasts, and voice notes into camera-ready scripts.",
    whenCompetitorFits:
      "Choose Otter.ai if your primary workflow is joining live Zoom, Teams, or Google Meet calls with a calendar bot and sharing corporate meeting summaries with teammates.",
    whenChillScriptFits:
      "Choose ChillScript if you study short-form videos, follow YouTube channels and podcasts, want to search across all your saved research with Chillo, draft scripts in your own voice, and film immediately with a built-in teleprompter.",
    rows: [
      {
        capability: "Primary workflow",
        chillscript: "Creator research → searchable library → script → teleprompter",
        competitor: "Live business meetings & team call notes",
      },
      {
        capability: "One-tap TikTok, Reels & YouTube link import",
        chillscript: "Native iOS/Android share sheet + free browser tools",
        competitor: "Designed for live calls & uploaded audio/video files",
      },
      {
        capability: "Follow podcasts & YouTube channels",
        chillscript: "Built-in Following tab surfaces new episodes ready to transcribe",
        competitor: "Not built for creator channel or podcast RSS tracking",
      },
      {
        capability: "Scriptwriting & creator AI Skills",
        chillscript: "10+ Creator AI Skills + Custom Skills trained on your notes",
        competitor: "Meeting action items & meeting chat",
      },
      {
        capability: "Built-in teleprompter camera",
        chillscript: "Yes — open any draft and record on iPhone or Android",
        competitor: "No teleprompter camera",
      },
      {
        capability: "Free browser link preview",
        chillscript: "Yes — transcribe public video & podcast links without sign-up",
        competitor: "Account required",
      },
    ],
    relatedTools: [
      { href: "/youtube-transcript", label: "Free YouTube Transcript Generator" },
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/podcast-transcript", label: "Free Podcast Transcript Generator" },
      { href: "/video-to-text", label: "Online Video Link to Text" },
    ],
    faqs: [
      [
        "Is ChillScript a good Otter.ai alternative for podcasts and YouTube videos?",
        "Yes. Instead of downloading MP3 or MP4 files to upload, you can share a public link from YouTube, Apple Podcasts, Spotify, TikTok, or Instagram Reels straight into ChillScript—or preview it in our free browser tool.",
      ],
      [
        "Does ChillScript record Zoom or Teams meetings automatically?",
        "No. ChillScript focuses on solo creators, writers, and researchers capturing voice notes, videos, and podcasts rather than joining corporate video calls as a meeting bot.",
      ],
    ],
  },
  {
    slug: "notta-alternative",
    competitor: "Notta",
    title: "ChillScript vs Notta — Creator-First Video & Podcast Alternative",
    headline: "ChillScript vs Notta for turning inspiration into scripts.",
    description:
      "Looking for a Notta alternative built for TikTok, Instagram Reels, YouTube, and podcasts? Compare ChillScript's mobile share sheet, Chillo search, and built-in teleprompter.",
    intro:
      "Notta covers general meeting notes and audio-to-text conversion. ChillScript focuses specifically on the creator pipeline: saving inspiration from social feeds and podcasts, organizing ideas, writing scripts, and filming with a teleprompter.",
    whenCompetitorFits:
      "Choose Notta if you need bilingual corporate meeting transcription, calendar bots, or team-wide meeting workspaces.",
    whenChillScriptFits:
      "Choose ChillScript if you want one-tap link capture from TikTok, Reels, YouTube, and podcasts on iPhone or Android, plus AI script drafting and a teleprompter in one focused app.",
    rows: [
      {
        capability: "Designed for",
        chillscript: "Video creators, podcasters & solo researchers",
        competitor: "Business meetings & general transcription teams",
      },
      {
        capability: "Mobile share-sheet capture",
        chillscript: "Share directly from TikTok, Instagram, YouTube & Apple Podcasts",
        competitor: "Primarily file upload, web URL, or live meeting recording",
      },
      {
        capability: "Library-wide AI search",
        chillscript: "Chillo searches across every saved transcript & voice note",
        competitor: "Per-meeting summaries and Q&A",
      },
      {
        capability: "Channel & podcast following",
        chillscript: "Follow favorite shows and transcribe new episodes in one tap",
        competitor: "Manual upload or link entry per episode",
      },
      {
        capability: "Filming workflow",
        chillscript: "Built-in teleprompter camera view",
        competitor: "No filming teleprompter",
      },
    ],
    relatedTools: [
      { href: "/video-to-text", label: "Online Video Link to Text" },
      { href: "/instagram-reel-transcript", label: "Instagram Reels Transcript" },
      { href: "/apple-podcasts-transcript", label: "Apple Podcasts Transcript" },
      { href: "/spotify-podcast-transcript", label: "Spotify Podcast Transcript" },
    ],
    faqs: [
      [
        "Can I try ChillScript before subscribing?",
        "Yes. You can test public video and podcast links for free on our website with no sign-up, and the ChillScript iOS and Android App includes a 7-day free trial.",
      ],
      [
        "Can I export my transcripts to Notion or Obsidian?",
        "Yes. Both the free browser tools (.txt, .md, .srt) and the mobile app support clean Markdown and full library export.",
      ],
    ],
  },
  {
    slug: "turboscribe-alternative",
    competitor: "TurboScribe",
    title: "ChillScript vs TurboScribe — Mobile & Social Link Alternative",
    headline: "ChillScript vs TurboScribe when you live on mobile & social feeds.",
    description:
      "Compare ChillScript and TurboScribe. Skip downloading MP4 files—save TikTok, Instagram Reels, YouTube, and podcast links directly on your phone and turn them into scripts.",
    intro:
      "TurboScribe is a strong browser utility for uploading local audio and video files. ChillScript removes the file-downloading step for public social and podcast links—and takes you all the way from raw transcript to finished script and recorded video.",
    whenCompetitorFits:
      "Choose TurboScribe if you work mainly on desktop with large local audio/video recordings (MP3, WAV, MP4) and only need raw file-to-text conversion.",
    whenChillScriptFits:
      "Choose ChillScript if your best ideas come from scrolling TikTok, Instagram Reels, YouTube, and podcasts—and you want a mobile-first library, AI scriptwriting, and teleprompter in one place.",
    rows: [
      {
        capability: "No-download social link capture",
        chillscript: "Paste or share TikTok, Reels, YouTube, Shorts & podcast links directly",
        competitor: "Primarily local file upload workflow",
      },
      {
        capability: "Native iOS & Android app",
        chillscript: "Full native iPhone & Android apps with offline access & share sheet",
        competitor: "Browser-first web tool",
      },
      {
        capability: "From transcript to script",
        chillscript: "Creator AI Skills, hooks, captions & custom prompts",
        competitor: "Export raw transcript files",
      },
      {
        capability: "Record while reading",
        chillscript: "Built-in teleprompter camera",
        competitor: "Not included",
      },
      {
        capability: "Free web preview without login",
        chillscript: "Up to 3 public link previews/day with .txt, .md & .srt export",
        competitor: "Account required",
      },
    ],
    relatedTools: [
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/instagram-reel-transcript", label: "Instagram Reels Transcript" },
      { href: "/youtube-shorts-transcript", label: "YouTube Shorts Transcript" },
      { href: "/video-to-text", label: "Online Video Link to Text" },
    ],
    faqs: [
      [
        "Do I need to download a TikTok or Reel MP4 before transcribing?",
        "No. Paste the public share link into our free browser tool or use the native share button on your phone to send it straight to ChillScript.",
      ],
      [
        "Does ChillScript also support local voice notes?",
        "Yes. Inside the ChillScript iOS and Android App you can record voice memos directly and turn spoken thoughts into clean notes and scripts.",
      ],
    ],
  },
  {
    slug: "captions-alternative",
    competitor: "Captions",
    title: "ChillScript vs Captions — Research, Scripting & Teleprompter Alternative",
    headline: "ChillScript vs Captions for creators who start from real ideas.",
    description:
      "Compare ChillScript and Captions. See how ChillScript helps you save research from TikTok, YouTube, and podcasts, write natural scripts in your own voice, and film with a teleprompter.",
    intro:
      "Captions shines in post-production editing—auto subtitles, eye-contact fixes, and video effects after you film. ChillScript owns the pre-production half that decides whether a video performs: capturing great source ideas, studying hooks, writing natural scripts, and filming smoothly.",
    whenCompetitorFits:
      "Choose Captions when you already have recorded footage and want stylized on-screen captions, AI avatars, or post-production video editing effects.",
    whenChillScriptFits:
      "Choose ChillScript when your bottleneck is figuring out what to say: collecting hooks from TikTok/Reels/YouTube/podcasts, searching your library with Chillo, drafting scripts in your voice, and recording with a clean teleprompter.",
    rows: [
      {
        capability: "Core strength",
        chillscript: "Idea capture → transcript library → scriptwriting → teleprompter",
        competitor: "Post-production video editing, stylized captions & AI effects",
      },
      {
        capability: "Save & transcribe inspiration links",
        chillscript: "One-tap import from TikTok, Reels, YouTube & podcasts",
        competitor: "Focused on editing your own uploaded/recorded clips",
      },
      {
        capability: "Cross-note AI research",
        chillscript: "Chillo searches across all your saved transcripts and voice notes",
        competitor: "Per-video editing workspace",
      },
      {
        capability: "Teleprompter recording",
        chillscript: "Built-in teleprompter directly connected to your script drafts",
        competitor: "Includes teleprompter inside camera studio",
      },
      {
        capability: "Works together?",
        chillscript: "Great pre-production companion — export your filmed clip to any editor",
        competitor: "Great post-production layer after filming",
      },
    ],
    relatedTools: [
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/youtube-shorts-transcript", label: "YouTube Shorts Transcript" },
      { href: "/instagram-reel-transcript", label: "Instagram Reels Transcript" },
      { href: "/guides/ai-teleprompter-workflow-for-creators", label: "Creator Teleprompter Workflow Guide" },
    ],
    faqs: [
      [
        "Can I use ChillScript alongside CapCut or Captions?",
        "Yes—many creators use ChillScript to collect inspiration transcripts, draft hooks/scripts, and record raw talking-head takes with the teleprompter, then polish captions or B-roll in their favorite video editor.",
      ],
      [
        "Is ChillScript available on both iPhone and Android?",
        "Yes. ChillScript runs natively on both iOS (App Store) and Android (Google Play) with cloud sync across devices.",
      ],
    ],
  },
];

export const guides: GuidePage[] = [
  {
    slug: "how-to-transcribe-tiktok-video-to-script",
    eyebrow: "Creator workflow",
    title: "How to Transcribe a TikTok Video and Turn It Into Your Own Script",
    description:
      "Step-by-step guide to extracting the exact spoken hook from any public TikTok video, analyzing its structure, and rewriting an original script in your own voice.",
    intro:
      "Rewatching a 45-second TikTok ten times to take notes kills your creative momentum. Reading the spoken transcript line by line lets you see why a hook worked in seconds—and write something original much faster.",
    readTime: "4 min read",
    updatedAt: "2026-12-29",
    sections: [
      {
        heading: "1. Copy the TikTok link (no MP4 download needed)",
        paragraphs: [
          "Open any public TikTok video, tap Share, and choose Copy Link. Both full desktop URLs and short mobile links like vm.tiktok.com or tiktok.com/t/ work directly—there's no need to use sketchy watermark-removal downloaders.",
        ],
      },
      {
        heading: "2. Extract the spoken transcript cleanly",
        paragraphs: [
          "Paste the link into the free TikTok Transcript Generator to read every spoken word in your browser, toggle timestamps off for clean reading, or export Markdown (.md) for Notion and Obsidian.",
          "If you save inspiration daily on your phone, sharing the TikTok straight into the ChillScript App transcribes and files it in one tap without switching apps.",
        ],
      },
      {
        heading: "3. Reverse-engineer the structure—never copy word-for-word",
        paragraphs: [
          "Once the words are on screen, break the transcript into three parts so you can apply the structure to your own story and expertise:",
        ],
        bullets: [
          "Opening 2 seconds (first 8–15 words): What tension, mistake, or counter-intuitive outcome stopped the scroll?",
          "Proof & pacing: How many seconds pass before the creator shows an example, number, or concrete step?",
          "Spoken rhythm: Notice short, breath-sized sentences—great scripts read like speech, not essays.",
        ],
      },
      {
        heading: "4. Draft in your voice and film with a teleprompter",
        paragraphs: [
          "Inside ChillScript, use your own saved transcripts and voice notes with Creator AI Skills to outline a fresh angle, then open the draft straight in the built-in teleprompter camera to record in one take.",
        ],
      },
    ],
    relatedTools: [
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/youtube-shorts-transcript", label: "YouTube Shorts Transcript" },
      { href: "/instagram-reel-transcript", label: "Instagram Reels Transcript" },
      { href: "/video-to-text", label: "Online Video Link to Text" },
    ],
    faqs: [
      [
        "Can I transcribe a TikTok video on iPhone or Android without downloading the video?",
        "Yes. Use our free browser TikTok Transcript Generator or tap Share → ChillScript inside the TikTok mobile app.",
      ],
      [
        "Does transcribing a TikTok include timestamps?",
        "Yes, when timed captions or segments are available you can keep timestamps on, hide them for clean copy, or export .srt subtitles.",
      ],
    ],
  },
  {
    slug: "how-to-turn-podcasts-into-scripts",
    eyebrow: "Podcast research",
    title: "How to Turn 1-Hour Podcasts Into Searchable Notes & Short-Form Scripts",
    description:
      "Learn how to transcribe Apple Podcasts, Spotify, and YouTube interviews into timestamped notes, find the highest-signal quotes fast, and repurpose insights into original content.",
    intro:
      "Podcasts are packed with the highest-density ideas on the internet—but audio is painfully hard to search, quote accurately, or revisit weeks later. Turning episodes into searchable text unlocks hours of research in minutes.",
    readTime: "4 min read",
    updatedAt: "2026-12-29",
    sections: [
      {
        heading: "1. Grab a public episode link from Apple Podcasts, Spotify, or YouTube",
        paragraphs: [
          "Most top podcasts distribute over open RSS feeds. Copy the episode share link from Apple Podcasts, Spotify, Pocket Casts, Overcast, or the YouTube video version.",
        ],
      },
      {
        heading: "2. Generate a timestamped transcript and search by keyword",
        paragraphs: [
          "Use our free Podcast Transcript Generator (or browse our Popular Podcast Transcripts library) to jump straight to exact quotes using the built-in keyword search bar instead of scrubbing a 90-minute progress bar.",
        ],
      },
      {
        heading: "3. Build a permanent library you can actually query later",
        paragraphs: [
          "Single transcripts are useful once; a searchable library compounds over months. In ChillScript, follow your favorite podcasts and YouTube channels so new episodes appear automatically—then ask Chillo across your entire library whenever you need a quote, stat, or story.",
        ],
        bullets: [
          "Verify exact wording and timestamps before citing any guest or study.",
          "Combine two quotes from different episodes with your own experience for an original commentary script.",
          "Export clean Markdown (.md) notes anytime for long-form newsletters or Notion wikis.",
        ],
      },
    ],
    relatedTools: [
      { href: "/podcast-transcript", label: "Free Podcast Transcript Generator" },
      { href: "/apple-podcasts-transcript", label: "Apple Podcasts Transcript" },
      { href: "/spotify-podcast-transcript", label: "Spotify Podcast Transcript" },
      { href: "/transcripts", label: "Browse Popular Podcast Transcripts" },
    ],
    faqs: [
      [
        "Can I transcribe Apple Podcasts episodes on Windows or Android?",
        "Yes. Paste any public podcasts.apple.com link into our free Apple Podcasts Transcript tool in any browser, or use the ChillScript Android App.",
      ],
      [
        "Why do some Spotify episodes fail to transcribe?",
        "Most shows on Spotify use open RSS feeds and work seamlessly; only DRM-locked Spotify Originals without public RSS audio are restricted.",
      ],
    ],
  },
  {
    slug: "how-to-transcribe-instagram-reels",
    eyebrow: "Instagram workflow",
    title: "How to Transcribe Instagram Reels to Text for Free (No Screen Recording)",
    description:
      "Extract spoken voiceovers from public Instagram Reels links in seconds. Copy clean text, export Markdown notes, or save Reels straight from the Instagram share sheet.",
    intro:
      "Instagram Reels don't have a built-in transcript viewer or copy button. Whether you're saving creator frameworks, recipe steps, or spoken hooks, transcribing directly from the Reel URL saves hours of replaying clips.",
    readTime: "3 min read",
    updatedAt: "2026-12-29",
    sections: [
      {
        heading: "1. Copy the public Instagram Reel URL",
        paragraphs: [
          "Tap the paper-plane Share icon on any public Reel and choose Copy Link. Both standard instagram.com/reel/... URLs and mobile /share/reel/... links work.",
        ],
      },
      {
        heading: "2. Paste into the browser tool or share straight to ChillScript",
        paragraphs: [
          "Paste the link into the free Instagram Reels Transcript tool to extract the spoken voiceover with no sign-up required. On mobile, you can share the Reel directly into the ChillScript App so it stays organized alongside your TikTok and YouTube notes.",
        ],
      },
      {
        heading: "3. Clean up and reuse the insights",
        paragraphs: [
          "Toggle timestamps off to copy smooth paragraphs, search inside longer Reels, or export .md to file into your content calendar.",
        ],
      },
    ],
    relatedTools: [
      { href: "/instagram-reel-transcript", label: "Free Instagram Reels Transcript" },
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/video-to-text", label: "Online Video Link to Text" },
      { href: "/youtube-shorts-transcript", label: "YouTube Shorts Transcript" },
    ],
    faqs: [
      [
        "Can I transcribe private Instagram Reels or Stories?",
        "No. Only public Instagram Reels and public video posts can be accessed.",
      ],
      [
        "Does it work with mobile instagram.com/share/ links?",
        "Yes. Both /reel/ URLs and mobile /share/ links are resolved automatically.",
      ],
    ],
  },
  {
    slug: "ai-teleprompter-workflow-for-creators",
    eyebrow: "Filming & scripting",
    title: "The 10-Minute Creator Script & Teleprompter Workflow (From Saved Links to Filmed Take)",
    description:
      "Stop staring at a blank page or forgetting your lines on camera. A practical 4-step workflow from saved video/podcast transcripts to a natural teleprompter take on your phone.",
    intro:
      "Most creators lose hours between 'I saw a great idea' and 'I filmed the video.' Connecting your research library directly to your script editor and teleprompter eliminates 90% of that friction.",
    readTime: "4 min read",
    updatedAt: "2026-12-29",
    sections: [
      {
        heading: "Step 1: Capture inspiration as text, not buried bookmarks",
        paragraphs: [
          "Saved folders on TikTok, Instagram, and YouTube become graveyards because you can't search inside videos. Share interesting clips and podcasts into ChillScript as transcripts so every hook and quote is instantly searchable later.",
        ],
      },
      {
        heading: "Step 2: Pull 2–3 supporting ideas with Chillo",
        paragraphs: [
          "Instead of starting from a blank document, ask Chillo across your saved notes for the sharpest quotes or examples on your topic, then add your personal take or real-world result.",
        ],
      },
      {
        heading: "Step 3: Write for the ear (140–170 words per minute)",
        paragraphs: [
          "Short-form scripts sound robotic when written like blog posts. Keep sentences under 15 words, put the core tension in the first line, and trim filler transitions.",
        ],
        bullets: [
          "30-second video ≈ 75–85 spoken words.",
          "60-second video ≈ 145–165 spoken words.",
          "Read the opening two lines aloud once before hitting record.",
        ],
      },
      {
        heading: "Step 4: Open directly in the built-in teleprompter and film",
        paragraphs: [
          "Open your finished note in ChillScript's teleprompter camera view, position the text right beneath your front lens so your eye line stays natural, and record in one clean take—no copy-pasting scripts between four separate apps.",
        ],
      },
    ],
    relatedTools: [
      { href: "/youtube-transcript", label: "Free YouTube Transcript Generator" },
      { href: "/tiktok-transcript", label: "Free TikTok Transcript Generator" },
      { href: "/compare/captions-alternative", label: "ChillScript vs Captions" },
      { href: "/compare/otter-alternative", label: "ChillScript vs Otter.ai" },
    ],
    faqs: [
      [
        "How many words should a 60-second TikTok or Reel script be?",
        "At a natural conversational pace of 150–165 words per minute, aim for roughly 145–165 words for a tight 60-second video.",
      ],
      [
        "Does ChillScript include a teleprompter on both iPhone and Android?",
        "Yes. Both the iOS and Android apps include a built-in teleprompter camera view right inside your script notes.",
      ],
    ],
  },
];

export function getComparisonBySlug(slug: string): ComparisonPage | undefined {
  return comparisons.find(c => c.slug === slug);
}

export function getGuideBySlug(slug: string): GuidePage | undefined {
  return guides.find(g => g.slug === slug);
}
