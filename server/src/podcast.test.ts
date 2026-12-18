import test from "node:test";
import dns from "node:dns";
import assert from "node:assert/strict";
import {
  PodcastExclusiveUnavailableError,
  assertSafePublicURL,
  extractPodcastMetadataFromHtml,
  fetchSafePublicResponse,
  extractYouTubeChannelIdFromHtml,
  extractYouTubeChannelIdFromURL,
  isKnownPodcastPageURL,
  isPodcastURL,
  parseApplePodcastsURL,
  parseDurationToSeconds,
  parsePodcastRssFeed,
  parsePodcastTranscriptContent,
  parseSpotifyPodcastURL,
  parseYouTubeAtomFeed,
  youTubeLongVideosFeedURL,
  resolveFollowChannelFromURL,
  resolvePodcastEpisode,
  scoreTitleMatch
} from "./podcast.js";
import { makeInitialLinkSource } from "./linkImportJobs.js";
import { isSupportedMediaLinkURL } from "./tiktokTranscript.js";

test("parseApplePodcastsURL parses show and episode URLs across locales", () => {
  const episode = parseApplePodcastsURL("https://podcasts.apple.com/us/podcast/huberman-lab/id1545953110?i=1000678901234");
  assert.deepEqual(episode, {
    collectionId: "1545953110",
    episodeId: "1000678901234",
    country: "us"
  });

  const showOnly = parseApplePodcastsURL("https://podcasts.apple.com/cn/podcast/id1545953110");
  assert.deepEqual(showOnly, {
    collectionId: "1545953110",
    episodeId: undefined,
    country: "cn"
  });

  const nonPodcast = parseApplePodcastsURL("https://podcasts.apple.com/us/browse");
  assert.equal(nonPodcast, null);
});

test("isPodcastURL and isSupportedMediaLinkURL recognize Apple Podcasts, RSS feeds, and direct audio", () => {
  const appleUrl = "https://podcasts.apple.com/us/podcast/huberman-lab/id1545953110?i=1000678901234";
  const rssUrl = "https://feeds.megaphone.fm/hubermanlab";
  const mp3Url = "https://cdn.example.com/episodes/ep-124.mp3";
  const articleUrl = "https://example.com/blog/hello-world";

  assert.equal(isPodcastURL(appleUrl), true);
  assert.equal(isPodcastURL(rssUrl), true);
  assert.equal(isPodcastURL(mp3Url), true);
  assert.equal(isPodcastURL(articleUrl), false);

  assert.equal(isSupportedMediaLinkURL(appleUrl), true);
  assert.equal(isSupportedMediaLinkURL(mp3Url), true);
  assert.equal(isSupportedMediaLinkURL(articleUrl), false);

  const source = makeInitialLinkSource(appleUrl);
  assert.equal(source.platformID, "podcast");
  assert.equal(source.platformName, "Podcast");
});

test("assertSafePublicURL blocks private and local hosts", () => {
  assert.doesNotThrow(() => assertSafePublicURL("https://feeds.simplecast.com/abc"));
  assert.throws(() => assertSafePublicURL("http://127.0.0.1/rss.xml"));
  assert.throws(() => assertSafePublicURL("http://localhost:4000/feed"));
  assert.throws(() => assertSafePublicURL("http://192.168.1.1/feed.rss"));
  assert.throws(() => assertSafePublicURL("file:///etc/passwd"));
});

test("parsePodcastRssFeed extracts show info and episode enclosures with CDATA & entities", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel>
      <title><![CDATA[Huberman Lab & Friends]]></title>
      <itunes:author>Andrew Huberman</itunes:author>
      <itunes:image href="https://cdn.example.com/art.jpg" />
      <link>https://hubermanlab.com</link>
      <item>
        <title><![CDATA[Sleep &amp; Caffeine Science]]></title>
        <guid>ep-124-guid</guid>
        <link>https://hubermanlab.com/ep-124</link>
        <pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate>
        <itunes:duration>01:02:15</itunes:duration>
        <enclosure url="https://cdn.example.com/ep124.mp3" type="audio/mpeg" />
        <podcast:transcript url="https://cdn.example.com/ep124.vtt" type="text/vtt" />
      </item>
    </channel>
  </rss>`;

  const parsed = parsePodcastRssFeed(xml);
  assert.equal(parsed.title, "Huberman Lab & Friends");
  assert.equal(parsed.authorName, "Andrew Huberman");
  assert.equal(parsed.artworkUrl, "https://cdn.example.com/art.jpg");
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].key, "ep-124-guid");
  assert.equal(parsed.items[0].title, "Sleep & Caffeine Science");
  assert.equal(parsed.items[0].audioUrl, "https://cdn.example.com/ep124.mp3");
  assert.equal(parsed.items[0].durationSec, 3735);
  assert.equal(parsed.items[0].transcriptUrl, "https://cdn.example.com/ep124.vtt");
  assert.equal(parsed.items[0].transcriptType, "text/vtt");
});

test("parsePodcastTranscriptContent strips WebVTT timestamps and parses JSON transcripts", () => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
Hello everyone, welcome back to the show.

2
00:00:04.000 --> 00:00:07.000
Today we talk about sleep.`;
  const parsedVtt = parsePodcastTranscriptContent(vtt, "text/vtt");
  assert.equal(parsedVtt, "Hello everyone, welcome back to the show. Today we talk about sleep.");

  const jsonTranscript = JSON.stringify({
    segments: [{ body: "First sentence." }, { body: "Second sentence." }]
  });
  assert.equal(parsePodcastTranscriptContent(jsonTranscript, "application/json"), "First sentence. Second sentence.");
});

test("parseYouTubeAtomFeed extracts channel and entries", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
    <yt:channelId>UCoOae5nYA7VqaXzerajD0lg</yt:channelId>
    <title>Ali Abdaal</title>
    <author><name>Ali Abdaal</name></author>
    <entry>
      <yt:videoId>abc123XYZ00</yt:videoId>
      <title>Quitting Coffee for 30 Days</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=abc123XYZ00"/>
      <published>2026-12-10T12:00:00+00:00</published>
      <media:group>
        <media:thumbnail url="https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg"/>
        <media:description>What happened to my focus after 30 days without caffeine.</media:description>
      </media:group>
    </entry>
    <entry>
      <yt:videoId>short999ZZZ</yt:videoId>
      <title>Quick Coffee Tip</title>
      <link rel="alternate" href="https://www.youtube.com/shorts/short999ZZZ"/>
      <published>2026-12-11T12:00:00+00:00</published>
    </entry>
  </feed>`;

  const parsed = parseYouTubeAtomFeed(xml);
  assert.equal(parsed.channelId, "UCoOae5nYA7VqaXzerajD0lg");
  assert.equal(parsed.title, "Ali Abdaal");
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0].videoId, "abc123XYZ00");
  assert.equal(parsed.entries[0].isShort, false);
  assert.equal(parsed.entries[0].description, "What happened to my focus after 30 days without caffeine.");
  assert.equal(parsed.entries[0].thumbnailUrl, "https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg");
  assert.equal(parsed.entries[1].videoId, "short999ZZZ");
  assert.equal(parsed.entries[1].isShort, true);
  assert.equal(parsed.entries[1].thumbnailUrl, "https://i.ytimg.com/vi/short999ZZZ/hqdefault.jpg");
});

test("YouTube channel ID helpers and duration parser work on common formats", () => {
  assert.equal(
    extractYouTubeChannelIdFromURL("https://www.youtube.com/channel/UCoOae5nYA7VqaXzerajD0lg/videos"),
    "UCoOae5nYA7VqaXzerajD0lg"
  );
  assert.equal(
    extractYouTubeChannelIdFromHtml(`<html><script>var x={"channelId":"UCoOae5nYA7VqaXzerajD0lg"};</script></html>`),
    "UCoOae5nYA7VqaXzerajD0lg"
  );
  // Featured/related channelId earlier in HTML must not override the page's canonical/externalId.
  assert.equal(
    extractYouTubeChannelIdFromHtml(`<html><head>
      <link rel="canonical" href="https://www.youtube.com/channel/UCWsDFcIhY2DBi3GB5uykGXA">
    </head><body><script>var featured={"channelId":"UCd09ztChTkJ9dlY6RLawSog"}; var main={"externalId":"UCWsDFcIhY2DBi3GB5uykGXA"};</script></body></html>`),
    "UCWsDFcIhY2DBi3GB5uykGXA"
  );
  assert.equal(
    extractYouTubeChannelIdFromHtml(`<html><body><script>var featured={"channelId":"UCd09ztChTkJ9dlY6RLawSog"}; var main={"externalId":"UCWsDFcIhY2DBi3GB5uykGXA"};</script></body></html>`),
    "UCWsDFcIhY2DBi3GB5uykGXA"
  );
  assert.equal(
    youTubeLongVideosFeedURL("UCWsDFcIhY2DBi3GB5uykGXA"),
    "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFWsDFcIhY2DBi3GB5uykGXA"
  );
  assert.equal(
    youTubeLongVideosFeedURL("https://www.youtube.com/feeds/videos.xml?channel_id=UCWsDFcIhY2DBi3GB5uykGXA"),
    "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFWsDFcIhY2DBi3GB5uykGXA"
  );
  assert.equal(parseDurationToSeconds("45:10"), 2710);
  assert.equal(parseDurationToSeconds("3600"), 3600);
});

test("Apple episode identity outranks duplicate titles and missing IDs never select the newest episode", async t => {
  const { resolvePodcastEpisode } = await import("./podcast.js");
  const feedUrl = "https://example.com/rss";
  const rss = "<rss><channel>" + [2, 1].map(id =>
    `<item><title>Weekly</title><guid>g${id}</guid><enclosure url="https://example.com/${id}.mp3"/>
    <podcast:transcript url="https://example.com/${id}.txt" type="text/plain"/></item>`
  ).join("") + "</channel></rss>";
  t.mock.method(globalThis, "fetch", async (url: string) => url === feedUrl ? new Response(rss) :
    Response.json({ results: [{ kind: "podcast", feedUrl },
      { trackId: 111, trackName: "Weekly", episodeGuid: "g1", episodeUrl: "https://example.com/1.mp3" }] }));
  const show = "https://podcasts.apple.com/us/podcast/test/id123456789";
  assert.equal((await resolvePodcastEpisode(show + "?i=111")).transcriptUrl, "https://example.com/1.txt");
  await assert.rejects(resolvePodcastEpisode(show + "?i=999"), /Could not find/);
  await assert.rejects(resolvePodcastEpisode(show + "?i=bad"), /Invalid Apple/);
});

test("invalid official transcripts trigger audio fallback", async t => {
  const { fetchPodcastOfficialTranscript } = await import("./podcast.js");
  const replies = [
    Response.json({ error: "No transcript is available for this episode" }),
    new Response("<html><body>Temporarily unavailable</body></html>"),
    new Response("Invalid JSON for a very long episode")
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const type of ["text/plain", "text/plain", "application/json"]) {
    assert.equal(await fetchPodcastOfficialTranscript("https://example.com/text", type), null);
  }
});

test("parseSpotifyPodcastURL and isKnownPodcastPageURL recognize podcast apps without matching Spotify music", () => {
  assert.deepEqual(
    parseSpotifyPodcastURL("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk?si=abc"),
    { kind: "episode", id: "4rOoJ6Egrf8K2IrywzwOMk" }
  );
  assert.deepEqual(
    parseSpotifyPodcastURL("https://open.spotify.com/intl-zh/show/79CkJF3UJTHFV8Dse3Oy0P"),
    { kind: "show", id: "79CkJF3UJTHFV8Dse3Oy0P" }
  );
  assert.deepEqual(
    parseSpotifyPodcastURL("https://spotify.link/abc123XYZ"),
    { kind: "short" }
  );
  assert.equal(parseSpotifyPodcastURL("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"), null);
  assert.equal(parseSpotifyPodcastURL("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"), null);

  assert.equal(isKnownPodcastPageURL("https://pca.st/episode/abc123"), true);
  assert.equal(isKnownPodcastPageURL("https://overcast.fm/+AbCdEfGh"), true);
  assert.equal(isKnownPodcastPageURL("https://www.xiaoyuzhoufm.com/episode/6700abc"), true);
  assert.equal(isKnownPodcastPageURL("https://example.com/blog/post"), false);

  const spotifySource = makeInitialLinkSource("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk");
  assert.equal(spotifySource.platformID, "podcast");
  assert.equal(spotifySource.platformName, "Podcast");
  assert.equal(isSupportedMediaLinkURL("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk"), true);
  assert.equal(isSupportedMediaLinkURL("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"), false);
});

test("extractPodcastMetadataFromHtml extracts og:audio and alternate RSS links", () => {
  const html = `<html><head>
    <meta property="og:title" content="Deep Focus Episode" />
    <meta property="og:audio" content="https://cdn.example.com/audio/deep-focus.mp3" />
    <meta property="og:image" content="https://cdn.example.com/cover.jpg" />
    <link rel="alternate" type="application/rss+xml" href="/feeds/podcast.xml" />
  </head></html>`;

  const meta = extractPodcastMetadataFromHtml(html, "https://overcast.fm/+AbCdEf");
  assert.equal(meta.title, "Deep Focus Episode");
  assert.equal(meta.audioUrl, "https://cdn.example.com/audio/deep-focus.mp3");
  assert.equal(meta.artworkUrl, "https://cdn.example.com/cover.jpg");
  assert.equal(meta.rssUrl, "https://overcast.fm/feeds/podcast.xml");
});

test("Spotify episode URL bridges to public RSS and refuses unmatched exclusive episodes", async t => {
  const episodeURL = "https://open.spotify.com/episode/ep123";
  const exclusiveURL = "https://open.spotify.com/episode/exclusive999";
  const feedUrl = "https://feeds.megaphone.fm/hubermanlab";
  const rss = `<rss><channel>
    <title>Huberman Lab</title>
    <itunes:author>Andrew Huberman</itunes:author>
    <item>
      <title>Master Your Sleep &amp; Be More Alert</title>
      <guid>ep-sleep-1</guid>
      <enclosure url="https://cdn.example.com/sleep.mp3" />
      <podcast:transcript url="https://cdn.example.com/sleep.vtt" type="text/vtt" />
    </item>
  </channel></rss>`;

  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.startsWith("https://open.spotify.com/oembed")) {
      if (url.includes("exclusive999")) {
        return Response.json({ title: "Secret Exclusive Episode" });
      }
      return Response.json({ title: "Master Your Sleep & Be More Alert", thumbnail_url: "https://cdn.example.com/thumb.jpg" });
    }
    if (url === episodeURL) {
      return new Response(`<html><head>
        <meta property="og:title" content="Master Your Sleep &amp; Be More Alert" />
        <meta property="og:description" content="Listen to this episode from Huberman Lab on Spotify." />
      </head></html>`);
    }
    if (url === exclusiveURL) {
      return new Response(`<html><head>
        <meta property="og:title" content="Secret Exclusive Episode" />
        <meta property="og:description" content="Listen to this episode from Spotify Exclusive Only Show on Spotify." />
      </head></html>`);
    }
    if (url.startsWith("https://itunes.apple.com/search")) {
      if (url.includes("Exclusive")) {
        return Response.json({ results: [] });
      }
      return Response.json({
        results: [{
          collectionId: 1545953110,
          collectionName: "Huberman Lab",
          artistName: "Andrew Huberman",
          feedUrl
        }]
      });
    }
    if (url === feedUrl) {
      return new Response(rss);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });

  const resolved = await resolvePodcastEpisode(episodeURL);
  assert.equal(resolved.resolvedURL, episodeURL);
  assert.equal(resolved.audioUrl, "https://cdn.example.com/sleep.mp3");
  assert.equal(resolved.transcriptUrl, "https://cdn.example.com/sleep.vtt");
  assert.equal(resolved.showTitle, "Huberman Lab");

  await assert.rejects(
    resolvePodcastEpisode(exclusiveURL),
    (error: unknown) => error instanceof PodcastExclusiveUnavailableError
  );
});

test("Spotify show URL and generic podcast page resolve followable RSS channels", async t => {
  const showURL = "https://open.spotify.com/show/79CkJF3UJTHFV8Dse3Oy0P";
  const overcastURL = "https://overcast.fm/+AbCdEfGh";
  const feedUrl = "https://feeds.megaphone.fm/hubermanlab";
  const rss = `<rss><channel>
    <title>Huberman Lab</title>
    <itunes:author>Andrew Huberman</itunes:author>
    <item>
      <title>Focus Toolkit</title>
      <guid>ep-focus</guid>
      <enclosure url="https://cdn.example.com/focus.mp3" />
    </item>
  </channel></rss>`;

  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.startsWith("https://open.spotify.com/oembed")) {
      return Response.json({ title: "Huberman Lab" });
    }
    if (url.startsWith("https://itunes.apple.com/search")) {
      return Response.json({
        results: [{
          collectionId: 1545953110,
          collectionName: "Huberman Lab",
          artistName: "Andrew Huberman",
          feedUrl
        }]
      });
    }
    if (url === overcastURL) {
      return new Response(`<html><head>
        <meta property="og:title" content="Focus Toolkit" />
        <meta property="og:audio" content="https://cdn.example.com/focus.mp3" />
        <link rel="alternate" type="application/rss+xml" href="${feedUrl}" />
      </head></html>`);
    }
    if (url === feedUrl) {
      return new Response(rss);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });

  const spotifyChannel = await resolveFollowChannelFromURL(showURL);
  assert.equal(spotifyChannel.platform, "podcast");
  assert.equal(spotifyChannel.channelKey, "podcast:itunes:1545953110");
  assert.equal(spotifyChannel.feedUrl, feedUrl);
  assert.equal(spotifyChannel.sourceUrl, showURL);

  const overcastEpisode = await resolvePodcastEpisode(overcastURL);
  assert.equal(overcastEpisode.audioUrl, "https://cdn.example.com/focus.mp3");
  assert.equal(overcastEpisode.title, "Focus Toolkit");

  assert.ok(scoreTitleMatch("Huberman Lab", "Huberman Lab") === 1);
  assert.ok(scoreTitleMatch("Huberman Lab", "Unrelated Cooking Show") < 0.3);
});

test("parsePodcastRssFeed filters non-audio media, handles partial pubDate, and avoids entity/codepoint bugs", async t => {
  const { assertSafePublicURL, isPodcastFeedURL, parsePodcastRssFeed } = await import("./podcast.js");

  assert.equal(isPodcastFeedURL("https://example.com/feed"), true);
  assert.equal(isPodcastFeedURL("https://example.com/feed/"), true);
  assert.equal(isPodcastFeedURL("https://example.com/blog/feed.xml"), true);
  assert.equal(isPodcastFeedURL("https://example.com/atom.xml"), true);

  assert.throws(() => assertSafePublicURL("http://[::ffff:127.0.0.1]/audio.mp3"));
  assert.throws(() => assertSafePublicURL("http://100.64.0.1/feed.xml"));
  assert.throws(() => assertSafePublicURL("http://2130706433/feed.xml"));

  const xml = `<rss><channel>
    <title>Mixed &amp;lt;Feed&amp;gt; &#999999999;</title>
    <item>
      <title>Blog Post With Cover Image Only</title>
      <guid>blog-1</guid>
      <media:content url="https://cdn.example.com/cover.jpg" type="image/jpeg" />
    </item>
    <item>
      <title>Old Episode</title>
      <guid>ep-old</guid>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
      <media:content url="https://cdn.example.com/cover.jpg" type="image/jpeg" />
      <enclosure url="https://cdn.example.com/old.mp3" type="audio/mpeg" />
    </item>
    <item>
      <title>Undated Episode</title>
      <guid>ep-undated</guid>
      <enclosure url="https://cdn.example.com/undated.mp3" type="audio/mpeg" />
    </item>
    <item>
      <title>Newest Episode</title>
      <guid>ep-new</guid>
      <pubDate>Fri, 10 Jan 2025 10:00:00 GMT</pubDate>
      <enclosure url="https://cdn.example.com/new.mp3" type="audio/mpeg" />
    </item>
  </channel></rss>`;

  const parsed = parsePodcastRssFeed(xml);
  assert.equal(parsed.title, "Mixed &lt;Feed&gt;");
  assert.deepEqual(parsed.items.map(i => i.key), ["ep-new", "ep-old", "ep-undated"]);
  assert.equal(parsed.items[1].audioUrl, "https://cdn.example.com/old.mp3");

  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "https://overcast.fm/+noaudio") {
      return new Response('<link rel="alternate" type="application/rss+xml" href="https://blog.example.com/feed.xml">');
    }
    if (url === "https://blog.example.com/feed.xml") {
      return new Response(`<rss><channel><title>Text Blog</title><item><title>Hello</title></item></channel></rss>`);
    }
    if (url === "https://redirect.example.com/feed.xml") {
      return new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8080/secret" } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  await assert.rejects(resolveFollowChannelFromURL("https://overcast.fm/+noaudio"), /audio episodes/i);
  await assert.rejects(resolveFollowChannelFromURL("https://blog.example.com/feed.xml"), /audio episodes/i);
  await assert.rejects(resolveFollowChannelFromURL("https://redirect.example.com/feed.xml"), /Private or local/);
});

test("Atom podcast follows audio enclosures and preserves the episode page", async t => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Demo</title>
    <entry><id>ep1</id><title>Episode</title><updated>2026-03-01T00:00:00Z</updated>
    <link rel="enclosure" type="image/jpeg" href="https://example.org/cover.jpg"/>
    <link href="https://example.org/episode" rel="alternate"/>
    <link rel="enclosure" type="audio/mpeg" href="https://example.org/a.mp3"/></entry></feed>`;
  t.mock.method(globalThis, "fetch", async () => new Response(xml));
  const channel = await resolveFollowChannelFromURL("https://example.org/atom.xml");
  assert.equal(channel.latestItem?.key, "ep1");
  assert.equal(channel.latestItem?.url, "https://example.org/a.mp3");
  assert.equal(parsePodcastRssFeed(xml).items[0].link, "https://example.org/episode");
});

test("podcast connections reject a mixed DNS answer before opening a socket", async t => {
  const lookup = t.mock.method(dns, "lookup", (_host: string, _options: unknown, done: Function) => {
    queueMicrotask(() => done(null, [
      { address: "192.0.2.1", family: 4 },
      { address: "127.0.0.1", family: 4 }
    ]));
  });
  await assert.rejects(fetchSafePublicResponse("https://feed.invalid/episodes"), (error: Error) => {
    assert.match(String(error.cause), /Private or local/);
    return true;
  });
  assert.equal(lookup.mock.callCount(), 1);
});

test("podcast feed errors classify restricted HTML pages, 403 responses after single UA fallback, and timeouts", async t => {
  const {
    PodcastFeedError,
    fetchLatestFeedItem,
    formatFollowChannelError,
    looksLikeHtmlInsteadOfFeed
  } = await import("./podcast.js");

  assert.equal(looksLikeHtmlInsteadOfFeed("<!doctype html><html><title>403</title></html>", "text/html"), true);
  assert.equal(looksLikeHtmlInsteadOfFeed("<rss><channel><title>OK</title></channel></rss>", "text/html"), false);

  let callCount = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    callCount += 1;
    if (url === "https://feed.xyzfm.space/blocked") {
      return new Response("<!doctype html><html><head><title>403 · 无法访问</title></head></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
    if (url === "https://feed.example.com/forbidden.xml") {
      return new Response("Forbidden", { status: 403 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  await assert.rejects(
    fetchLatestFeedItem({ platform: "podcast", feedUrl: "https://feed.xyzfm.space/blocked" }),
    (error: unknown) => error instanceof PodcastFeedError && error.code === "feed_access_restricted"
  );
  assert.equal(callCount, 2);

  callCount = 0;
  await assert.rejects(
    fetchLatestFeedItem({ platform: "podcast", feedUrl: "https://feed.example.com/forbidden.xml" }),
    (error: unknown) => error instanceof PodcastFeedError && error.code === "feed_access_restricted"
  );
  assert.equal(callCount, 2);

  const timeoutFormatted = formatFollowChannelError(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
  assert.equal(timeoutFormatted.reason, "feed_unavailable");
});
