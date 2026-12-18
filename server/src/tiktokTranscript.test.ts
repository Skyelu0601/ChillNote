import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMediaLinkSections } from "./mediaLinkSections.js";
import {
  makeCreatorMediaNoTextFallbackNote,
  makeCreatorMediaUnavailableNote,
  normalizeTranscriptParagraphs
} from "./linkImportJobs.js";
import {
  buildFfmpegKeyframesArgs,
  buildYtDlpInfoArgs,
  canUseApifyInstagramFallback,
  canUseApifyTikTokFallback,
  canUseApifyYouTubeFallback,
  classifyMediaFetchFailure,
  fetchInstagramMetadata,
  fetchTikTokMetadata,
  instagramMetadataFromYtDlpInfo,
  isTikTokPhotoURL,
  MediaLinkTranscriptError,
  needsMediaLinkRedirectResolution,
  normalizeMediaLinkURL,
  shouldProbeYtDlpCaptions,
  shouldRetryYtDlpWithVideoFallback,
  tikTokMetadataFromYtDlpInfo,
  selectBestCaption
} from "./tiktokTranscript.js";

const tikTokInfo = {
  id: "7698461064714865950",
  title: "Here’s a part two ...",
  description: "Here’s a part two - everything mentioned here is linked in my SHOPMY",
  uploader: "taylor_conzelman",
  uploader_id: "6934555188162331654",
  channel: "TAYLOR CONZELMAN",
  channel_id: "6934555188162331654",
  webpage_url: "https://www.tiktok.com/@taylor_conzelman/video/7698461064714865950"
};

test("TikTok uses the full caption, display name and handle instead of numeric account IDs", () => {
  assert.deepEqual(tikTokMetadataFromYtDlpInfo(tikTokInfo), {
    resolvedURL: tikTokInfo.webpage_url,
    videoID: tikTokInfo.id,
    title: tikTokInfo.description,
    authorName: tikTokInfo.channel,
    authorUniqueID: tikTokInfo.uploader
  });
});

test("TikTok videos without captions discard generated numeric titles", () => {
  for (const title of [`TikTok video #${tikTokInfo.id}`, `TikTok video ${tikTokInfo.id}`]) {
    const metadata = tikTokMetadataFromYtDlpInfo({ ...tikTokInfo, description: "  ", title });
    assert.equal(metadata.title, undefined);
    assert.equal(metadata.authorName, tikTokInfo.channel);
  }
});

test("TikTok keeps real captions and descriptive titles containing video numbers", () => {
  const title = `TikTok video #${tikTokInfo.id}: how I made this`;
  assert.equal(tikTokMetadataFromYtDlpInfo({ ...tikTokInfo, description: "", title }).title, title);
  assert.equal(tikTokMetadataFromYtDlpInfo({
    ...tikTokInfo, title: `TikTok video #${tikTokInfo.id}`
  }).title, tikTokInfo.description);
});

test("TikTok generated oEmbed titles do not hide a real caption from fallback extraction", async () => {
  const metadata = await fetchTikTokMetadata(tikTokInfo.webpage_url, {
    fetchOEmbed: async () => ({
      title: `TikTok video #${tikTokInfo.id}`,
      author_name: tikTokInfo.channel
    }),
    fetchInfo: async () => tikTokInfo
  });
  assert.equal(metadata.title, tikTokInfo.description);
});

test("TikTok HTTP 200 embed-only responses fall back to yt-dlp and retain info for captions", async () => {
  let infoCalls = 0;
  const metadata = await fetchTikTokMetadata("https://www.tiktok.com/t/example/", {
    fetchOEmbed: async () => ({
      embed_product_id: tikTokInfo.id,
      html: `<iframe src="https://www.tiktok.com/player/v1/${tikTokInfo.id}"></iframe>`
    }),
    fetchInfo: async () => { infoCalls++; return tikTokInfo; }
  });
  assert.equal(metadata.title, tikTokInfo.description);
  assert.equal(metadata.authorName, tikTokInfo.channel);
  assert.equal(metadata.authorUniqueID, tikTokInfo.uploader);
  assert.equal(metadata.videoID, tikTokInfo.id);
  assert.equal(metadata.resolvedURL, tikTokInfo.webpage_url);
  assert.equal(metadata.ytDlpInfo, tikTokInfo);
  assert.equal(infoCalls, 1);
});

test("TikTok metadata still falls back when oEmbed rejects the request", async () => {
  const metadata = await fetchTikTokMetadata(tikTokInfo.webpage_url, {
    fetchOEmbed: async () => { throw new Error("HTTP 400"); },
    fetchInfo: async () => tikTokInfo
  });
  assert.equal(metadata.title, tikTokInfo.description);
  assert.equal(metadata.authorName, tikTokInfo.channel);
  assert.equal(metadata.authorUniqueID, tikTokInfo.uploader);
});

test("TikTok preserves oEmbed fields while filling missing values", async () => {
  const metadata = await fetchTikTokMetadata(tikTokInfo.webpage_url, {
    fetchOEmbed: async () => ({ title: "Original oEmbed caption", author_name: "  " }),
    fetchInfo: async () => tikTokInfo
  });
  assert.equal(metadata.title, "Original oEmbed caption");
  assert.equal(metadata.authorName, tikTokInfo.channel);
});

test("TikTok skips fallback extraction for complete oEmbed metadata", async () => {
  const metadata = await fetchTikTokMetadata("https://www.tiktok.com/t/example/", {
    fetchOEmbed: async () => ({
      title: "Caption",
      author_name: "Creator",
      author_url: "https://www.tiktok.com/@creator",
      embed_product_id: tikTokInfo.id
    }),
    fetchInfo: async () => { assert.fail("complete oEmbed metadata needs no fallback"); }
  });
  assert.equal(metadata.authorUniqueID, "creator");
  assert.equal(metadata.videoID, tikTokInfo.id);
});

test("TikTok keeps URL metadata when both providers fail so transcription can proceed", async () => {
  const metadata = await fetchTikTokMetadata(tikTokInfo.webpage_url, {
    fetchOEmbed: async () => { throw new Error("HTTP 403"); },
    fetchInfo: async () => { throw new Error("extraction unavailable"); }
  });
  assert.equal(metadata.videoID, tikTokInfo.id);
  assert.equal(metadata.authorUniqueID, tikTokInfo.uploader);
  assert.equal(metadata.title, undefined);
  assert.equal(metadata.authorName, undefined);
});

test("TikTok respects disabled yt-dlp and retains the new embed product ID", async () => {
  const metadata = await fetchTikTokMetadata("https://www.tiktok.com/t/example/", {
    fetchOEmbed: async () => ({ embed_product_id: tikTokInfo.id }),
    fetchInfo: undefined
  });
  assert.equal(metadata.videoID, tikTokInfo.id);
  assert.equal(metadata.ytDlpInfo, undefined);
});

test("YouTube metadata excludes auto-translated subtitle tracks", () => {
  const url = "https://www.youtube.com/watch?v=example";
  assert.deepEqual(buildYtDlpInfoArgs("youtube", url), [
    "--dump-json",
    "--skip-download",
    "--no-playlist",
    "--no-warnings",
    "--extractor-args",
    "youtube:skip=translated_subs",
    url
  ]);
  assert.equal(buildYtDlpInfoArgs("instagram", url).includes("youtube:skip=translated_subs"), false);
});

test("explicit source language beats an English subtitle", () => {
  const selected = selectBestCaption({
    language: "es-ES",
    subtitles: {
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }],
      es: [{ ext: "vtt", url: "https://captions.example/es.vtt" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=spanish"
  });

  assert.equal(selected?.url, "https://captions.example/es.vtt");
});

test("Spanish automatic captions beat a manual English translation", () => {
  const selected = selectBestCaption({
    title: "Cómo crear vídeos para redes sociales",
    description: "The complete guide for you and your team, with more examples in the description.",
    subtitles: {
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }]
    },
    automatic_captions: {
      es: [{ ext: "json3", url: "https://captions.example/es.json3" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=spanish"
  });

  assert.equal(selected?.url, "https://captions.example/es.json3");
});

test("a sole YouTube automatic-caption language identifies the original track", () => {
  const selected = selectBestCaption({
    title: "Episode 1",
    subtitles: {
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }]
    },
    automatic_captions: {
      "es-orig": [{ ext: "json3", url: "https://captions.example/es.json3" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=spanish"
  });

  assert.equal(selected?.url, "https://captions.example/es.json3");
});

test("French metadata selects French instead of English captions", () => {
  const selected = selectBestCaption({
    title: "Comment créer une vidéo avec ces astuces",
    subtitles: {
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }],
      fr: [{ ext: "vtt", url: "https://captions.example/fr.vtt" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=french"
  });

  assert.equal(selected?.url, "https://captions.example/fr.vtt");
});

test("German metadata selects German instead of English captions", () => {
  const selected = selectBestCaption({
    title: "Wie du bessere Videos mit diesen Tipps erstellst",
    subtitles: {
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }],
      de: [{ ext: "vtt", url: "https://captions.example/de.vtt" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=german"
  });

  assert.equal(selected?.url, "https://captions.example/de.vtt");
});

test("unknown source language keeps extractor order instead of forcing English", () => {
  const selected = selectBestCaption({
    subtitles: {
      pt: [{ ext: "vtt", url: "https://captions.example/pt.vtt" }],
      en: [{ ext: "vtt", url: "https://captions.example/en.vtt" }]
    }
  }, {
    platform: "youtube",
    resolvedURL: "https://www.youtube.com/watch?v=unknown"
  });

  assert.equal(selected?.url, "https://captions.example/pt.vtt");
});

test("Instagram metadata prefers yt-dlp uploader and description fields", () => {
  const metadata = instagramMetadataFromYtDlpInfo({
    title: "Fallback title",
    description: "Reel caption",
    uploader: "Creator Name",
    uploader_id: "creator.handle",
    channel: "Fallback Channel",
    channel_id: "fallback-channel-id",
    webpage_url: "https://www.instagram.com/reel/example/"
  });

  assert.deepEqual(metadata, {
    resolvedURL: "https://www.instagram.com/reel/example/",
    title: "Reel caption",
    authorName: "Creator Name",
    authorUniqueID: "creator.handle"
  });
});

test("Instagram metadata falls back to channel fields and ignores blanks", () => {
  const metadata = instagramMetadataFromYtDlpInfo({
    title: "  Reel title  ",
    description: "   ",
    uploader: "",
    uploader_id: "  ",
    channel: " Channel Name ",
    channel_id: " channel-handle "
  });

  assert.deepEqual(metadata, {
    resolvedURL: undefined,
    title: "Reel title",
    authorName: "Channel Name",
    authorUniqueID: "channel-handle"
  });
});

test("Instagram metadata retains ytDlpInfo so caption lookup avoids a duplicate yt-dlp call", async () => {
  const info = {
    title: "Reel title",
    description: "Reel caption",
    uploader: "Creator Name",
    uploader_id: "creator_ig",
    webpage_url: "https://www.instagram.com/reel/DgoM13fhowg/"
  };
  let publicPageCalls = 0;
  const metadata = await fetchInstagramMetadata("https://www.instagram.com/reel/DgoM13fhowg/", {
    fetchInfo: async () => info,
    fetchPublicPage: async () => {
      publicPageCalls += 1;
      return null;
    }
  });

  assert.equal(metadata.ytDlpInfo, info);
  assert.equal(metadata.ytDlpInfoFailedReason, undefined);
  assert.equal(publicPageCalls, 0);
});

test("Instagram metadata records 429 rate-limit failure and skips extra HTML fetch when Apify fallback is active", async () => {
  let publicPageCalls = 0;
  const metadata = await fetchInstagramMetadata("https://www.instagram.com/reel/DgoM13fhowg/", {
    fetchInfo: async () => {
      throw new Error("ERROR: [Instagram] DgoM13fhowg: Unable to download webpage: HTTP Error 429: Too Many Requests");
    },
    fetchPublicPage: async () => {
      publicPageCalls += 1;
      return "<title>Creator on Instagram: \"Caption\"</title>";
    },
    skipPublicPageOnRateLimit: true
  });

  assert.equal(metadata.ytDlpInfoFailedReason, "media_fetch_rate_limited");
  assert.equal(publicPageCalls, 0);
});

test("youtu.be links normalize directly without network redirect resolution while TikTok/Instagram short links still resolve", () => {
  assert.equal(needsMediaLinkRedirectResolution("https://youtu.be/dQw4w9WgXcQ?si=share123", "youtube"), false);
  assert.equal(needsMediaLinkRedirectResolution("https://www.youtu.be/dQw4w9WgXcQ", "youtube"), false);
  assert.equal(needsMediaLinkRedirectResolution("https://vm.tiktok.com/ZMexample/", "tiktok"), true);
  assert.equal(needsMediaLinkRedirectResolution("https://vt.tiktok.com/ZSexample/", "tiktok"), true);
  assert.equal(needsMediaLinkRedirectResolution("https://www.tiktok.com/t/ZTexample/", "tiktok"), true);
  assert.equal(needsMediaLinkRedirectResolution("https://www.instagram.com/share/reel/abc123", "instagram"), true);
  assert.equal(needsMediaLinkRedirectResolution("https://www.instagram.com/reel/DgoM13fhowg/", "instagram"), false);

  assert.equal(
    normalizeMediaLinkURL("https://youtu.be/dQw4w9WgXcQ?si=share123&t=45", "youtube"),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  );
  assert.equal(
    normalizeMediaLinkURL("https://youtu.be/shorts/dQw4w9WgXcQ?si=share123", "youtube"),
    "https://www.youtube.com/shorts/dQw4w9WgXcQ"
  );
});

test("Instagram URL normalization strips tracking query parameters on standard paths", () => {
  assert.equal(
    normalizeMediaLinkURL("https://www.instagram.com/reel/DgoM13fhowg/?igsh=abc123&lqvp=xyz", "instagram"),
    "https://www.instagram.com/reel/DgoM13fhowg/"
  );
  assert.equal(
    normalizeMediaLinkURL("https://instagram.com/p/AbC_123/?utm_source=ig_web", "instagram"),
    "https://www.instagram.com/p/AbC_123/"
  );
});

test("yt-dlp video fallback skips non-format errors such as 429, 403, login-required, and oversized media", () => {
  assert.equal(shouldRetryYtDlpWithVideoFallback("media_fetch_failed"), true);
  assert.equal(shouldRetryYtDlpWithVideoFallback("media_fetch_rate_limited"), false);
  assert.equal(shouldRetryYtDlpWithVideoFallback("media_fetch_forbidden"), false);
  assert.equal(shouldRetryYtDlpWithVideoFallback("media_fetch_login_required"), false);
  assert.equal(shouldRetryYtDlpWithVideoFallback("media_too_large"), false);

  assert.equal(
    classifyMediaFetchFailure("ERROR: [TikTok] 123: Your IP address is blocked from accessing this post"),
    "media_fetch_forbidden"
  );
  assert.equal(
    classifyMediaFetchFailure("Please wait a few minutes before you try again."),
    "media_fetch_rate_limited"
  );
});

test("Apify Instagram fallback only activates for Instagram when enabled and not oversized", () => {
  const enabledConfig = { token: "apify_token", enabled: true };
  assert.equal(
    canUseApifyInstagramFallback("instagram", new MediaLinkTranscriptError("media_fetch_rate_limited"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyInstagramFallback("instagram", new MediaLinkTranscriptError("media_too_large"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyInstagramFallback("tiktok", new MediaLinkTranscriptError("media_fetch_rate_limited"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyInstagramFallback("instagram", new MediaLinkTranscriptError("media_fetch_rate_limited"), { token: "", enabled: true }),
    false
  );
});

test("caption probing only runs standalone yt-dlp info calls for YouTube while reusing cached info", () => {
  assert.equal(shouldProbeYtDlpCaptions({ platform: "youtube" }), true);
  assert.equal(shouldProbeYtDlpCaptions({ platform: "tiktok" }), false);
  assert.equal(shouldProbeYtDlpCaptions({ platform: "instagram" }), false);
  assert.equal(shouldProbeYtDlpCaptions({ platform: "tiktok", ytDlpInfo: tikTokInfo }), true);
  assert.equal(shouldProbeYtDlpCaptions({ platform: "instagram", ytDlpInfo: { title: "Reel" } }), true);
  assert.equal(
    shouldProbeYtDlpCaptions({ platform: "youtube", ytDlpInfoFailedReason: "media_fetch_rate_limited" }),
    false
  );
});

test("TikTok photo URL detection and Apify TikTok fallback rules", () => {
  assert.equal(isTikTokPhotoURL("https://www.tiktok.com/@creator/photo/7648728865342524693"), true);
  assert.equal(isTikTokPhotoURL("https://www.tiktok.com/@creator/video/7648728865342524693"), false);
  assert.equal(isTikTokPhotoURL("https://www.instagram.com/p/abc123/"), false);

  const enabledConfig = { token: "apify_token", enabled: true };
  assert.equal(
    canUseApifyTikTokFallback("tiktok", new MediaLinkTranscriptError("media_fetch_forbidden"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyTikTokFallback("tiktok", new MediaLinkTranscriptError("media_fetch_failed"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyTikTokFallback("tiktok", new MediaLinkTranscriptError("media_fetch_login_required"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyTikTokFallback(
      "tiktok",
      new MediaLinkTranscriptError(
        "media_fetch_login_required",
        "ERROR: [TikTok] 7698461064714865950: Log in for access. Use --cookies-from-browser or --cookies for the authentication."
      ),
      enabledConfig
    ),
    true
  );
  assert.equal(
    canUseApifyTikTokFallback(
      "tiktok",
      new MediaLinkTranscriptError(
        "media_fetch_login_required",
        "ERROR: [TikTok] 7698461064714865950: This video is not available in your country."
      ),
      enabledConfig
    ),
    true
  );
  assert.equal(
    canUseApifyTikTokFallback(
      "tiktok",
      new MediaLinkTranscriptError(
        "media_fetch_login_required",
        "ERROR: [TikTok] 7698461064714865950: This video is private. Use --cookies-from-browser or --cookies for the authentication."
      ),
      enabledConfig
    ),
    false
  );
  assert.equal(
    canUseApifyTikTokFallback(
      "tiktok",
      new MediaLinkTranscriptError(
        "media_fetch_login_required",
        "ERROR: [TikTok] 7698461064714865950: Video not available (status code 10204)"
      ),
      enabledConfig
    ),
    false
  );
  assert.equal(
    canUseApifyTikTokFallback("tiktok", new MediaLinkTranscriptError("media_too_large"), enabledConfig),
    false
  );
});

test("Apify YouTube subtitle fallback activates on anti-bot/login/403/429 errors but not live or oversized errors", () => {
  const enabledConfig = { token: "apify_token", enabled: true };
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("media_fetch_login_required"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("media_fetch_rate_limited"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("metadata_fetch_failed"), enabledConfig),
    true
  );
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("live_stream_unavailable"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("media_too_large"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyYouTubeFallback("tiktok", new MediaLinkTranscriptError("media_fetch_login_required"), enabledConfig),
    false
  );
  assert.equal(
    canUseApifyYouTubeFallback("youtube", new MediaLinkTranscriptError("media_fetch_login_required"), { token: "", enabled: true }),
    false
  );
});

test("live stream classification and ffmpeg keyframe extraction arguments", () => {
  assert.equal(
    classifyMediaFetchFailure("ERROR: [youtube] abc: This live event will begin in 2 hours."),
    "live_stream_unavailable"
  );
  assert.equal(shouldRetryYtDlpWithVideoFallback("live_stream_unavailable"), false);

  const args = buildFfmpegKeyframesArgs("/tmp/video.mp4", "/tmp/frame-%02d.jpg", 30, 6);
  assert.equal(args.includes("-frames:v"), true);
  assert.equal(args[args.indexOf("-frames:v") + 1], "6");
  assert.equal(args.some((arg) => arg.includes("fps=1/5.00") && arg.includes("scale='min(720,iw)':-2")), true);
});

test("silent video and image-only posts save caption and localized guidance instead of Unavailable", () => {
  const noteWithCaption = makeCreatorMediaNoTextFallbackNote({
    caption: "Weekend desk setup inspiration",
    author: "Creator",
    mediaLinkSections: { showDescription: false, showAuthor: false, showHook: false, showTranscript: true },
    contentLocale: "zh-Hans",
    reason: "transcription_empty"
  });
  assert.match(noteWithCaption, /Weekend desk setup inspiration/);
  assert.match(noteWithCaption, /未检测到语音对白或屏幕文字/);
  assert.equal(noteWithCaption.includes("无法获取"), false);

  const photoWithoutCaption = makeCreatorMediaNoTextFallbackNote({
    caption: "",
    author: "Creator",
    mediaLinkSections: { showDescription: false, showAuthor: false, showHook: false, showTranscript: true },
    contentLocale: "en",
    reason: "photo_no_text"
  });
  assert.match(photoWithoutCaption, /No readable text was detected in the images/);
  assert.equal(photoWithoutCaption.includes("Unavailable"), false);

  const privateNote = makeCreatorMediaUnavailableNote({
    description: "Private clip",
    author: "Creator",
    mediaLinkSections: { showDescription: false, showAuthor: false, showHook: false, showTranscript: true },
    contentLocale: "zh-Hans",
    reason: "media_fetch_login_required"
  });
  assert.match(privateNote, /私密或受限/);
});

test("missing media-link preferences use the iOS transcript-only canonical format", () => {
  assert.deepEqual(normalizeMediaLinkSections(undefined), {
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: true
  });
});

test("new clients can request transcript-only notes", () => {
  assert.deepEqual(normalizeMediaLinkSections({
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: true
  }), {
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: true
  });
});

test("an empty section selection falls back to transcript-only", () => {
  assert.deepEqual(normalizeMediaLinkSections({
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: false
  }), {
    showDescription: false,
    showAuthor: false,
    showHook: false,
    showTranscript: true
  });
});

test("creator transcript paragraphs never retain visual blank lines", () => {
  assert.equal(
    normalizeTranscriptParagraphs("\r\nFirst paragraph.\r\n \r\nSecond paragraph.\u2029\u2029Third paragraph.\r\n"),
    "First paragraph.\nSecond paragraph.\nThird paragraph."
  );
});
