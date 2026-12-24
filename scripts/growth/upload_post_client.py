#!/usr/bin/env python3
"""
Upload-Post API Multi-Account Publisher & Cloud Queue Scheduler for ChillScript Growth Matrix
---------------------------------------------------------------------------------------------
- Auto-discovers bound user profiles and connected social networks via:
    GET https://api.upload-post.com/api/uploadposts/users
- Inspects upcoming cloud-scheduled posts via:
    GET https://api.upload-post.com/api/uploadposts/schedule
- Publishes immediately OR schedules into exact America/New_York 08:30 / 20:30 cloud slots via:
    POST https://api.upload-post.com/api/upload_photos
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

REPO_ROOT = Path(__file__).resolve().parents[2]
GROWTH_DIR = Path(__file__).resolve().parent
FEEDS_PATH = GROWTH_DIR / "feeds.json"
LEDGER_PATH = REPO_ROOT / "output" / "growth" / "ledger.json"
ENV_LOCAL_PATH = REPO_ROOT / ".env.growth.local"

API_BASE = "https://api.upload-post.com/api"
NY_TZ = ZoneInfo("America/New_York")
BJ_TZ = ZoneInfo("Asia/Shanghai")
DEFAULT_NY_SLOTS = ((8, 30), (20, 30))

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


def fetch_scheduled_jobs(api_key: str) -> list[dict[str, Any]]:
    cmd = [
        "/usr/bin/curl",
        "-sSL",
        "--max-time",
        "25",
        "-H",
        f"Authorization: Apikey {api_key}",
        "-H",
        "Accept: application/json",
        f"{API_BASE}/uploadposts/schedule",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not res.stdout.strip():
        return []
    try:
        data = json.loads(res.stdout)
    except json.JSONDecodeError:
        return []
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in ("scheduled_posts", "schedules", "jobs", "data", "posts", "results"):
            if isinstance(data.get(key), list):
                return data[key]
    return []


def parse_iso_to_utc(raw: str) -> dt.datetime | None:
    if not raw:
        return None
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        parsed = dt.datetime.fromisoformat(cleaned)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except ValueError:
        return None


def compute_next_open_ny_slot(api_key: str, user: str, min_lead_minutes: int = 15) -> dt.datetime:
    """
    Finds the next open 08:30 or 20:30 America/New_York slot for `user` that does not already
    have a scheduled post (checking both Upload-Post remote schedule and local ledger.json).
    Returns a timezone-aware UTC datetime.
    """
    occupied_ny_keys: set[str] = set()

    for job in fetch_scheduled_jobs(api_key):
        j_user = str(
            job.get("profile_username")
            or job.get("user")
            or job.get("username")
            or job.get("profile")
            or ""
        ).strip()
        if j_user != user:
            continue
        raw_dt = str(job.get("scheduled_date") or job.get("scheduled_at") or job.get("date") or "")
        utc_dt = parse_iso_to_utc(raw_dt)
        if utc_dt:
            ny_dt = utc_dt.astimezone(NY_TZ)
            occupied_ny_keys.add(ny_dt.strftime("%Y-%m-%d %H:%M"))

    if LEDGER_PATH.exists():
        try:
            ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
            for entry in ledger.get("processed", {}).values():
                if entry.get("published_user") == user and entry.get("scheduled_utc"):
                    utc_dt = parse_iso_to_utc(str(entry["scheduled_utc"]))
                    if utc_dt:
                        occupied_ny_keys.add(utc_dt.astimezone(NY_TZ).strftime("%Y-%m-%d %H:%M"))
        except Exception:
            pass

    now_utc = dt.datetime.now(dt.timezone.utc)
    earliest_utc = now_utc + dt.timedelta(minutes=min_lead_minutes)
    now_ny = now_utc.astimezone(NY_TZ)

    for day_offset in range(0, 35):
        day_date = now_ny.date() + dt.timedelta(days=day_offset)
        for hr, minute in DEFAULT_NY_SLOTS:
            candidate_ny = dt.datetime(day_date.year, day_date.month, day_date.day, hr, minute, 0, tzinfo=NY_TZ)
            candidate_utc = candidate_ny.astimezone(dt.timezone.utc)
            if candidate_utc < earliest_utc:
                continue
            slot_key = candidate_ny.strftime("%Y-%m-%d %H:%M")
            if slot_key not in occupied_ny_keys:
                return candidate_utc

    return earliest_utc + dt.timedelta(hours=1)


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
    profile_key = manifest.get("profile_key", "profile_1_mindset_leverage")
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


def ensure_jpeg_photos(photo_paths: list[str], tmp_dir: Path) -> list[str]:
    """Converts PNG slides to high-quality 95% JPEG so TikTok Photo Mode never rejects PNG media."""
    out_paths: list[str] = []
    for idx, raw_p in enumerate(photo_paths, 1):
        src = Path(raw_p)
        if src.suffix.lower() in (".jpg", ".jpeg"):
            out_paths.append(str(src))
            continue
        dst = tmp_dir / f"slide-{idx:02d}.jpg"
        res = subprocess.run(
            ["/usr/bin/sips", "-s", "format", "jpeg", "-s", "formatOptions", "95", str(src), "--out", str(dst)],
            capture_output=True,
            text=True,
        )
        out_paths.append(str(dst) if res.returncode == 0 and dst.exists() else str(src))
    return out_paths


def upload_photos_batch(
    api_key: str,
    user: str,
    platforms: list[str],
    photo_paths: list[str],
    title: str,
    description: str,
    first_comment: str,
    scheduled_utc: dt.datetime | None = None,
    tiktok_draft: bool = False,
    dry_run: bool = False,
) -> dict[str, Any]:
    scheduled_iso = scheduled_utc.strftime("%Y-%m-%dT%H:%M:%SZ") if scheduled_utc else None
    if dry_run:
        return {
            "dry_run": True,
            "user": user,
            "platforms": platforms,
            "photos_count": len(photo_paths),
            "tiktok_mode": "MEDIA_UPLOAD (inbox draft for trending commercial music)" if tiktok_draft else "DIRECT_POST + auto_add_music=true",
            "scheduled_utc": scheduled_iso,
            "scheduled_ny": scheduled_utc.astimezone(NY_TZ).strftime("%Y-%m-%d %H:%M %Z") if scheduled_utc else None,
            "title_preview": title[:90],
        }

    with tempfile.TemporaryDirectory(prefix="chillscript_up_jpg_", dir="/tmp") as tmp_str:
        upload_files = ensure_jpeg_photos(photo_paths, Path(tmp_str))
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
        if scheduled_iso:
            cmd.extend(["-F", f"scheduled_date={scheduled_iso}"])
        if "tiktok" in platforms:
            if tiktok_draft:
                cmd.extend(["-F", "post_mode=MEDIA_UPLOAD"])
            else:
                cmd.extend(["-F", "auto_add_music=true"])
                if first_comment:
                    cmd.extend(["-F", f"first_comment={first_comment}"])
        elif first_comment:
            cmd.extend(["-F", f"first_comment={first_comment}"])
        for plat in platforms:
            cmd.extend(["-F", f"platform[]={plat}"])
        for img in upload_files:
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


def cmd_reschedule_job(api_key: str, job_id: str, schedule_ny: str) -> int:
    naive = dt.datetime.strptime(schedule_ny.strip(), "%Y-%m-%d %H:%M")
    scheduled_utc = naive.replace(tzinfo=NY_TZ).astimezone(dt.timezone.utc)
    iso_str = scheduled_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = json.dumps({"scheduled_date": iso_str})
    cmd = [
        "/usr/bin/curl",
        "-sS",
        "--max-time",
        "25",
        "-X",
        "PATCH",
        f"{API_BASE}/uploadposts/schedule/{job_id}",
        "-H",
        f"Authorization: Apikey {api_key}",
        "-H",
        "Content-Type: application/json",
        "-d",
        payload,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    print(res.stdout.strip() or res.stderr.strip())
    return res.returncode


def cmd_list_schedule(api_key: str, filter_user: str | None = None) -> int:
    jobs = fetch_scheduled_jobs(api_key)
    if filter_user:
        allowed = {u.strip() for u in filter_user.split(",") if u.strip()}
        jobs = [
            j
            for j in jobs
            if str(j.get("profile_username") or j.get("user") or "").strip() in allowed
        ]
    print(f"Found {len(jobs)} scheduled job(s) in Upload-Post cloud queue:")
    for job in jobs:
        user = (
            job.get("profile_username")
            or job.get("user")
            or job.get("username")
            or job.get("profile")
            or "?"
        )
        raw_dt = str(job.get("scheduled_date") or job.get("scheduled_at") or job.get("date") or "")
        utc_dt = parse_iso_to_utc(raw_dt)
        ny_str = utc_dt.astimezone(NY_TZ).strftime("%Y-%m-%d %H:%M %Z") if utc_dt else raw_dt
        bj_str = utc_dt.astimezone(BJ_TZ).strftime("%Y-%m-%d %H:%M %Z") if utc_dt else ""
        jid = job.get("job_id") or job.get("id") or ""
        music = (job.get("fields") or {}).get("auto_add_music", "")
        music_tag = f" | auto_music={music}" if music else ""
        title = str(job.get("title") or job.get("caption") or "")[:52]
        print(f"  • [{user}] NY: {ny_str} (Beijing: {bj_str}){music_tag} | job_id={jid} | {title}")
    return 0


def cmd_publish(
    api_key: str,
    env_vars: dict[str, str],
    manifest_path: Path,
    dry_run: bool,
    schedule_ny: str | None = None,
    next_ny_slot: bool = False,
    tiktok_draft: bool = False,
) -> int:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    slides: list[str] = manifest["slides"]
    social: dict[str, str] = manifest["social"]

    user, platforms = resolve_target_user_and_platforms(api_key, env_vars, manifest)

    scheduled_utc: dt.datetime | None = None
    if schedule_ny:
        naive = dt.datetime.strptime(schedule_ny.strip(), "%Y-%m-%d %H:%M")
        scheduled_utc = naive.replace(tzinfo=NY_TZ).astimezone(dt.timezone.utc)
    elif next_ny_slot:
        scheduled_utc = compute_next_open_ny_slot(api_key, user)

    sched_label = (
        f"scheduled NY={scheduled_utc.astimezone(NY_TZ).strftime('%Y-%m-%d %H:%M %Z')} "
        f"(Beijing={scheduled_utc.astimezone(BJ_TZ).strftime('%Y-%m-%d %H:%M')})"
        if scheduled_utc
        else "immediate"
    )
    print(f"Target Upload-Post user='{user}', platforms={platforms}, slides={len(slides)}, mode={sched_label}")

    results: list[dict[str, Any]] = []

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
            scheduled_utc=scheduled_utc,
            tiktok_draft=tiktok_draft,
            dry_run=dry_run,
        )
        results.append({"batch": "carousel_networks", "platforms": carousel_nets, "response": resp_main})

    if short_nets:
        short_slides = slides[:4] if len(slides) <= 4 else [slides[0], slides[1], slides[2], slides[-1]]
        resp_short = upload_photos_batch(
            api_key=api_key,
            user=user,
            platforms=short_nets,
            photo_paths=short_slides,
            title=social["x_text"],
            description=social["x_text"],
            first_comment=social["first_comment"],
            scheduled_utc=scheduled_utc,
            tiktok_draft=tiktok_draft,
            dry_run=dry_run,
        )
        results.append({"batch": "short_networks", "platforms": short_nets, "response": resp_short})

    print(json.dumps(results, indent=2, ensure_ascii=False))

    if not dry_run and LEDGER_PATH.exists():
        ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
        item_key = manifest.get("item_key")
        if item_key and item_key in ledger.get("processed", {}):
            rec = ledger["processed"][item_key]
            rec["published"] = True
            rec["published_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            rec["published_user"] = user
            rec["published_platforms"] = platforms
            if scheduled_utc:
                rec["scheduled_utc"] = scheduled_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
                rec["scheduled_ny"] = scheduled_utc.astimezone(NY_TZ).strftime("%Y-%m-%d %H:%M %Z")
            LEDGER_PATH.write_text(json.dumps(ledger, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload-Post Matrix Publisher & Cloud Queue Scheduler")
    parser.add_argument("--list-profiles", action="store_true", help="List bound Upload-Post profiles and platforms")
    parser.add_argument("--list-schedule", action="store_true", help="List upcoming scheduled posts in Upload-Post")
    parser.add_argument("--filter-user", help="Comma-separated profile usernames to filter --list-schedule")
    parser.add_argument("--reschedule-job", help="Job ID to reschedule via PATCH /uploadposts/schedule/<job_id>")
    parser.add_argument("--publish", type=Path, help="Path to post_manifest.json generated by pipeline.py")
    parser.add_argument("--schedule-ny", help="Schedule at exact New York time 'YYYY-MM-DD HH:MM'")
    parser.add_argument("--next-ny-slot", action="store_true", help="Auto-assign next open 08:30 or 20:30 NY slot")
    parser.add_argument("--tiktok-draft", action="store_true", help="Send to TikTok App inbox draft so user can pick trending commercial music manually")
    parser.add_argument("--dry-run", action="store_true", help="Verify profile & schedule routing without live upload")
    args = parser.parse_args()

    env_vars = load_env_file(ENV_LOCAL_PATH)
    api_key = get_api_key(env_vars)

    if args.list_profiles:
        return cmd_list_profiles(api_key)
    if args.reschedule_job:
        if not args.schedule_ny:
            parser.error("--reschedule-job requires --schedule-ny 'YYYY-MM-DD HH:MM'")
        return cmd_reschedule_job(api_key, args.reschedule_job, args.schedule_ny)
    if args.list_schedule:
        return cmd_list_schedule(api_key, filter_user=args.filter_user)
    if args.publish:
        return cmd_publish(
            api_key,
            env_vars,
            args.publish,
            args.dry_run,
            schedule_ny=args.schedule_ny,
            next_ny_slot=args.next_ny_slot,
            tiktok_draft=args.tiktok_draft,
        )
    parser.error("Specify --list-profiles, --list-schedule, or --publish <manifest.json>")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
