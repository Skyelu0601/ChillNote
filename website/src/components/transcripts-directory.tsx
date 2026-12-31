"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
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

const PAGE_SIZE = 12;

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
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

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
    setVisibleCount(PAGE_SIZE);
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

          <div className="directory-filters-right">
            {visibleCreators.length > 1 && (
              <select
                className="directory-show-select"
                value={activeCreator}
                aria-label="Filter by podcast show"
                onChange={e => {
                  setActiveCreator(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <option value="all">All shows ({visibleCreators.length})</option>
                {visibleCreators.map(show => (
                  <option key={show.slug} value={show.slug}>
                    {show.shortName} ({show.count})
                  </option>
                ))}
              </select>
            )}

            <div className="tool-search-box directory-search">
              <Search size={14} aria-hidden />
              <input
                type="search"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="Search episodes…"
                aria-label="Search episodes or shows"
              />
              {query && (
                <button
                  type="button"
                  className="tool-search-clear"
                  onClick={() => {
                    setQuery("");
                    setVisibleCount(PAGE_SIZE);
                  }}
                  aria-label="Clear search"
                >
                  <X size={13} aria-hidden />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {selectedCreatorObj && (
        <div className="directory-active-bar">
          <span>
            <strong>{selectedCreatorObj.name}</strong> · {filteredEpisodes.length}{" "}
            {filteredEpisodes.length === 1 ? "episode" : "episodes"}
          </span>
          <a href={`/transcripts/creator/${selectedCreatorObj.slug}`} className="inline-link">
            Open show page →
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
              <a
                key={entry.slug}
                href={`/transcripts/${entry.slug}`}
                className="apple-note-card directory-card-clean"
              >
                <span className="note-meta">
                  {entry.shortCreator} · {entry.durationHuman}
                </span>
                <h2>{entry.title}</h2>
                {entry.summary && <p className="note-summary">{entry.summary}</p>}
              </a>
            ))}
          </div>

          {remainingCount > 0 && (
            <div className="directory-load-more">
              <button
                type="button"
                className="tx-btn"
                onClick={() => setVisibleCount(c => c + PAGE_SIZE)}
              >
                <span>Load more ({remainingCount} remaining)</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
