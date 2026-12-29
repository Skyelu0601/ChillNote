"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import type { TranscriptCategoryId } from "@/lib/transcript-pages";

export type DirectoryEpisodeItem = {
  slug: string;
  title: string;
  creator: string;
  creatorSlug: string;
  shortCreator: string;
  category: TranscriptCategoryId;
  categoryLabel: string;
  publishedAt: string;
  durationHuman: string;
  estimatedWords: number;
  summary: string;
};

export type DirectoryCreatorItem = {
  slug: string;
  name: string;
  shortName: string;
  category: TranscriptCategoryId;
  count: number;
};

export type DirectoryCategoryItem = {
  id: TranscriptCategoryId;
  label: string;
  description: string;
};

export function TranscriptsDirectory({
  episodes,
  creators,
  categories,
}: {
  episodes: DirectoryEpisodeItem[];
  creators: DirectoryCreatorItem[];
  categories: DirectoryCategoryItem[];
}) {
  const [activeCategory, setActiveCategory] = useState<"all" | TranscriptCategoryId>("all");
  const [activeCreator, setActiveCreator] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(24);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: episodes.length };
    for (const ep of episodes) {
      counts[ep.category] = (counts[ep.category] || 0) + 1;
    }
    return counts;
  }, [episodes]);

  const visibleCreators = useMemo(() => {
    if (activeCategory === "all") return creators;
    return creators.filter(c => c.category === activeCategory);
  }, [creators, activeCategory]);

  const filteredEpisodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return episodes.filter(ep => {
      if (activeCategory !== "all" && ep.category !== activeCategory) return false;
      if (activeCreator !== "all" && ep.creatorSlug !== activeCreator) return false;
      if (!q) return true;
      return (
        ep.title.toLowerCase().includes(q) ||
        ep.creator.toLowerCase().includes(q) ||
        ep.shortCreator.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q)
      );
    });
  }, [episodes, activeCategory, activeCreator, query]);

  const selectedCreatorObj = useMemo(
    () => (activeCreator === "all" ? null : creators.find(c => c.slug === activeCreator) || null),
    [creators, activeCreator]
  );

  function selectCategory(cat: "all" | TranscriptCategoryId) {
    setActiveCategory(cat);
    setActiveCreator("all");
    setVisibleCount(24);
  }

  function selectCreator(slug: string) {
    setActiveCreator(prev => (prev === slug ? "all" : slug));
    setVisibleCount(24);
  }

  const displayedEpisodes = useMemo(
    () => filteredEpisodes.slice(0, visibleCount),
    [filteredEpisodes, visibleCount]
  );
  const remainingCount = Math.max(0, filteredEpisodes.length - displayedEpisodes.length);

  return (
    <section aria-label="Browse podcast transcripts">
      <div className="directory-controls">
        <div className="directory-top-row">
          <div className="directory-tabs" role="tablist" aria-label="Filter by topic">
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === "all"}
              className={`dir-tab${activeCategory === "all" ? " active" : ""}`}
              onClick={() => selectCategory("all")}
            >
              <span>All</span>
              <small>{categoryCounts.all || 0}</small>
            </button>
            {categories.map(cat => {
              const count = categoryCounts[cat.id] || 0;
              if (count === 0) return null;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`dir-tab${isActive ? " active" : ""}`}
                  onClick={() => selectCategory(cat.id)}
                >
                  <span>{cat.label}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </div>

          <div className="tool-search-box directory-search">
            <Search size={14} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setVisibleCount(24);
              }}
              placeholder="Search episodes or shows…"
              aria-label="Search episodes or shows"
            />
            {query && (
              <button
                type="button"
                className="tool-search-clear"
                onClick={() => {
                  setQuery("");
                  setVisibleCount(24);
                }}
                aria-label="Clear search"
              >
                <X size={13} aria-hidden />
              </button>
            )}
          </div>
        </div>

        {visibleCreators.length > 1 && (
          <div className="directory-shows-row" aria-label="Filter by show">
            <button
              type="button"
              className={`dir-show-chip${activeCreator === "all" ? " active" : ""}`}
              onClick={() => {
                setActiveCreator("all");
                setVisibleCount(24);
              }}
            >
              All shows
            </button>
            {visibleCreators.map(show => (
              <button
                key={show.slug}
                type="button"
                className={`dir-show-chip${activeCreator === show.slug ? " active" : ""}`}
                onClick={() => selectCreator(show.slug)}
              >
                <span>{show.shortName}</span>
                <small>{show.count}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      {selectedCreatorObj && (
        <div className="directory-active-bar">
          <span>
            Showing <strong>{filteredEpisodes.length}</strong>{" "}
            {filteredEpisodes.length === 1 ? "episode" : "episodes"} from{" "}
            <strong>{selectedCreatorObj.name}</strong>
          </span>
          <a href={`/transcripts/creator/${selectedCreatorObj.slug}`} className="inline-link">
            Open show archive →
          </a>
        </div>
      )}

      {filteredEpisodes.length === 0 ? (
        <div className="directory-empty">
          <p>No matching transcripts found.</p>
          <button
            type="button"
            className="tx-btn"
            onClick={() => {
              setActiveCategory("all");
              setActiveCreator("all");
              setQuery("");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          <div className="apple-notes-grid">
            {displayedEpisodes.map(entry => (
              <a key={entry.slug} href={`/transcripts/${entry.slug}`} className="apple-note-card">
                <div className="note-card-top">
                  <span className="note-category-tag">{entry.categoryLabel}</span>
                  <span className="note-meta">
                    {entry.shortCreator} · {entry.durationHuman}
                  </span>
                </div>
                <h2>{entry.title}</h2>
                {entry.summary && <p className="note-summary">{entry.summary}</p>}
                <span className="apple-link-inline">
                  Read summary &amp; transcript <ChevronRight size={14} aria-hidden />
                </span>
              </a>
            ))}
          </div>

          {remainingCount > 0 && (
            <div className="directory-load-more">
              <button
                type="button"
                className="tx-btn"
                onClick={() => setVisibleCount(c => c + 24)}
              >
                <span>
                  Load more episodes ({remainingCount} remaining)
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
