import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ItunesResult = {
  collectionId?: number;
  trackId?: number;
  collectionName?: string;
  artistName?: string;
  feedUrl?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
  trackCount?: number;
  primaryGenreName?: string;
  collectionViewUrl?: string;
  releaseDate?: string;
};

type PodcastFeedResult = {
  id: number;
  name: string;
  artist: string;
  feedUrl: string;
  artworkUrl: string;
  episodeCount: number;
  genre: string;
  appleUrl: string;
  lastUpdated: string;
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function extractMeta(html: string, names: string[]): string | null {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m?.[1]?.trim()) return decodeHtmlEntities(m[1].trim());
    }
  }
  return null;
}

function cleanSpotifyTitle(value?: string | null): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/\s*\|\s*(?:Listen to the )?Podcast on Spotify\s*$/i, "")
    .replace(/\s*[-–—]\s*Spotify\s*$/i, "")
    .trim();
  if (!cleaned || /^Spotify(?:\s*[-–—]\s*Web Player)?$/i.test(cleaned)) return null;
  return cleaned;
}

function extractApplePodcastId(input: string): string | null {
  const match = input.match(/podcasts\.apple\.com\/[^?\s#]*\/id(\d{5,15})/i);
  if (match?.[1]) return match[1];
  const bare = input.match(/^id?(\d{6,15})$/i);
  return bare?.[1] || null;
}

function parseSpotifyUrl(input: string): { kind: "show" | "episode" | "short"; id?: string; url: string } | null {
  const urlMatch = input.match(/https?:\/\/[^\s<>"'`]+/i);
  const candidate = (urlMatch?.[0] || input).trim().replace(/[),.;!?]+$/, "");

  const direct = candidate.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(show|episode)\/([A-Za-z0-9]+)/i
  );
  if (direct?.[1] && direct?.[2]) {
    const kind = direct[1].toLowerCase() as "show" | "episode";
    return { kind, id: direct[2], url: `https://open.spotify.com/${kind}/${direct[2]}` };
  }
  if (/^https?:\/\/(?:spotify\.link|spoti\.fi)\//i.test(candidate)) {
    return { kind: "short", url: candidate };
  }
  return null;
}

async function resolveSpotifyShowTitle(rawInput: string): Promise<string | null> {
  let target = parseSpotifyUrl(rawInput);
  if (!target) return null;

  try {
    if (target.kind === "short") {
      const redirectRes = await fetch(target.url, {
        headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
        redirect: "follow",
        signal: AbortSignal.timeout(6000),
      });
      const resolved = parseSpotifyUrl(redirectRes.url);
      if (!resolved || resolved.kind === "short") return null;
      target = resolved;
    }

    const kind = target.kind;
    const id = target.id!;
    const canonical = `https://open.spotify.com/${kind}/${id}`;
    const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`;
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonical)}`;

    const [embedHtml, pageHtml, oembedData] = await Promise.all([
      fetch(embedUrl, {
        headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
        signal: AbortSignal.timeout(6000),
      })
        .then(r => (r.ok ? r.text() : null))
        .catch(() => null),
      fetch(canonical, {
        headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
        signal: AbortSignal.timeout(6000),
      })
        .then(r => (r.ok ? r.text() : null))
        .catch(() => null),
      fetch(oembedUrl, {
        headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
        signal: AbortSignal.timeout(6000),
      })
        .then(r => (r.ok ? (r.json() as Promise<{ title?: string }>) : null))
        .catch(() => null),
    ]);

    // 1. Verified Spotify Embed __NEXT_DATA__ entity (most reliable for both show & episode URLs)
    if (embedHtml) {
      try {
        const jsonStr = embedHtml.match(
          /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
        )?.[1];
        if (jsonStr) {
          const parsed = JSON.parse(jsonStr) as {
            props?: {
              pageProps?: {
                state?: {
                  data?: {
                    entity?: {
                      type?: string;
                      id?: string;
                      name?: string;
                      title?: string;
                      subtitle?: string;
                      relatedEntityUri?: string;
                    };
                  };
                };
              };
            };
          };
          const entity = parsed.props?.pageProps?.state?.data?.entity;
          if (entity) {
            if (kind === "episode" && entity.type === "episode" && typeof entity.subtitle === "string" && entity.subtitle.trim()) {
              return entity.subtitle.trim();
            }
            if (kind === "show") {
              if (entity.type === "show" && (entity.name || entity.title)) {
                return (entity.name || entity.title || "").trim() || null;
              }
              if (
                entity.type === "episode" &&
                entity.relatedEntityUri === `spotify:show:${id}` &&
                typeof entity.subtitle === "string" &&
                entity.subtitle.trim()
              ) {
                return entity.subtitle.trim();
              }
            }
          }
        }
      } catch {
        /* fall through to HTML meta */
      }
    }

    // 2. Public Spotify page SSR meta tags
    if (pageHtml) {
      const ogTitle = cleanSpotifyTitle(extractMeta(pageHtml, ["og:title", "twitter:title"]));
      const ogDesc = extractMeta(pageHtml, ["og:description", "description", "twitter:description"]) || "";
      const htmlTitleRaw = pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
      const htmlTitle = cleanSpotifyTitle(htmlTitleRaw ? decodeHtmlEntities(htmlTitleRaw) : null);

      if (kind === "show") {
        if (ogTitle) return ogTitle;
        if (htmlTitle) return htmlTitle;
      } else {
        const fromMatch =
          ogDesc.match(/^(.+?)\s+[·•]\s+(?:Podcast\s+)?Episode\b/i) ??
          ogDesc.match(/episode from\s+(.+?)\s+on Spotify/i) ??
          ogDesc.match(/Listen to\s+(.+?)\s+on Spotify/i);
        if (fromMatch?.[1]?.trim()) return fromMatch[1].trim();

        if (htmlTitle) {
          const parts = htmlTitle.split(/\s+[-–—]\s+/);
          if (parts.length >= 2) {
            const candidate = parts[parts.length - 1]?.trim();
            if (candidate && candidate.toLowerCase() !== "spotify") return candidate;
          }
        }
      }
    }

    // 3. oEmbed fallback
    return cleanSpotifyTitle(oembedData?.title);
  } catch {
    return null;
  }
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function mapItunesResults(items: ItunesResult[]): PodcastFeedResult[] {
  const out: PodcastFeedResult[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const feedUrl = item.feedUrl?.trim() || "";
    const name = item.collectionName?.trim() || "";
    if (!feedUrl || !name || seen.has(feedUrl)) continue;
    seen.add(feedUrl);
    out.push({
      id: item.collectionId || item.trackId || out.length + 1,
      name,
      artist: item.artistName?.trim() || "",
      feedUrl,
      artworkUrl: item.artworkUrl600 || item.artworkUrl100 || "",
      episodeCount: item.trackCount || 0,
      genre: item.primaryGenreName?.trim() || "Podcast",
      appleUrl: item.collectionViewUrl?.trim() || "",
      lastUpdated: formatReleaseDate(item.releaseDate),
    });
  }
  return out;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get("q") || "").trim().slice(0, 300);

  if (!rawQuery) {
    return NextResponse.json({ error: "Enter a podcast name or Apple Podcasts link." }, { status: 400 });
  }

  try {
    const appleId = extractApplePodcastId(rawQuery);
    if (appleId) {
      const lookupRes = await fetch(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(appleId)}&entity=podcast`,
        {
          headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
          signal: AbortSignal.timeout(10000),
        }
      );
      if (lookupRes.ok) {
        const lookupData = (await lookupRes.json()) as { results?: ItunesResult[] };
        const mapped = mapItunesResults(lookupData.results || []);
        if (mapped.length > 0) {
          return NextResponse.json({ query: rawQuery, results: mapped });
        }
      }
    }

    let searchTerm = rawQuery;
    if (parseSpotifyUrl(rawQuery)) {
      const resolved = await resolveSpotifyShowTitle(rawQuery);
      if (resolved) searchTerm = resolved;
    }

    const searchRes = await fetch(
      `https://itunes.apple.com/search?media=podcast&entity=podcast&limit=8&term=${encodeURIComponent(searchTerm)}`,
      {
        headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!searchRes.ok) {
      return NextResponse.json({ error: "Could not reach podcast directory. Please try again." }, { status: 502 });
    }
    const searchData = (await searchRes.json()) as { results?: ItunesResult[] };
    const results = mapItunesResults(searchData.results || []);
    return NextResponse.json({ query: searchTerm, results });
  } catch {
    return NextResponse.json({ error: "Lookup timed out. Please try again." }, { status: 504 });
  }
}
