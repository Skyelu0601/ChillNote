import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchRecentFeedItems,
  fetchRecentFeedWithMeta,
  parsePodcastRssFeed,
  parseYouTubeAtomFeed,
  resolveFollowChannelFromURL,
  resolvePodcastEpisode,
  sanitizeJsonValue,
  truncateUnicodeSafe
} from "./podcast.js";
import { fetchPodcastAudioResponse } from "./tiktokTranscript.js";
import { shouldRetryMediaImport } from "./linkImportJobs.js";

const feedUrl = "https://example.com/show.xml";
const sourceUrl = "https://podcasts.apple.com/us/podcast/test/id123456";
const show = { kind: "podcast", collectionId: 123456, collectionName: "Publisher", feedUrl };
const episode = {
  collectionId: 123456, trackId: 1001, episodeGuid: "one", trackName: "Weekly",
  episodeUrl: "https://example.com/one.mp3", releaseDate: "2026-10-01T00:00:00Z"
};
const rss = (key: string) => `<rss><channel><title>Publisher</title><item><title>Weekly</title>
  <guid>${key}</guid><enclosure url="https://example.com/new.mp3"/></item></channel></rss>`;

test("Apple directory fallback filters foreign, unsafe and duplicate entries and restores RSS priority", async t => {
  let xml = "";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === feedUrl) return new Response(xml, { status: xml ? 200 : 503 });
    if (url.includes("entity=podcastEpisode")) {
      calls++;
      assert.ok(url.includes("country=us"));
      return Response.json({ results: [show, episode, episode, { ...episode, collectionId: 123, episodeGuid: "foreign" },
        { ...episode, episodeGuid: "local", episodeUrl: "http://127.0.0.1/bad" }] });
    }
    return Response.json({ results: [show] });
  });
  const resolved = await resolveFollowChannelFromURL(sourceUrl);
  assert.equal(resolved.latestItem?.key, "one");
  const refresh = () => fetchRecentFeedItems({ platform: "podcast", channelKey: resolved.channelKey, feedUrl, sourceUrl });
  for (xml of ["<html>blocked</html>", "<rss><channel/></rss>", rss("wrong").replace("</rss>", "")]) {
    const items = await refresh();
    assert.deepEqual(items.map(i => i.key), ["one"]);
    assert.equal(items[0].episode?.collectionId, "123456");
  }
  xml = rss("one");
  assert.equal((await refresh())[0].url, "https://example.com/new.mp3");
  assert.equal(calls, 4);
});

test("Apple episode outside latest 200 requires the exact episode and collection", async t => {
  let collectionId = 123456;
  t.mock.method(globalThis, "fetch", async (url: string) => url.includes("id=1001&")
    ? Response.json({ results: [{ ...episode, collectionId }] })
    : Response.json({ results: [] }));
  assert.equal((await resolvePodcastEpisode(sourceUrl + "?i=1001")).audioUrl, episode.episodeUrl);
  collectionId++;
  await assert.rejects(resolvePodcastEpisode(sourceUrl + "?i=1001"));
});

test("shared page does not substitute latest or ambiguous title, uses embedded audio if available", async t => {
  let audio = "";
  t.mock.method(globalThis, "fetch", async (url: string) => url === feedUrl
    ? new Response(rss("one").replace("</channel>", "<item><title>Weekly</title><guid>two</guid><enclosure url='https://example.com/two.mp3'/></item></channel>"))
    : new Response(`<meta property="og:title" content="Weekly"><link rel="alternate" type="application/rss+xml" href="${feedUrl}">${audio}`));
  const page = "https://overcast.fm/+shared";
  await assert.rejects(resolvePodcastEpisode(page));
  audio = '<meta property="og:audio" content="https://example.com/exact.mp3">';
  assert.equal((await resolvePodcastEpisode(page)).audioUrl, "https://example.com/exact.mp3");
});

test("expired audio and 200 login pages recover only via matching GUID", async t => {
  let key = "one";
  let html = false;
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    if (url === feedUrl) return new Response(rss(key));
    if (url === episode.episodeUrl) return html ? new Response("<html>login</html>", { headers: { "content-type": "text/html" } })
      : new Response("", { status: 403 });
    return new Response("sample", { headers: { "content-type": "audio/mpeg" } });
  });
  const download = () => fetchPodcastAudioResponse({
    platform: "podcast", audioUrl: episode.episodeUrl, resolvedURL: sourceUrl, feedUrl, episodeKey: "one", title: "Weekly"
  }, new AbortController().signal);
  assert.equal(await (await download()).text(), "sample");
  html = true;
  assert.equal(await (await download()).text(), "sample");
  key = "another";
  await assert.rejects(download());
  assert.equal(urls.filter(url => url.endsWith("new.mp3")).length, 2);
});

test("share retries transient podcast failures but not paywalls, limits or unrelated links", () => {
  for (const code of ["metadata_fetch_failed", "media_fetch_failed", "media_fetch_rate_limited", "transcription_timeout"]) {
    assert.equal(shouldRetryMediaImport(sourceUrl, false, code), true);
  }
  for (const code of ["podcast_exclusive_unavailable", "media_too_large", "episode_too_long", "media_fetch_forbidden"]) {
    assert.equal(shouldRetryMediaImport(sourceUrl, false, code), false);
  }
  assert.equal(shouldRetryMediaImport("https://example.org/news", false, "import_failed"), false);
});

test("Spotify regional short links use current metadata or verified embed with Apple audio during RSS outage", async t => {
  const short = "https://spotify.link/abc";
  const target = "https://open.spotify.com/intl-de/episode/abc?si=share";
  let description = "Publisher · Episode";
  let embedId = "abc";
  let episodeName = "Science 125";
  let embeds = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === short) return Response.redirect(target, 302);
    if (url === target && !description) return new Response("<title>Spotify – Web Player</title>");
    if (url === target) return new Response(`<meta property="og:title" content="Science 125">
      <meta property="og:description" content="${description}">`);
    if (url.startsWith("https://open.spotify.com/oembed")) return Response.json({ title: "Science 125" });
    if (url === "https://open.spotify.com/embed/episode/abc") {
      embeds++;
      const entity = { id: embedId, type: "episode", title: "Science 125", subtitle: "Publisher", audioPreview: { url: "preview" } };
      return new Response(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script>`);
    }
    if (url.includes("search?") && url.includes("Publisher")) return Response.json({ results: [show] });
    if (url === feedUrl) return new Response("", { status: 503 });
    if (url.includes("lookup?id=123456")) return Response.json({ results: [show, { ...episode, trackName: episodeName }] });
    throw new Error(url);
  });
  assert.equal((await resolvePodcastEpisode(short)).audioUrl, episode.episodeUrl);
  assert.equal(embeds, 1);
  description = "";
  assert.equal((await resolvePodcastEpisode(short)).episodeKey, "one");
  assert.equal((await resolveFollowChannelFromURL(target)).channelKey, "podcast:itunes:123456");
  assert.equal(embeds, 3);
  episodeName = "Science 1250";
  await assert.rejects(resolvePodcastEpisode(short));
  embedId = "wrong";
  await assert.rejects(resolvePodcastEpisode(short));
});

test("Apple missing enclosure can recover by RSS GUID without selecting another episode", async t => {
  t.mock.method(globalThis, "fetch", async (url: string) => url === feedUrl
    ? new Response(rss("one"))
    : Response.json({ results: [show, { ...episode, episodeUrl: undefined, kind: "podcast-episode" }] }));
  assert.equal((await resolvePodcastEpisode(sourceUrl + "?i=1001")).audioUrl, "https://example.com/new.mp3");
});

test("Spotify show oEmbed can return an episode title, use only a verified parent show", async t => {
  const url = "https://open.spotify.com/show/abc";
  let parent = "spotify:show:abc";
  t.mock.method(globalThis, "fetch", async (request: string) => {
    if (request.includes("/oembed?")) return Response.json({ title: "Hourly headlines" });
    if (request === url) return new Response("", { status: 503 });
    if (request.endsWith("/embed/show/abc")) {
      const entity = { type: "episode", subtitle: "Publisher", relatedEntityUri: parent };
      return new Response(`<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script>`);
    }
    if (request.includes("search?")) return Response.json({ results: request.includes("term=Publisher") ? [show] : [] });
    if (request === feedUrl) return new Response(rss("one"));
    throw new Error(request);
  });
  assert.equal((await resolveFollowChannelFromURL(url)).title, "Publisher");
  parent = "spotify:show:other";
  await assert.rejects(resolveFollowChannelFromURL(url));
});

test("podcast audio download follows chained tracking redirects beyond 5 hops and sends explicit Accept-Language", async t => {
  const hops = 8;
  let sawExplicitAcceptLanguage = false;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (headers.get("accept-language")?.includes("en-US")) {
      sawExplicitAcceptLanguage = true;
    }
    const match = url.match(/hop-(\d+)\.mp3$/);
    const hop = match ? Number(match[1]) : 0;
    if (hop < hops) {
      return Response.redirect(`https://tracker-${hop + 1}.example.com/hop-${hop + 1}.mp3`, 302);
    }
    return new Response("audio-bytes", { headers: { "content-type": "audio/mpeg" } });
  });
  const res = await fetchPodcastAudioResponse({
    platform: "podcast",
    audioUrl: "https://tracker-0.example.com/hop-0.mp3",
    resolvedURL: sourceUrl,
    title: "Multi-tracker episode"
  }, new AbortController().signal);
  assert.equal(await res.text(), "audio-bytes");
  assert.equal(sawExplicitAcceptLanguage, true);
});

test("podcast audio download retries once with standard player UA on transient 401 without refresh", async t => {
  let calls = 0;
  let retryUA = "";
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    calls += 1;
    const headers = new Headers(init?.headers);
    if (calls === 1) {
      return new Response('{"status":401}', { status: 401, headers: { "content-type": "application/json" } });
    }
    retryUA = headers.get("user-agent") ?? "";
    return new Response("ok-audio", { status: 200, headers: { "content-type": "audio/mpeg" } });
  });
  const res = await fetchPodcastAudioResponse({
    platform: "podcast",
    audioUrl: "https://cdn.example.com/episode.mp3",
    resolvedURL: sourceUrl,
    title: "Transient 401 episode"
  }, new AbortController().signal);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "ok-audio");
  assert.match(retryUA, /AppleCoreMedia/);
});

test("RSS and YouTube parsers never split emoji surrogates and sanitize NUL / HTML entities", () => {
  const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const emojiBoundary = "x".repeat(599) + "🦌🎄 Christmas&nbsp;tree &#xD83E;\u0000 tail";
  const xml = `<rss><channel><title>Emoji Show\u0000</title><item>
    <guid>ep-226</guid><title>226 - Christmas 🎄</title>
    <description><![CDATA[${emojiBoundary}]]></description>
    <enclosure url="https://example.com/226.mp3" type="audio/mpeg"/>
  </item></channel></rss>`;
  const parsed = parsePodcastRssFeed(xml);
  assert.equal(parsed.title, "Emoji Show");
  const desc = parsed.items[0].description ?? "";
  assert.equal(loneSurrogateRe.test(desc), false);
  assert.equal(desc.includes("\u0000"), false);
  assert.equal(desc.endsWith("🦌"), true);
  assert.equal(Array.from(desc).length, 600);

  const ytXml = `<feed><yt:channelId>UC1234567890123456789012</yt:channelId><title>YT</title>
    <entry><yt:videoId>abcdefghijk</yt:videoId><title>Vid</title>
    <media:description>${"y".repeat(599)}🚀🔥&nbsp;hello</media:description></entry></feed>`;
  const ytParsed = parseYouTubeAtomFeed(ytXml);
  assert.equal(loneSurrogateRe.test(ytParsed.entries[0].description ?? ""), false);
  assert.equal(ytParsed.entries[0].description?.endsWith("🚀"), true);

  assert.equal(truncateUnicodeSafe("ab🦌cd", 3), "ab🦌");
  const cleaned = sanitizeJsonValue({ bad: "ok\ud83e\u0000!", nested: [{ s: "a\udc00b" }] });
  assert.deepEqual(cleaned, { bad: "ok!", nested: [{ s: "ab" }] });

  // Double-encoded HTML typography entities (common in Megaphone descriptions) decode cleanly without decoding &lt;/&gt;.
  const doubleEncoded = parsePodcastRssFeed(`<rss><channel><title>Show</title><item>
    <guid>ep-dbl</guid><title>Ep</title>
    <description>&lt;p&gt;important:&amp;nbsp;our dreams&amp;mdash;and &amp;lt;tags&amp;gt;&lt;/p&gt;</description>
    <enclosure url="https://example.com/dbl.mp3" type="audio/mpeg"/>
  </item></channel></rss>`);
  assert.equal(doubleEncoded.items[0].description, "important: our dreams—and &lt;tags&gt;");
});

test("RSS fetch retries once with podcast player UA on 403/HTML block, but not on 429", async t => {
  const seenUAs: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const ua = new Headers(init?.headers).get("user-agent") ?? "";
    seenUAs.push(ua);
    if (ua.includes("ChillScript")) {
      return new Response("<html>cloudflare challenge</html>", { status: 403, headers: { "content-type": "text/html" } });
    }
    return new Response(rss("ua-ok"), { status: 200, headers: { "content-type": "application/xml" } });
  });
  const items = await fetchRecentFeedItems({ platform: "podcast", feedUrl });
  assert.equal(items[0].key, "ua-ok");
  assert.equal(seenUAs.length, 2);
  assert.match(seenUAs[1], /AppleCoreMedia/);

  let rateLimitCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    rateLimitCalls += 1;
    return new Response("rate limited", { status: 429 });
  });
  await assert.rejects(() => fetchRecentFeedItems({ platform: "podcast", feedUrl }));
  assert.equal(rateLimitCalls, 1);
});

test("Conditional GET sends ETag/If-Modified-Since and returns notModified on 304", async t => {
  let seenIfNoneMatch: string | null = null;
  let seenIfModifiedSince: string | null = null;
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seenIfNoneMatch = headers.get("if-none-match");
    seenIfModifiedSince = headers.get("if-modified-since");
    if (seenIfNoneMatch === '"v1"') {
      return new Response(null, { status: 304, headers: { etag: '"v1"', "last-modified": "Thu, 17 Dec 2026 14:20:00 GMT" } });
    }
    return new Response(rss("one"), {
      status: 200,
      headers: { etag: '"v1"', "last-modified": "Thu, 17 Dec 2026 14:20:00 GMT" }
    });
  });
  const first = await fetchRecentFeedWithMeta({ platform: "podcast", feedUrl });
  assert.equal(first.notModified, undefined);
  assert.equal(first.etag, '"v1"');
  assert.equal(first.lastModified, "Thu, 17 Dec 2026 14:20:00 GMT");

  const second = await fetchRecentFeedWithMeta({
    platform: "podcast",
    feedUrl,
    etag: first.etag,
    lastModified: first.lastModified
  });
  assert.equal(seenIfNoneMatch, '"v1"');
  assert.equal(seenIfModifiedSince, "Thu, 17 Dec 2026 14:20:00 GMT");
  assert.equal(second.notModified, true);
  assert.deepEqual(second.items, []);
});

test("Relocated podcast feed auto-heals via Apple directory when new feed URL is valid", async t => {
  const newFeedUrl = "https://feeds.new-host.example.com/show.xml";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === feedUrl) return new Response("gone", { status: 410 });
    if (url.includes("entity=podcastEpisode")) {
      return Response.json({ results: [{ ...show, feedUrl: newFeedUrl }, episode] });
    }
    if (url === newFeedUrl) {
      return new Response(rss("migrated-ep"), { status: 200, headers: { etag: '"new-v1"' } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });
  const res = await fetchRecentFeedWithMeta({
    platform: "podcast",
    feedUrl,
    channelKey: "podcast:itunes:123456",
    sourceUrl
  });
  assert.equal(res.discoveredFeedUrl, newFeedUrl);
  assert.equal(res.etag, '"new-v1"');
  assert.equal(res.items[0].key, "migrated-ep");
  assert.equal(res.items[0].episode?.feedUrl, newFeedUrl);

  // When directory returns the same feedUrl, discoveredFeedUrl stays undefined.
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === feedUrl) return new Response("<html>blocked</html>", { status: 200, headers: { "content-type": "text/html" } });
    return Response.json({ results: [show, episode] });
  });
  const sameRes = await fetchRecentFeedWithMeta({
    platform: "podcast",
    feedUrl,
    channelKey: "podcast:itunes:123456",
    sourceUrl
  });
  assert.equal(sameRes.discoveredFeedUrl, undefined);
  assert.equal(sameRes.items[0].fromDirectory, true);
});

test("Background mode retries transient 503 RSS failure before falling back to directory", async t => {
  let rssAttempts = 0;
  let dirCalls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === feedUrl) {
      rssAttempts += 1;
      return rssAttempts === 1 ? new Response("busy", { status: 503 }) : new Response(rss("recovered-bg"));
    }
    dirCalls += 1;
    return Response.json({ results: [show, episode] });
  });
  const res = await fetchRecentFeedWithMeta({
    platform: "podcast",
    feedUrl,
    channelKey: "podcast:itunes:123456",
    sourceUrl,
    mode: "background"
  });
  assert.equal(rssAttempts, 2);
  assert.equal(dirCalls, 0);
  assert.equal(res.items[0].key, "recovered-bg");
});
