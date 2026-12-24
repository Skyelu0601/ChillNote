#!/usr/bin/env python3
"""Safely validate, commit, and push ONLY website/src/data/transcripts/*.json to trigger Vercel SEO deployment."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TRANSCRIPTS_REL = "website/src/data/transcripts"
TRANSCRIPTS_DIR = REPO_ROOT / TRANSCRIPTS_REL
ROUTE_REL = "website/src/app/transcripts/[slug]/page.tsx"


def run(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=REPO_ROOT, text=True, capture_output=True, check=check)


def validate_json_entries() -> list[Path]:
    if not TRANSCRIPTS_DIR.exists():
        return []
    files = sorted(TRANSCRIPTS_DIR.glob("*.json"))
    for path in files:
        data = json.loads(path.read_text(encoding="utf-8"))
        for key in ("slug", "title", "creator", "previewSegments"):
            if not data.get(key):
                raise ValueError(f"{path.name} is missing required field '{key}'")
    return files


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Safely commit and push only new/updated SEO podcast transcript JSON files."
    )
    parser.add_argument("--dry-run", action="store_true", help="Validate and show pending SEO files without committing.")
    parser.add_argument("--commit", action="store_true", help="Create an isolated git commit for SEO JSON files.")
    parser.add_argument("--push", action="store_true", help="Commit and git push to trigger Vercel deployment.")
    args = parser.parse_args()

    try:
        all_files = validate_json_entries()
    except Exception as exc:
        print(f"[error] JSON validation failed: {exc}", file=sys.stderr)
        return 1

    status_proc = run(["git", "status", "--porcelain", "-uall", "--", TRANSCRIPTS_REL])
    changed_lines = [line.strip() for line in status_proc.stdout.splitlines() if line.strip()]

    print(f"[seo-publish] Total local transcript entries: {len(all_files)}")
    if not changed_lines:
        print("[seo-publish] No new or modified SEO transcript entries to publish.")
        return 0

    print(f"[seo-publish] Pending SEO transcript changes ({len(changed_lines)}):")
    for line in changed_lines:
        print(f"  {line}")

    if args.dry_run or (not args.commit and not args.push):
        print("[seo-publish] Dry-run complete. Pass --commit or --push to publish.")
        return 0

    # Safety check 1: ensure the /transcripts/[slug] route itself is already committed on HEAD
    route_on_head = run(["git", "cat-file", "-e", f"HEAD:{ROUTE_REL}"], check=False)
    if route_on_head.returncode != 0:
        print(
            "[blocked] Initial website redesign (website/src/app/transcripts/) is not committed to HEAD yet.\n"
            "          Commit and push the website redesign once first; after that, daily SEO articles can auto-push safely.",
            file=sys.stderr,
        )
        return 2

    # Safety check 2: refuse if unrelated files are staged in the git index
    staged_proc = run(["git", "diff", "--cached", "--name-only"])
    unrelated_staged = [
        p.strip()
        for p in staged_proc.stdout.splitlines()
        if p.strip() and not p.strip().startswith(f"{TRANSCRIPTS_REL}/")
    ]
    if unrelated_staged:
        print(
            f"[blocked] Unrelated files are currently staged in git index ({unrelated_staged[:3]}). "
            "Aborting isolated SEO commit to protect working tree.",
            file=sys.stderr,
        )
        return 3

    print("[seo-publish] Verifying Next.js production build before committing...")
    build_proc = subprocess.run(
        ["npm", "--prefix", str(REPO_ROOT / "website"), "run", "build"],
        cwd=REPO_ROOT,
        text=True,
    )
    if build_proc.returncode != 0:
        print("[error] Website build failed; aborting SEO commit.", file=sys.stderr)
        return 4

    run(["git", "add", "--", TRANSCRIPTS_REL])
    commit_msg = f"seo(transcripts): publish {len(changed_lines)} podcast transcript page(s)"
    run(["git", "commit", "--only", "-m", commit_msg, "--", TRANSCRIPTS_REL])
    print(f"[seo-publish] Committed isolated SEO update: {commit_msg}")

    if args.push:
        push_proc = run(["git", "push", "origin", "HEAD"], check=False)
        if push_proc.returncode != 0:
            print(f"[error] git push failed:\n{push_proc.stderr}", file=sys.stderr)
            return 5
        print("[seo-publish] Pushed to origin -> Vercel will auto-deploy new SEO pages and update /sitemap.xml.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
