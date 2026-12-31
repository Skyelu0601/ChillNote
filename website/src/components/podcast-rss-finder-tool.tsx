"use client";

import { FormEvent, useState } from "react";
import { ArrowUpRight, Check, Copy, Rss, Search } from "lucide-react";

type PodcastFeedResult = {
  id: number;
  name: string;
  artist: string;
  feedUrl: string;
  artworkUrl: string;
  episodeCount: number;
  genre: string;
  appleUrl: string;
  lastUpdated?: string;
};

const QUICK_EXAMPLES = [
  "Huberman Lab",
  "The Joe Rogan Experience",
  "All-In Podcast",
  "The Diary Of A CEO",
  "Lex Fridman Podcast",
];

function track(event: string, extra: Record<string, string> = {}) {
  const w = window as Window & { dataLayer?: object[] };
  (w.dataLayer ||= []).push({ event, tool_slug: "podcast-rss-finder", ...extra });
}

export function PodcastRssFinderTool() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PodcastFeedResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);

  async function runLookup(input: string) {
    const trimmed = input.trim();
    if (!trimmed) return;
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      const res = await fetch(`/api/podcast-rss?q=${encodeURIComponent(trimmed)}`);
      const data = (await res.json()) as { results?: PodcastFeedResult[]; error?: string };
      if (!res.ok) {
        setResults([]);
        setError(data.error || "Could not find an RSS feed for that query.");
      } else {
        setResults(data.results || []);
        track("free_tool_transcript_completed", { query_len: String(trimmed.length) });
      }
    } catch {
      setResults([]);
      setError("Network error while looking up podcast feeds. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void runLookup(query);
  }

  async function copyFeedUrl(item: PodcastFeedResult) {
    try {
      await navigator.clipboard.writeText(item.feedUrl);
      setCopiedId(item.id);
      track("free_tool_result_copied");
      setTimeout(() => setCopiedId(prev => (prev === item.id ? null : prev)), 1500);
    } catch {
      /* ignore */
    }
  }

  return (
    <section className="tool-workspace" aria-label="Podcast RSS feed finder">
      <form className="tool-form" onSubmit={onSubmit}>
        <div className="tool-form-top">
          <label htmlFor="rss-finder-input">
            <Rss size={15} aria-hidden />
            <span>Podcast name or Apple Podcasts link</span>
          </label>
          <span className="tool-url-hint">Free · Instant · Public RSS feeds</span>
        </div>

        <div className="tool-url-row">
          <input
            id="rss-finder-input"
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search a show (e.g. Huberman Lab) or paste podcasts.apple.com/…"
            autoComplete="off"
          />
          <button type="submit" className="home-button primary" disabled={loading || !query.trim()}>
            <Search size={15} aria-hidden />
            <span>{loading ? "Searching…" : "Find RSS"}</span>
          </button>
        </div>

        <div className="rss-examples-row">
          <span>Try:</span>
          {QUICK_EXAMPLES.map(example => (
            <button
              key={example}
              type="button"
              className="tool-sample-trigger"
              onClick={() => {
                setQuery(example);
                void runLookup(example);
              }}
            >
              {example}
            </button>
          ))}
        </div>
      </form>

      {error && <p className="tool-error">{error}</p>}

      {searched && !loading && !error && results.length === 0 && (
        <div className="tool-empty">
          <h2>No public RSS feed found</h2>
          <p>
            Try searching by the exact podcast title. Spotify-exclusive or private subscriber-only feeds don&apos;t publish a public RSS URL.
          </p>
        </div>
      )}

      {results.length > 0 && (
        <div className="tool-results">
          <p className="tool-match-count">
            Found {results.length} {results.length === 1 ? "podcast feed" : "podcast feeds"}
          </p>
          <div className="rss-results-list">
            {results.map(item => (
              <div className="rss-result-card" key={item.id}>
                <div className="rss-card-head">
                  {item.artworkUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.artworkUrl}
                      alt={`${item.name} artwork`}
                      className="rss-artwork"
                      width={56}
                      height={56}
                    />
                  )}
                  <div className="rss-card-info">
                    <h3>{item.name}</h3>
                    <p>
                      {item.artist}
                      {item.episodeCount > 0 ? ` · ${item.episodeCount.toLocaleString("en-US")} episodes` : ""}
                      {item.genre ? ` · ${item.genre}` : ""}
                      {item.lastUpdated ? ` · Updated ${item.lastUpdated}` : ""}
                    </p>
                  </div>
                </div>

                <div className="rss-url-box">
                  <code>{item.feedUrl}</code>
                  <div className="rss-url-actions">
                    <button
                      type="button"
                      className="tool-pill-btn primary"
                      onClick={() => void copyFeedUrl(item)}
                    >
                      {copiedId === item.id ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                      <span>{copiedId === item.id ? "Copied" : "Copy RSS"}</span>
                    </button>
                    <a
                      href={item.feedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tool-pill-btn"
                    >
                      <span>Open XML</span>
                      <ArrowUpRight size={13} aria-hidden />
                    </a>
                    <a
                      href={`/podcast-transcript?url=${encodeURIComponent(item.appleUrl || item.feedUrl)}`}
                      className="tool-pill-btn"
                    >
                      <span>Transcribe →</span>
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
