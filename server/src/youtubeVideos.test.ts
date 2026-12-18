import test from "node:test";
import assert from "node:assert/strict";
import { fetchRecentFeedItems, resolveFollowChannelFromURL } from "./podcast.js";
import { parseVideosPage } from "./youtubeVideos.js";

const channel = "UCabcdefghijklmnopqrstuv";
const source = "https://www.youtube.com/channel/" + channel;
const feedUrl = "https://www.youtube.com/feeds/videos.xml?channel_id=" + channel;
const playlist = "UULF" + channel.slice(2);
const card = (videoId: string, extra = {}) => ({ richItemRenderer: { content: {
  videoRenderer: { videoId, title: { runs: [{ text: "Live music tutorial" }] }, ...extra }
} } });
const page = (contents: unknown[], tab = "/@creator/videos") => {
  const data = {
    metadata: { channelMetadataRenderer: { externalId: channel, title: "Creator" } },
    contents: { twoColumnBrowseResultsRenderer: { tabs: [
      { tabRenderer: { selected: true, endpoint: { commandMetadata: { webCommandMetadata: { url: tab } } },
        content: { richGridRenderer: { contents } } } }
    ] } }
  };
  return "<script>var ytInitialData = " + JSON.stringify(data) + ";</script>";
};
const model = { richItemRenderer: { content: { lockupViewModel: {
  contentId: "abcdefghijk", contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
  metadata: { lockupMetadataViewModel: { title: { content: "New video" } } }
} } } };
const html = page([model, card("abcdefghijk"), card("12345678901"),
  card("12345678902", { badges: [{ style: "BADGE_STYLE_TYPE_LIVE_NOW" }] }),
  card("12345678903", { endpoint: { url: "/shorts/12345678903" } }),
  card("12345678904", { upcomingEventData: {} }),
  { richSectionRenderer: { content: card("12345678905") } }]);

test("Videos grid ignores other shelves, duplicate IDs, live badges, upcoming events and Shorts", () => {
  assert.deepEqual(parseVideosPage(html, channel, 10).recentItems.map(v => v.key), ["abcdefghijk", "12345678901"]);
  for (const invalid of [page([model], "/@creator/streams"), page([model], "/@creator/shorts"),
    html.replace(channel, "other"), page([]), "<html>consent</html>"]) {
    assert.throws(() => parseVideosPage(invalid, channel, 10));
  }
});

test("resolve and refresh use UULF first, then Videos only, never the mixed feed", async t => {
  const xml = `<feed><yt:playlistId>${playlist}</yt:playlistId><yt:channelId>${channel}</yt:channelId>
    <title>Videos</title><author><name>Creator</name></author>
    <entry><yt:videoId>abcdefghijk</yt:videoId><title>RSS</title></entry></feed>`;
  let rss = xml;
  let fallback = html;
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    if (url.endsWith("playlist_id=" + playlist)) return new Response(rss, { status: rss ? 200 : 503 });
    if (url === source + "/videos?hl=en") return new Response(fallback);
    throw new Error("unexpected request");
  });
  const resolved = await resolveFollowChannelFromURL(source);
  assert.equal(resolved.title, "Creator");
  assert.equal(resolved.latestItem?.title, "RSS");
  assert.equal(urls.length, 1);
  for (rss of ["", "<html>error</html>", xml.replace(playlist, "mixed"), xml.replace("</entry>", '<link href="https://www.youtube.com/live/abcdefghijk"/></entry>')]) {
    const items = await fetchRecentFeedItems({ platform: "youtube", feedUrl, limit: 1 });
    assert.deepEqual(items.map(v => v.title), ["New video"]);
    assert.equal((await resolveFollowChannelFromURL(source)).latestItem?.key, "abcdefghijk");
  }
  fallback = page([model], "/@creator/streams");
  await assert.rejects(fetchRecentFeedItems({ platform: "youtube", feedUrl }));
  assert.equal(urls.includes(feedUrl), false);
});
