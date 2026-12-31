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
};

function extractApplePodcastId(input: string): string | null {
  const match = input.match(/podcasts\.apple\.com\/[^?\s#]*\/id(\d{5,15})/i);
  if (match?.[1]) return match[1];
  const bare = input.match(/^id?(\d{6,15})$/i);
  return bare?.[1] || null;
}

async function resolveSpotifyShowTitle(url: string): Promise<string | null> {
  try {
    const oembed = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
    const res = await fetch(oembed, {
      headers: { "User-Agent": "ChillScriptRSSFinder/1.0" },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string };
    return data.title?.trim() || null;
  } catch {
    return null;
  }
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
    if (/open\.spotify\.com\/(show|episode)\//i.test(rawQuery)) {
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
