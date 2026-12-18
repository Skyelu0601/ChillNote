import { z } from "zod";
import { sanitizeUnicodeText, type FeedItemCandidate } from "./podcast.js";

// Only consider direct children of the selected Videos grid. Recursing through
// ytInitialData would pick up recommendations, Shorts shelves and live tabs.
const videosTab = z.object({
  tabRenderer: z.object({
    selected: z.literal(true),
    endpoint: z.object({ commandMetadata: z.object({
      webCommandMetadata: z.object({ url: z.string().regex(/\/videos\/?(?:\?.*)?$/) })
    }) }),
    content: z.object({ richGridRenderer: z.object({ contents: z.array(z.unknown()) }) })
  })
});
const videoCard = z.object({
  richItemRenderer: z.object({ content: z.object({
    lockupViewModel: z.object({
      contentType: z.literal("LOCKUP_CONTENT_TYPE_VIDEO"),
      contentId: z.string(),
      metadata: z.object({ lockupMetadataViewModel: z.object({ title: z.object({ content: z.string() }) }) })
    }).optional(),
    videoRenderer: z.object({
      videoId: z.string(),
      title: z.object({
        runs: z.array(z.object({ text: z.string() })).optional(),
        simpleText: z.string().optional()
      })
    }).optional()
  }) })
});

export function parseVideosPage(html: string, channelId: string, limit: number) {
  const match = /(?:var\s+)?ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/i.exec(html);
  if (!match) throw new Error("missing_videos_page");
  const data = JSON.parse(match[1]);
  const meta = data?.metadata?.channelMetadataRenderer;
  if (meta?.externalId !== channelId || typeof meta.title !== "string" || !meta.title.trim()) {
    throw new Error("wrong_channel");
  }
  const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs;
  const selected = videosTab.parse(Array.isArray(tabs) && tabs.find(t => t?.tabRenderer?.selected));
  const items = new Map<string, FeedItemCandidate>();
  for (const card of selected.tabRenderer.content.richGridRenderer.contents) {
    const parsed = videoCard.safeParse(card);
    if (!parsed.success) continue;
    const { lockupViewModel: model, videoRenderer: video } = parsed.data.richItemRenderer.content;
    const key = model?.contentId ?? video?.videoId;
    const title = model?.metadata.lockupMetadataViewModel.title.content ??
      video?.title.simpleText ?? video?.title.runs?.map(run => run.text).join("");
    if (!key || !/^[\w-]{11}$/.test(key) || !title?.trim() || items.has(key)) continue;
    // Check structured badges and navigation, never classify by title or duration.
    if (/"(?:style|badgeStyle|iconType|overlayStyle)":"[^"]*(?:LIVE|SHORTS|UPCOMING|PREMIERE)|"upcomingEventData":|"url":"\/(?:shorts|live)\//i.test(JSON.stringify(card))) continue;
    items.set(key, {
      key, title: sanitizeUnicodeText(title.trim()), url: "https://www.youtube.com/watch?v=" + key,
      thumbnailUrl: "https://i.ytimg.com/vi/" + key + "/hqdefault.jpg"
    });
    if (items.size >= limit) break;
  }
  if (!items.size) throw new Error("no_verified_videos");
  return { authorName: sanitizeUnicodeText(meta.title.trim()), recentItems: [...items.values()] };
}
