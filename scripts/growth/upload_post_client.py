#!/usr/bin/env python3
"""
Upload-Post API Multi-Account Publisher for ChillScript Growth Matrix
---------------------------------------------------------------------
- Auto-discovers bound user profiles and connected social networks via:
    GET https://api.upload-post.com/api/uploadposts/users
- Publishes 1080x1350 carousel PNG packs via:
    POST https://api.upload-post.com/api/upload_photos
- Handles platform-specific photo count & caption length constraints automatically
  (e.g., 4 photos + 275-char text on X/Twitter; full 6-slide carousel + first_comment on TikTok/IG/Threads/LinkedIn).
- Updates `output/growth/ledger.json` so episodes never double-post.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
GROWTH_DIR = Path(__file__).resolve().parent
FEEDS_PATH = GROWTH_DIR / "feeds.json"
LEDGER_PATH = REPO_ROOT / "output" / "growth" / "ledger.json"
ENV_LOCAL_PATH = REPO_ROOT / ".env.growth.local"

API_BASE = "https://api.upload-post.com/api"
PHOTO_CAPABLE_PLATFORMS = {
    "tiktok",
    "instagram",
    "threads",
    "x",
    "linkedin",
    "facebook",
    "bluesky",
    "pinterest",
}


def load_env_file(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not path.exists():
        return env
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def get_api_key(env_vars: dict[str, str]) -> str:
    key = (os.environ.get("UPLOAD_POST_API_KEY") or env_vars.get("UPLOAD_POST_API_KEY") or "").strip()
    if not key or key.startswith("粘贴"):
        raise RuntimeError(
            f"Missing UPLOAD_POST_API_KEY. Please paste your Upload-Post API Key into {ENV_LOCAL_PATH}"
        )
    return key


def fetch_upload_post_profiles(api_key: str) -> list[dict[str, Any]]:
    cmd = [
        "/usr/bin/curl",
        "-sSfL",
        "--max-time",
        "25",
        "-H",
        f"Authorization: Apikey {api_key}",
        "-H",
        "Accept: application/json",
        f"{API_BASE}/uploadposts/users",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Upload-Post profile lookup failed: {res.stderr.strip() or res.stdout.strip()}")
    data = json.loads(res.stdout)
    if isinstance(data, list):
        return data
    for key in ("profiles", "users", "data"):
        if isinstance(data.get(key), list):
            return data[key]
    return [data] if isinstance(data, dict) else []


def extract_connected_platforms(profile_obj: dict[str, Any]) -> list[str]:
    found: set[str] = set()
    social = profile_obj.get("social_accounts") or profile_obj.get("platforms") or profile_obj.get("accounts") or {}
    if isinstance(social, dict):
        for k, v in social.items():
            norm = "x" if k.lower() == "twitter" else k.lower()
            if v and v not in (False, {}, []):
                if isinstance(v, dict) and v.get("connected") is False:
                    continue
                if norm in PHOTO_CAPABLE_PLATFORMS:
                    found.add(norm)
    elif isinstance(social, list):
        for item in social:
            if isinstance(item, str):
                norm = "x" if item.lower() == "twitter" else item.lower()
                if norm in PHOTO_CAPABLE_PLATFORMS:
                    found.add(norm)
            elif isinstance(item, dict):
                plat = (item.get("platform") or item.get("type") or "").lower()
                norm = "x" if plat == "twitter" else plat
                if norm in PHOTO_CAPABLE_PLATFORMS and item.get("connected", True):
                    found.add(norm)
    return sorted(found)


def resolve_target_user_and_platforms(
    api_key: str,
    env_vars: dict[str, str],
    manifest: dict[str, Any],
) -> tuple[str, list[str]]:
    feeds_cfg = json.loads(FEEDS_PATH.read_text(encoding="utf-8")) if FEEDS_PATH.exists() else {}
    profile_key = manifest.get("profile_key", "main_creator_ai")
    profile_cfg = feeds_cfg.get("profiles", {}).get(profile_key, {})

    configured_user = (
        os.environ.get("UPLOAD_POST_USER")
        or env_vars.get("UPLOAD_POST_USER")
        or profile_cfg.get("upload_post_user")
        or ""
    ).strip()

    env_platforms_raw = (os.environ.get("UPLOAD_POST_PLATFORMS") or env_vars.get("UPLOAD_POST_PLATFORMS") or "").strip()
    configured_platforms = (
        [p.strip().lower() for p in env_platforms_raw.split(",") if p.strip()]
        if env_platforms_raw
        else [p.lower() for p in profile_cfg.get("platforms", [])]
    )

    remote_profiles = fetch_upload_post_profiles(api_key)
    selected_obj: dict[str, Any] | None = None

    if configured_user:
        for p in remote_profiles:
            uname = str(p.get("username") or p.get("user") or p.get("name") or "")
            if uname == configured_user:
                selected_obj = p
                break
    elif remote_profiles:
        selected_obj = remote_profiles[0]
        configured_user = str(
            selected_obj.get("username") or selected_obj.get("user") or selected_obj.get("name") or ""
        )

    if not configured_user:
        raise RuntimeError(
            "No Upload-Post user profile found. Please create a profile and connect at least one social account in Upload-Post."
        )

    connected = extract_connected_platforms(selected_obj) if selected_obj else []
    if connected:
        target_platforms = [p for p in configured_platforms if p in connected] if configured_platforms else connected
        if not target_platforms:
            target_platforms = connected
    else:
        target_platforms = configured_platforms or ["tiktok", "instagram", "threads", "x"]

    return configured_user, target_platforms


def upload_photos_batch(
    api_key: str,
    user: str,
    platforms: list[str],
    photo_paths: list[str],
    title: str,
    description: str,
    first_comment: str,
    dry_run: bool = False,
) -> dict[str, Any]:
    if dry_run:
        return {
            "dry_run": True,
            "user": user,
            "platforms": platforms,
            "photos_count": len(photo_paths),
            "title_preview": title[:90],
        }

    cmd = [
        "/usr/bin/curl",
        "-sS",
        "--max-time",
        "180",
        "-X",
        "POST",
        f"{API_BASE}/upload_photos",
        "-H",
        f"Authorization: Apikey {api_key}",
        "-F",
        f"user={user}",
        "-F",
        f"title={title}",
        "-F",
        f"description={description}",
    ]
    if first_comment:
        cmd.extend(["-F", f"first_comment={first_comment}"])
    if "tiktok" in platforms:
        cmd.extend(["-F", "auto_add_music=true"])
    for plat in platforms:
        cmd.extend(["-F", f"platform[]={plat}"])
    for img in photo_paths:
        cmd.extend(["-F", f"photos[]=@{img}"])

    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Upload-Post curl error: {res.stderr.strip()}")
    try:
        parsed = json.loads(res.stdout)
    except json.JSONDecodeError:
        parsed = {"raw_response": res.stdout.strip()}
    return parsed


def cmd_list_profiles(api_key: str) -> int:
    profiles = fetch_upload_post_profiles(api_key)
    print(f"Found {len(profiles)} Upload-Post profile(s):")
    for p in profiles:
        uname = p.get("username") or p.get("user") or p.get("name") or "<unknown>"
        connected = extract_connected_platforms(p)
        print(f"  • user={uname} | connected photo-capable platforms: {connected or '(inspect raw social_accounts)'}")
    return 0


def cmd_publish(api_key: str, env_vars: dict[str, str], manifest_path: Path, dry_run: bool) -> int:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    slides: list[str] = manifest["slides"]
    social: dict[str, str] = manifest["social"]

    user, platforms = resolve_target_user_and_platforms(api_key, env_vars, manifest)
    print(f"Target Upload-Post user='{user}', platforms={platforms}, slides={len(slides)}")

    results: list[dict[str, Any]] = []

    # Separate X/Twitter (max 4 photos, concise 275-char copy) from full carousel networks (TikTok/IG/Threads/LinkedIn)
    carousel_nets = [p for p in platforms if p not in ("x", "bluesky")]
    short_nets = [p for p in platforms if p in ("x", "bluesky")]

    if carousel_nets:
        resp_main = upload_photos_batch(
            api_key=api_key,
            user=user,
            platforms=carousel_nets,
            photo_paths=slides[:10],
            title=social["title"][:90],
            description=social["caption"],
            first_comment=social["first_comment"],
            dry_run=dry_run,
        )
        results.append({"batch": "carousel_networks", "platforms": carousel_nets, "response": resp_main})

    if short_nets:
        # Pick Slide 1 (Cover) + top 2 Quote/X-Ray cards + Final Utility card (max 4 images)
        short_slides = slides[:4] if len(slides) <= 4 else [slides[0], slides[1], slides[2], slides[-1]]
        resp_short = upload_photos_batch(
            api_key=api_key,
            user=user,
            platforms=short_nets,
            photo_paths=short_slides,
            title=social["x_text"],
            description=social["x_text"],
            first_comment=social["first_comment"],
            dry_run=dry_run,
        )
        results.append({"batch": "short_networks", "platforms": short_nets, "response": resp_short})

    print(json.dumps(results, indent=2, ensure_ascii=False))

    if not dry_run and LEDGER_PATH.exists():
        ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
        item_key = manifest.get("item_key")
        if item_key and item_key in ledger.get("processed", {}):
            ledger["processed"][item_key]["published"] = True
            ledger["processed"][item_key]["published_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            ledger["processed"][item_key]["published_user"] = user
            ledger["processed"][item_key]["published_platforms"] = platforms
            LEDGER_PATH.write_text(json.dumps(ledger, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload-Post Matrix Publisher")
    parser.add_argument("--list-profiles", action="store_true", help="List bound Upload-Post profiles and platforms")
    parser.add_argument("--publish", type=Path, help="Path to post_manifest.json generated by pipeline.py")
    parser.add_argument("--dry-run", action="store_true", help="Verify profile routing without live posting")
    args = parser.parse_args()

    env_vars = load_env_file(ENV_LOCAL_PATH)
    api_key = get_api_key(env_vars)

    if args.list_profiles:
        return cmd_list_profiles(api_key)
    if args.publish:
        return cmd_publish(api_key, env_vars, args.publish, args.dry_run)
    parser.error("Specify --list-profiles or --publish <manifest.json>")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
