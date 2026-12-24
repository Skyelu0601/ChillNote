#!/usr/bin/env python3
"""One-command SEO inventory, publish status, and live sitemap health checker for ChillScript."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TRANSCRIPTS_DIR = REPO_ROOT / "website" / "src" / "data" / "transcripts"
TOOLS_COPY_FILE = REPO_ROOT / "website" / "src" / "lib" / "free-tools-copy.ts"
LIVE_SITEMAP_URL = "https://www.chillnoteai.com/sitemap.xml"


def git_pending_transcripts() -> set[str]:
    proc = subprocess.run(
        ["git", "status", "--porcelain", "-uall", "--", "website/src/data/transcripts"],
        cwd=REPO_ROOT,
        text=True,
        capture_output=True,
        check=False,
    )
    pending: set[str] = set()
    for line in proc.stdout.splitlines():
        parts = line.strip().split()
        if parts:
            pending.add(Path(parts[-1]).name)
    return pending


def list_tool_slugs() -> list[str]:
    if not TOOLS_COPY_FILE.exists():
        return []
    text = TOOLS_COPY_FILE.read_text(encoding="utf-8")
    return [s for s in re.findall(r'slug:\s*"([^"]+)"', text) if s != "tools"]


def check_live_sitemap() -> tuple[bool, list[str], str]:
    try:
        req = urllib.request.Request(
            LIVE_SITEMAP_URL,
            headers={"User-Agent": "ChillScript-SEO-Checker/1.0"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            xml = resp.read().decode("utf-8", "replace")
        urls = re.findall(r"<loc>([^<]+)</loc>", xml)
        return True, urls, ""
    except Exception as exc:
        return False, [], str(exc)


def main() -> int:
    parser = argparse.ArgumentParser(description="Inspect ChillScript SEO page inventory and live sitemap status.")
    parser.add_argument("--check-live", action="store_true", help="Fetch https://www.chillnoteai.com/sitemap.xml")
    args = parser.parse_args()

    tool_slugs = list_tool_slugs()
    pending_files = git_pending_transcripts()
    transcript_files = sorted(TRANSCRIPTS_DIR.glob("*.json")) if TRANSCRIPTS_DIR.exists() else []

    print("=== ChillScript SEO Inventory ===")
    print(f"1. Free Transcript Tool Landing Pages ({len(tool_slugs)}):")
    for slug in tool_slugs:
        print(f"   - https://www.chillnoteai.com/{slug}")

    print(f"\n2. Programmatic Podcast Transcript Articles ({len(transcript_files)}):")
    for path in transcript_files:
        data = json.loads(path.read_text(encoding="utf-8"))
        state = "LOCAL (waiting for git push)" if path.name in pending_files else "COMMITTED"
        words = data.get("estimatedWords", 0)
        paras = len(data.get("previewSegments", []))
        print(
            f"   - [{state}] /transcripts/{data.get('slug')} "
            f"({data.get('creator')} | ~{words} words | {paras} paragraphs)"
        )

    if args.check_live:
        print("\n3. Live Production Sitemap (www.chillnoteai.com/sitemap.xml):")
        ok, urls, err = check_live_sitemap()
        if not ok:
            print(f"   - Could not reach live sitemap: {err}")
        else:
            live_tools = [u for u in urls if any(u.endswith(f"/{s}") for s in tool_slugs)]
            live_transcripts = [u for u in urls if "/transcripts/" in u]
            print(f"   - Total live URLs in sitemap.xml: {len(urls)}")
            print(f"   - Live free-tool pages: {len(live_tools)} / {len(tool_slugs)}")
            print(f"   - Live podcast transcript pages: {len(live_transcripts)} / {len(transcript_files)}")

    print("\n4. Where to Read Your SEO Funnel Numbers:")
    print("   - Search impressions, rankings & CTR : Google Search Console (search.google.com/search-console)")
    print("   - Pageviews, tool runs & App clicks  : PostHog US (us.posthog.com -> event 'website_page_viewed' -> 'website_download_clicked')")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
