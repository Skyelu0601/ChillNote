#!/usr/bin/env python3
"""
ChillScript Autonomous Zero-Budget Growth Engine
------------------------------------------------
1. Monitors open Podcast RSS feeds, YouTube Creator RSS feeds, or direct TikTok/Reels/YouTube/Podcast URLs.
2. Extracts timestamped verbatim transcripts locally ($0 API cost) using yt-dlp captions (fast path)
   or ffmpeg + local Homebrew Whisper (audio fallback for Podcasts, TikTok, IG Reels, uncaptioned videos).
3. Computes objective creator metrics (spoken word count, WPM speaking pace, opening hook word count)
   and selects 100% verbatim high-signal passages (zero generic AI paraphrasing).
4. Renders 1080x1350 Retina PNG carousel cards via Headless Chrome (`podcast-receipts` or `script-xray` mode).
5. Optionally writes attribution-safe programmatic SEO transcript JSON entries into `website/src/data/transcripts/`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
GROWTH_DIR = Path(__file__).resolve().parent
FEEDS_PATH = GROWTH_DIR / "feeds.json"
OUTPUT_ROOT = REPO_ROOT / "output" / "growth"
LEDGER_PATH = OUTPUT_ROOT / "ledger.json"
SEO_DATA_DIR = REPO_ROOT / "website" / "src" / "data" / "transcripts"
ENV_LOCAL_PATH = REPO_ROOT / ".env.growth.local"

YT_DLP_BIN = shutil.which("yt-dlp") or "/opt/homebrew/bin/yt-dlp"
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
WHISPER_BIN = shutil.which("whisper") or "/opt/homebrew/bin/whisper"
CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

SPONSOR_PATTERNS = [
    r"\bbrought to you by\b",
    r"\bsponsored by\b",
    r"\buse code\b",
    r"\bpromo code\b",
    r"\blink in the description\b",
    r"\blink in bio\b",
    r"\blike and subscribe\b",
    r"\bhit that subscribe\b",
    r"\bsmash the like\b",
    r"\bsign up at\b",
    r"\bpercent off\b",
    r"\bfree trial at\b",
]

HIGH_SIGNAL_PATTERNS = [
    r"\b\d+(?:\.\d+)?%\b",
    r"\b\d{2,}\b",
    r"\bthe truth is\b",
    r"\bnobody talks about\b",
    r"\bmost people\b",
    r"\bmost creators\b",
    r"\bmost founders\b",
    r"\bthe difference between\b",
    r"\bhere(?:'s| is) (?:why|what|how)\b",
    r"\bthe biggest mistake\b",
    r"\bif you look at\b",
    r"\bwhat actually works\b",
    r"\binstead of\b",
    r"\bsecret\b",
    r"\bhardest part\b",
    r"\bleverage\b",
    r"\battention\b",
    r"\bretention\b",
    r"\bdistribution\b",
]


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


def load_ledger() -> dict[str, Any]:
    if LEDGER_PATH.exists():
        try:
            return json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {"processed": {}}


def save_ledger(ledger: dict[str, Any]) -> None:
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    LEDGER_PATH.write_text(json.dumps(ledger, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def slugify(value: str, max_len: int = 58) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    if len(cleaned) <= max_len:
        return cleaned or "episode"
    cut = cleaned[:max_len].rsplit("-", 1)[0]
    return cut or cleaned[:max_len]


def format_timestamp(seconds: float) -> str:
    total = max(0, int(round(seconds)))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def format_duration_human(seconds: float) -> str:
    total = max(1, int(round(seconds)))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}h {mins}m"
    if mins > 0 and total >= 180:
        return f"{mins} min"
    if mins > 0:
        return f"{mins}m {secs:02d}s"
    return f"{secs}s"


def curl_fetch_text(url: str, timeout: int = 30) -> str:
    cmd = [
        "/usr/bin/curl",
        "-sSfL",
        "--max-time",
        str(timeout),
        "-A",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) ChillScriptGrowth/1.0",
        url,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return res.stdout


WATER_EPISODE_PATTERNS = (
    "q&a",
    "q & a",
    "answering all your",
    "team takeover",
    "paternity leave",
    "best moments of",
    "best of 202",
    "[greatest hits]",
    "podcast trailer",
    "welcome to ",
    "black friday",
    "live event",
    "sponsor",
    "worst employee",
    "elite teams",
    "hiring",
    "recruiting",
)

HOOK_POWER_TERMS = (
    "how to",
    "why ",
    "the only",
    "secret",
    "truth",
    "stop ",
    "quit",
    "never ",
    "mistake",
    "wrong",
    "fix",
    "reset",
    "changed my life",
    "entire life",
    "from scratch",
    "genius",
)

MINDSET_BOOST_TERMS = (
    "brain",
    "habit",
    "dopamine",
    "focus",
    "life",
    "goal",
    "doubt",
    "pain",
    "discipline",
    "routine",
    "study",
    "harvard",
    "psychology",
    "mind",
)

CREATOR_BOOST_TERMS = (
    "youtube",
    "shorts",
    "reel",
    "instagram",
    "tiktok",
    "viral",
    "algorithm",
    "video",
    "creator",
    "storytell",
    "monetiz",
    "views",
    "hook",
    "channel",
    "copywrit",
)


def score_episode_virality(title: str, pub_date: str, profile_key: str) -> int:
    lower = title.lower()
    if any(bad in lower for bad in WATER_EPISODE_PATTERNS):
        return -999

    score = 0
    try:
        days_old = (dt.date.today() - dt.date.fromisoformat(pub_date[:10])).days
        if days_old <= 7:
            score += 22
        elif days_old <= 21:
            score += 15
        elif days_old <= 60:
            score += 8
    except Exception:
        score += 10

    if re.search(r"(\$|\b\d+\b)", title):
        score += 10
    if any(term in lower for term in HOOK_POWER_TERMS):
        score += 12

    niche_terms = CREATOR_BOOST_TERMS if "creator" in profile_key else MINDSET_BOOST_TERMS
    matches = sum(1 for term in niche_terms if term in lower)
    score += min(24, matches * 8)
    return score


def discover_from_feeds(
    feeds_cfg: dict[str, Any],
    ledger: dict[str, Any],
    source_filter: str | None = None,
    prefer_mode: str = "auto",
) -> list[dict[str, Any]]:
    candidates: list[dict[str, Any]] = []
    processed = ledger.get("processed", {})

    for src in feeds_cfg.get("sources", []):
        if source_filter and src.get("id") != source_filter:
            continue
        src_type = src.get("type")
        feed_url = src.get("url", "")
        if not feed_url:
            continue
        try:
            xml_text = curl_fetch_text(feed_url)
            root = ET.fromstring(xml_text)
        except Exception as exc:
            print(f"[warn] Failed reading feed {src.get('id')}: {exc}", file=sys.stderr)
            continue

        profile_key = src.get("profile_key", feeds_cfg.get("default_profile_key", "profile_1_mindset_leverage"))
        credibility = src.get("credibility", "")

        if src_type == "youtube_rss":
            ns = {
                "atom": "http://www.w3.org/2005/Atom",
                "yt": "http://www.youtube.com/xml/schemas/2015",
            }
            for entry in root.findall("atom:entry", ns)[:8]:
                vid_el = entry.find("yt:videoId", ns)
                title_el = entry.find("atom:title", ns)
                pub_el = entry.find("atom:published", ns)
                link_el = entry.find("atom:link", ns)
                if vid_el is None or title_el is None:
                    continue
                vid = (vid_el.text or "").strip()
                title = (title_el.text or "").strip()
                href = link_el.attrib.get("href", f"https://www.youtube.com/watch?v={vid}") if link_el is not None else f"https://www.youtube.com/watch?v={vid}"
                item_key = f"yt:{vid}"
                if item_key in processed:
                    continue
                is_short_url = "/shorts/" in href
                if prefer_mode == "podcast-receipts" and is_short_url:
                    continue
                if prefer_mode == "script-xray" and not is_short_url:
                    continue
                pub_date = (pub_el.text or "")[:10] if pub_el is not None and pub_el.text else dt.date.today().isoformat()
                v_score = score_episode_virality(title, pub_date, profile_key)
                if v_score < 0:
                    continue
                candidates.append(
                    {
                        "item_key": item_key,
                        "title": title,
                        "creator": src.get("name", "Creator"),
                        "credibility": credibility,
                        "source_id": src.get("id", "youtube"),
                        "platform": "YouTube Shorts" if is_short_url else "YouTube",
                        "source_url": href,
                        "audio_url": None,
                        "published_at": pub_date,
                        "virality_score": v_score,
                        "niche": src.get("niche", "creator_economy"),
                        "profile_key": profile_key,
                    }
                )
        elif src_type == "podcast_rss":
            if prefer_mode == "script-xray":
                continue
            channel = root.find("channel")
            items = channel.findall("item") if channel is not None else root.findall(".//item")
            for item in items[:6]:
                title = (item.findtext("title") or "").strip()
                enclosure = item.find("enclosure")
                link = (item.findtext("link") or "").strip()
                guid = (item.findtext("guid") or link or title).strip()
                pub_raw = (item.findtext("pubDate") or "").strip()
                if not title or enclosure is None:
                    continue
                audio_url = enclosure.attrib.get("url", "").strip()
                if not audio_url:
                    continue
                item_key = "pod:" + hashlib.sha1(guid.encode("utf-8")).hexdigest()[:14]
                if item_key in processed:
                    continue
                pub_date = dt.date.today().isoformat()
                if pub_raw:
                    try:
                        from email.utils import parsedate_to_datetime
                        pub_date = parsedate_to_datetime(pub_raw).date().isoformat()
                    except Exception:
                        pass
                v_score = score_episode_virality(title, pub_date, profile_key)
                if v_score < 0:
                    continue
                candidates.append(
                    {
                        "item_key": item_key,
                        "title": title,
                        "creator": src.get("name", "Podcast"),
                        "credibility": credibility,
                        "source_id": src.get("id", "podcast"),
                        "platform": "Podcast",
                        "source_url": link or audio_url,
                        "audio_url": audio_url,
                        "published_at": pub_date,
                        "virality_score": v_score,
                        "niche": src.get("niche", "creator_economy"),
                        "profile_key": profile_key,
                    }
                )

    # Sort highest virality + recency score first within each profile, then interleave round-robin
    # so '--limit 2' produces 1 high-hook deck for 30sMind + 1 high-hook deck for 30sCreator.
    profile_order = list(feeds_cfg.get("profiles", {}).keys())
    buckets: dict[str, list[dict[str, Any]]] = {pk: [] for pk in profile_order}
    for cand in candidates:
        pk = cand.get("profile_key", "")
        buckets.setdefault(pk, []).append(cand)
    for pk in buckets:
        buckets[pk].sort(
            key=lambda c: (c.get("virality_score", 0), c.get("published_at", "")),
            reverse=True,
        )

    balanced: list[dict[str, Any]] = []
    ordered_keys = [pk for pk in profile_order if buckets.get(pk)] + [
        pk for pk in buckets if pk not in profile_order and buckets[pk]
    ]
    max_len = max((len(buckets[pk]) for pk in ordered_keys), default=0)
    for idx in range(max_len):
        for pk in ordered_keys:
            if idx < len(buckets[pk]):
                balanced.append(buckets[pk][idx])
    return balanced


def detect_platform_from_url(url: str) -> str:
    lower = url.lower()
    if "tiktok.com" in lower:
        return "TikTok"
    if "instagram.com" in lower:
        return "Instagram Reels"
    if "youtube.com/shorts" in lower:
        return "YouTube Shorts"
    if "youtube.com" in lower or "youtu.be" in lower:
        return "YouTube"
    if lower.endswith((".mp3", ".m4a", ".wav")) or "megaphone.fm" in lower or "substack.com" in lower or "anchor.fm" in lower:
        return "Podcast"
    return "Video / Podcast"


def parse_json3_subtitles(json3_path: Path) -> list[dict[str, Any]]:
    data = json.loads(json3_path.read_text(encoding="utf-8"))
    raw_tokens: list[tuple[float, str]] = []
    for ev in data.get("events", []):
        segs = ev.get("segs")
        if not segs:
            continue
        t_sec = float(ev.get("tStartMs", 0)) / 1000.0
        txt = "".join(s.get("utf8", "") for s in segs)
        txt = txt.replace("\n", " ")
        txt = re.sub(r"\[(?:Music|Applause|Laughter| __ )\]", " ", txt, flags=re.IGNORECASE)
        txt = re.sub(r"\s+", " ", txt).strip()
        if txt:
            raw_tokens.append((t_sec, txt))

    if not raw_tokens:
        return []

    # Group tokens into clean spoken segments (~8-18s or sentence boundary)
    segments: list[dict[str, Any]] = []
    buf_words: list[str] = []
    seg_start = raw_tokens[0][0]
    last_t = seg_start

    for t_sec, chunk in raw_tokens:
        words = chunk.split()
        if not buf_words:
            seg_start = t_sec
        buf_words.extend(words)
        last_t = t_sec
        joined = " ".join(buf_words)
        has_sentence_end = bool(re.search(r"[.!?][\"']?$", joined))
        if (has_sentence_end and len(buf_words) >= 12) or len(buf_words) >= 26 or (t_sec - seg_start >= 14 and len(buf_words) >= 10):
            segments.append(
                {
                    "start": round(seg_start, 2),
                    "end": round(max(last_t + 1.5, seg_start + 2.0), 2),
                    "text": clean_spoken_text(joined),
                }
            )
            buf_words = []

    if buf_words:
        segments.append(
            {
                "start": round(seg_start, 2),
                "end": round(last_t + 2.0, 2),
                "text": clean_spoken_text(" ".join(buf_words)),
            }
        )
    return [s for s in segments if s["text"]]


def clean_spoken_text(text: str) -> str:
    txt = html.unescape(text)
    txt = re.sub(r">>+\s*", "", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    if txt and txt[0].islower():
        txt = txt[0].upper() + txt[1:]
    return txt


def extract_transcript_and_meta(
    candidate: dict[str, Any],
    max_audio_minutes: int = 22,
    whisper_model: str = "base.en",
) -> dict[str, Any]:
    """
    Fast path: yt-dlp metadata + json3 subtitles (for YouTube videos with captions).
    Fallback path: audio download (yt-dlp or curl for Podcast RSS MP3) -> ffmpeg 16kHz slice -> local Whisper.
    """
    url = candidate["source_url"]
    audio_url = candidate.get("audio_url")
    local_audio_path = candidate.get("local_audio_path")

    with tempfile.TemporaryDirectory(prefix="chillscript_growth_") as tmp_str:
        tmp_dir = Path(tmp_str)
        duration_sec = 0.0
        title = candidate.get("title") or ""
        creator = candidate.get("creator") or ""

        # Step A: If not a direct podcast MP3 enclosure or local file, try yt-dlp info + json3 captions first
        if not audio_url and not local_audio_path:
            info_cmd = [
                YT_DLP_BIN,
                "--no-playlist",
                "--write-subs",
                "--write-auto-subs",
                "--sub-langs",
                "en-orig,en,en.*",
                "--sub-format",
                "json3",
                "--skip-download",
                "--print-to-file",
                "%(title)s\t%(uploader)s\t%(duration)s\t%(upload_date)s",
                str(tmp_dir / "meta.tsv"),
                "-o",
                str(tmp_dir / "item.%(ext)s"),
                url,
            ]
            subprocess.run(info_cmd, capture_output=True, text=True)
            meta_file = tmp_dir / "meta.tsv"
            if meta_file.exists():
                parts = meta_file.read_text(encoding="utf-8").strip().splitlines()[0].split("\t")
                if len(parts) >= 3:
                    if not title or title == url:
                        title = parts[0].strip()
                    if not creator or creator == "Creator":
                        creator = parts[1].strip()
                    try:
                        duration_sec = float(parts[2])
                    except ValueError:
                        duration_sec = 0.0
                if len(parts) >= 4 and len(parts[3].strip()) == 8 and not candidate.get("published_at"):
                    d_raw = parts[3].strip()
                    candidate["published_at"] = f"{d_raw[:4]}-{d_raw[4:6]}-{d_raw[6:8]}"

            sub_files = sorted(tmp_dir.glob("item.*.json3"), key=lambda p: ("orig" not in p.name, len(p.name)))
            if sub_files:
                segments = parse_json3_subtitles(sub_files[0])
                if len(segments) >= 3:
                    if duration_sec <= 0:
                        duration_sec = segments[-1]["end"]
                    return {
                        "title": title or "Creator Episode",
                        "creator": creator or "Creator",
                        "duration_sec": duration_sec,
                        "method": "captions_json3",
                        "segments": segments,
                    }

        # Step B: Audio fallback via local file, curl (Podcast RSS enclosure), or yt-dlp audio + local Whisper
        raw_audio = tmp_dir / "raw_audio.bin"
        if local_audio_path:
            raw_audio = Path(local_audio_path).resolve()
        elif audio_url:
            dl_cmd = [
                "/usr/bin/curl",
                "-sSfL",
                "--max-time",
                "180",
                "-A",
                "Mozilla/5.0 ChillScriptGrowth/1.0",
                "-o",
                str(raw_audio),
                audio_url,
            ]
            subprocess.run(dl_cmd, check=True)
        else:
            dl_cmd = [
                YT_DLP_BIN,
                "--no-playlist",
                "-f",
                "ba/b",
                "-o",
                str(tmp_dir / "dl_media.%(ext)s"),
                url,
            ]
            subprocess.run(dl_cmd, check=True, capture_output=True, text=True)
            dl_matches = list(tmp_dir.glob("dl_media.*"))
            if not dl_matches:
                raise RuntimeError(f"Could not download audio from {url}")
            raw_audio = dl_matches[0]

        # Probe real duration via ffprobe/ffmpeg
        probe = subprocess.run(
            [FFMPEG_BIN, "-i", str(raw_audio)],
            capture_output=True,
            text=True,
        )
        m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", probe.stderr)
        if m_dur and duration_sec <= 0:
            duration_sec = int(m_dur.group(1)) * 3600 + int(m_dur.group(2)) * 60 + float(m_dur.group(3))

        prepared_wav = tmp_dir / "prepared.wav"
        max_sec = max(60, max_audio_minutes * 60)
        ff_cmd = [
            FFMPEG_BIN,
            "-y",
            "-i",
            str(raw_audio),
            "-t",
            str(max_sec),
            "-ac",
            "1",
            "-ar",
            "16000",
            str(prepared_wav),
        ]
        subprocess.run(ff_cmd, check=True, capture_output=True, text=True)

        whisper_cmd = [
            WHISPER_BIN,
            str(prepared_wav),
            "--model",
            whisper_model,
            "--language",
            "en",
            "--fp16",
            "False",
            "--output_format",
            "json",
            "--output_dir",
            str(tmp_dir),
        ]
        subprocess.run(whisper_cmd, check=True)
        w_json = json.loads((tmp_dir / "prepared.json").read_text(encoding="utf-8"))
        segments = []
        for seg in w_json.get("segments", []):
            txt = clean_spoken_text(seg.get("text", ""))
            if txt:
                segments.append(
                    {
                        "start": round(float(seg.get("start", 0.0)), 2),
                        "end": round(float(seg.get("end", 0.0)), 2),
                        "text": txt,
                    }
                )
        if not segments:
            raise RuntimeError("Whisper produced empty transcript segments.")
        if duration_sec <= 0:
            duration_sec = segments[-1]["end"]
        return {
            "title": title or "Creator Episode",
            "creator": creator or "Creator",
            "duration_sec": duration_sec,
            "method": f"local_whisper_{whisper_model}",
            "segments": segments,
        }


def is_sponsor_read(text: str) -> bool:
    lower = text.lower()
    return any(re.search(pat, lower) for pat in SPONSOR_PATTERNS)


def select_verbatim_quotes(segments: list[dict[str, Any]], duration_sec: float, count: int = 4) -> list[dict[str, Any]]:
    """
    Combines adjacent segments into natural 35-72 word verbatim spoken windows
    and picks diverse, high-signal, non-sponsor quotes spread across the timeline.
    """
    windows: list[dict[str, Any]] = []
    n = len(segments)
    for i in range(n):
        words_acc: list[str] = []
        start_t = segments[i]["start"]
        end_t = segments[i]["end"]
        for j in range(i, min(i + 5, n)):
            seg_txt = segments[j]["text"]
            words_acc.extend(seg_txt.split())
            end_t = segments[j]["end"]
            w_len = len(words_acc)
            if 34 <= w_len <= 74:
                passage = " ".join(words_acc)
                if is_sponsor_read(passage):
                    break
                # Prefer windows ending cleanly or trim trailing fragment
                score = 0.0
                lower = passage.lower()
                for pat in HIGH_SIGNAL_PATTERNS:
                    if re.search(pat, lower):
                        score += 2.4
                if re.search(r"[.!?][\"']?$", passage):
                    score += 2.0
                if re.match(r"^[A-Z]", passage) and not re.match(r"^(?:And|But|So|Or|Because|Yeah|Um|Uh)\b", passage):
                    score += 1.5
                # Slight bonus for punchy sentence rhythm
                sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", passage) if s.strip()]
                if 2 <= len(sentences) <= 4:
                    score += 1.6
                # Avoid intro housekeeping in first 25s of long episodes
                if duration_sec > 300 and start_t < 30:
                    score -= 3.0
                windows.append(
                    {
                        "start": start_t,
                        "end": end_t,
                        "timestamp": format_timestamp(start_t),
                        "progress_pct": min(98, max(4, int(round((start_t / max(duration_sec, 1.0)) * 100)))),
                        "text": passage,
                        "word_count": w_len,
                        "score": score,
                    }
                )
                break

    if not windows:
        # Fallback for very short clips
        for seg in segments[:count]:
            windows.append(
                {
                    "start": seg["start"],
                    "end": seg["end"],
                    "timestamp": format_timestamp(seg["start"]),
                    "progress_pct": 25,
                    "text": seg["text"],
                    "word_count": len(seg["text"].split()),
                    "score": 1.0,
                }
            )

    windows.sort(key=lambda w: w["score"], reverse=True)
    chosen: list[dict[str, Any]] = []
    min_gap = max(45.0, duration_sec * 0.08) if duration_sec > 240 else 12.0

    for cand in windows:
        if any(abs(cand["start"] - c["start"]) < min_gap for c in chosen):
            continue
        chosen.append(cand)
        if len(chosen) >= count:
            break

    if len(chosen) < count:
        for cand in windows:
            if any(abs(cand["start"] - c["start"]) < 10.0 for c in chosen):
                continue
            chosen.append(cand)
            if len(chosen) >= count:
                break

    chosen.sort(key=lambda w: w["start"])

    # Mark the single highest-impact sentence in each chosen quote for visual highlight
    for item in chosen:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", item["text"]) if s.strip()]
        if len(sentences) >= 2:
            best_s = max(
                sentences,
                key=lambda s: sum(1 for p in HIGH_SIGNAL_PATTERNS if re.search(p, s.lower())) * 10 + min(len(s), 110),
            )
            item["highlight_sentence"] = best_s
        else:
            item["highlight_sentence"] = ""

    return chosen


def compute_metrics(segments: list[dict[str, Any]], duration_sec: float) -> dict[str, Any]:
    full_text = " ".join(s["text"] for s in segments)
    words = full_text.split()
    total_words = len(words)
    spoken_span = sum(max(0.6, s["end"] - s["start"]) for s in segments) if segments else max(duration_sec, 1.0)
    timeline_span = max(segments[-1]["end"] - segments[0]["start"], spoken_span, 1.0) if segments else max(duration_sec, 1.0)
    # Use active spoken duration when segments are sparse, otherwise timeline span
    effective_span = spoken_span if timeline_span > spoken_span * 1.8 else timeline_span
    wpm = int(round((total_words / max(effective_span, 1.0)) * 60.0))
    # Estimate total episode spoken words if audio was window-sliced on a 1h+ podcast
    estimated_full_words = total_words
    if duration_sec > effective_span * 1.25 and wpm > 80:
        estimated_full_words = int(round((duration_sec / 60.0) * wpm))

    # Opening hook words (~first 3-4 seconds or first sentence)
    opening_words: list[str] = []
    if segments:
        first_start = segments[0]["start"]
        for seg in segments:
            if seg["start"] - first_start <= 4.0 and len(opening_words) < 18:
                opening_words.extend(seg["text"].split())
            else:
                break
    opening_line = " ".join(opening_words[:16])

    top_terms = extract_top_terms(full_text)
    return {
        "total_words_transcribed": total_words,
        "estimated_episode_words": estimated_full_words,
        "wpm": wpm,
        "segment_count": len(segments),
        "duration_sec": round(duration_sec, 1),
        "duration_human": format_duration_human(duration_sec),
        "opening_hook_words": len(opening_line.split()),
        "opening_line": opening_line,
        "top_terms": top_terms,
    }


def extract_top_terms(text: str, limit: int = 5) -> list[str]:
    stop = {
        "the", "and", "that", "this", "with", "from", "have", "your", "they", "what", "when",
        "where", "which", "about", "there", "their", "would", "could", "should", "because",
        "really", "actually", "going", "think", "know", "like", "just", "into", "more", "some",
        "than", "then", "them", "were", "been", "being", "very", "much", "make", "made", "people",
        "thing", "things", "these", "those", "will", "want", "need", "also", "even", "only", "over",
        "most", "other", "such", "here", "does", "doing", "done", "right", "well", "good", "time",
        "every", "something", "anything", "everything", "nothing", "youre", "dont", "thats", "theyre",
    }
    counts: dict[str, int] = {}
    for raw in re.findall(r"[A-Za-z][A-Za-z0-9'-]{3,}", text.lower()):
        key = raw.replace("'", "")
        if key in stop or len(key) < 4:
            continue
        counts[raw] = counts.get(raw, 0) + 1
    ranked = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)
    return [w for w, _ in ranked[:limit]]


def render_quote_html_with_highlight(text: str, highlight_sentence: str) -> str:
    esc_full = html.escape(text)
    if highlight_sentence:
        esc_hi = html.escape(highlight_sentence)
        if esc_hi in esc_full:
            return esc_full.replace(esc_hi, f"<mark>{esc_hi}</mark>", 1)
    return esc_full


def format_inline_accents(raw_or_html: str) -> str:
    """Keep non-breaking hyphens in 1-hour / 2M-follower while allowing <em>...</em> or <mark>...</mark>."""
    return re.sub(r"(\d)-([A-Za-z])", r"\1&#8209;\2", raw_or_html)


def safe_accent_text(text: str) -> str:
    """Escapes HTML except explicit <em>...</em> and <mark>...</mark> tags."""
    escaped = html.escape(text)
    escaped = escaped.replace("&lt;em&gt;", "<em>").replace("&lt;/em&gt;", "</em>")
    escaped = escaped.replace("&lt;mark&gt;", "<mark>").replace("&lt;/mark&gt;", "</mark>")
    return format_inline_accents(escaped)


def build_minimal_deck_html(deck: dict[str, Any]) -> list[str]:
    """
    V4 Mobile-First Big-Bold Poster ("大字报") Viral Slideshow Design:
    - Topic-First hierarchy: Unknown creator names never lead; viral topic + social proof lead at giant 108px poster scale.
    - Mobile-first readability: 84px inner headlines & 48px dark high-contrast supporting lines (crystal clear on phone screens).
    - TikTok UI safe zone: generous bottom & right clearance so like/bookmark buttons & caption never overlap text.
    - Zero ChillScript mention on Slides 1..N+1; clean bold reveal only on the final slide.
    """
    social_proof = format_inline_accents(html.escape(deck.get("social_proof", "VIRAL BREAKDOWN")))
    topic_html = safe_accent_text(deck.get("topic_html") or deck.get("hook_html", ""))
    speed_hook = format_inline_accents(html.escape(deck.get("speed_hook", "Read the full breakdown in 30 seconds →")))
    creator_sub = format_inline_accents(html.escape(deck.get("creator_sub") or deck.get("subtitle", "")))
    points: list[dict[str, str]] = deck["points"]
    source_credit = format_inline_accents(html.escape(deck.get("source_credit", "")))
    cta_headline = safe_accent_text(
        deck.get("cta_headline", "Read any 2-hour podcast in <em>30 seconds.</em>")
    )
    cta_sub = format_inline_accents(
        html.escape(
            deck.get("cta_sub", "Paste any YouTube, Podcast, TikTok, or Reel link into ChillScript to get the full text.")
        )
    )

    css = """
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 100vh;
      min-height: 1350px;
      background: #FAF9F5;
      color: #0E0F12;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      width: 1080px;
      height: 100vh;
      min-height: 1350px;
      /* Extra right (96px) & bottom (170px) clearance for TikTok Photo Mode UI overlay */
      padding: 96px 96px 170px 76px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .proof-kicker {
      display: inline-block;
      font-size: 31px;
      line-height: 1.25;
      font-weight: 820;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: #174EE7;
      margin-bottom: 34px;
    }
    .poster-h1 {
      font-size: 110px;
      line-height: 0.99;
      font-weight: 900;
      letter-spacing: -0.046em;
      color: #0E0F12;
    }
    .poster-h1 em, .point-h2 em, .cta-h2 em {
      font-style: normal;
      color: #174EE7;
    }
    .poster-h1 mark, .point-h2 mark {
      background: #FFE96B;
      color: #0E0F12;
      padding: 0 12px;
      border-radius: 14px;
    }
    .speed-line {
      margin-top: 48px;
      font-size: 46px;
      line-height: 1.24;
      font-weight: 780;
      letter-spacing: -0.025em;
      color: #14161C;
    }
    .creator-footnote {
      font-size: 31px;
      line-height: 1.35;
      font-weight: 560;
      color: #6B6E78;
      letter-spacing: -0.01em;
    }
    .point-num {
      font-family: "SF Mono", Menlo, Monaco, monospace;
      font-size: 34px;
      font-weight: 800;
      color: #174EE7;
      margin-bottom: 34px;
      letter-spacing: 0.03em;
    }
    .point-h2 {
      font-size: 84px;
      line-height: 1.04;
      font-weight: 890;
      letter-spacing: -0.04em;
      color: #0E0F12;
    }
    .point-body {
      margin-top: 40px;
      font-size: 48px;
      line-height: 1.34;
      font-weight: 540;
      color: #363942;
      letter-spacing: -0.018em;
    }
    .cta-kicker {
      font-size: 32px;
      font-weight: 620;
      color: #6E717C;
      margin-bottom: 28px;
    }
    .cta-h2 {
      font-size: 84px;
      line-height: 1.04;
      font-weight: 890;
      letter-spacing: -0.04em;
      color: #0E0F12;
    }
    .cta-p {
      margin-top: 34px;
      font-size: 44px;
      line-height: 1.36;
      font-weight: 540;
      color: #363942;
      letter-spacing: -0.015em;
    }
    .app-pill {
      margin-top: 56px;
      background: #FFFFFF;
      border: 2px solid rgba(14, 15, 18, 0.1);
      box-shadow: 0 18px 44px rgba(14, 15, 18, 0.07);
      border-radius: 28px;
      padding: 34px 40px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .app-brand {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif;
      font-size: 46px;
      font-weight: 760;
      letter-spacing: -0.035em;
      color: #0E0F12;
    }
    .app-action {
      font-size: 27px;
      font-weight: 740;
      color: #174EE7;
    }
    """

    slides: list[str] = []
    total_points = len(points)

    # Slide 1: Giant Poster Topic Hook + Social Proof + 30-Second Promise + Small Creator Attribution
    slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{css}</style></head>
    <body><div class="canvas">
      <div></div>
      <div>
        <div class="proof-kicker">{social_proof}</div>
        <h1 class="poster-h1">{topic_html}</h1>
        <p class="speed-line">{speed_hook}</p>
      </div>
      <div class="creator-footnote">{creator_sub}</div>
    </div></body></html>""")

    # Slides 2 .. N+1: Giant Mobile-Readable Poster Value Slides (zero brand mention)
    for idx, pt in enumerate(points, start=1):
        h_txt = safe_accent_text(pt["heading"])
        b_txt = format_inline_accents(html.escape(pt["body"]))
        slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{css}</style></head>
        <body><div class="canvas">
          <div class="point-num">{idx:02d} / {total_points:02d}</div>
          <div>
            <h2 class="point-h2">{h_txt}</h2>
            <p class="point-body">{b_txt}</p>
          </div>
          <div></div>
        </div></body></html>""")

    # Final Slide (Very end): Bold, Clear, Understated ChillScript Reveal
    kicker_el = f'<div class="cta-kicker">{source_credit}</div>' if source_credit else ""
    slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{css}</style></head>
    <body><div class="canvas">
      <div></div>
      <div>
        {kicker_el}
        <h2 class="cta-h2">{cta_headline}</h2>
        <p class="cta-p">{cta_sub}</p>
        <div class="app-pill">
          <span class="app-brand">ChillScript</span>
          <span class="app-action">7-day free trial · iOS &amp; Android →</span>
        </div>
      </div>
      <div></div>
    </div></body></html>""")

    return slides


def auto_deck_from_quotes(meta: dict[str, Any], metrics: dict[str, Any], quotes: list[dict[str, Any]]) -> dict[str, Any]:
    dur_human = metrics["duration_human"]
    points: list[dict[str, str]] = []
    for q in quotes[:6]:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", q["text"]) if s.strip()]
        heading = sentences[0] if sentences else q["text"][:68]
        body = sentences[1] if len(sentences) > 1 else f"Key insight from {q['timestamp']}."
        if len(heading) > 72:
            heading = heading[:70].rsplit(" ", 1)[0] + "…"
        if len(body) > 105:
            body = body[:102].rsplit(" ", 1)[0] + "…"
        points.append({"heading": heading, "body": body})
    return {
        "social_proof": f"VIRAL {dur_human.upper()} PODCAST BREAKDOWN",
        "topic_html": meta["title"],
        "speed_hook": "Read the full breakdown in 30 seconds →",
        "creator_sub": f"From {meta['creator']}’s podcast",
        "points": points,
        "source_credit": f"Distilled from {meta['creator']} ({dur_human})",
    }


def build_slides_html(
    mode: str,
    meta: dict[str, Any],
    metrics: dict[str, Any],
    quotes: list[dict[str, Any]],
    segments: list[dict[str, Any]],
) -> list[str]:
    """
    Viral Consumer-App Native Slideshow Design (V2):
    - Slide 1: De-branded Curiosity/Time-Saver Hook (zero logo, zero ad smell).
    - Slides 2..N-1: Pure high-save Apple-Notes / Editorial Quote cards (zero brand watermark).
    - Final Slide: Organic peer-to-peer soft reveal featuring ChillScript's real iPhone Transcript UI populated with this exact episode.
    """
    creator = html.escape(meta["creator"])
    title = html.escape(meta["title"])
    platform = html.escape(meta["platform"])
    dur_human = html.escape(metrics["duration_human"])
    ep_words = f"{metrics['estimated_episode_words']:,}"
    wpm = metrics["wpm"]
    monogram = html.escape(make_monogram(meta["creator"]))

    base_css = """
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 100vh;
      min-height: 1350px;
      background: #FFFDF7;
      color: #131419;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 1080px;
      height: 100vh;
      min-height: 1350px;
      padding: 72px 74px 64px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
    }
    .bg-cream { background: #FFFDF7; }
    .bg-sand { background: #F6F2E9; }
    .bg-peach { background: linear-gradient(180deg, #FFE3D3 0%, #FFF6EE 55%, #FFFDF7 100%); }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .tag-chip {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 11px 22px;
      border-radius: 999px;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -0.01em;
      background: #EFECE3;
      color: #3C3E47;
    }
    .tag-blue {
      background: #E9EFFF;
      color: #174EE7;
    }
    .page-dots {
      font-size: 21px;
      font-weight: 700;
      color: #8A8C96;
      letter-spacing: 0.02em;
    }
    .hook-headline {
      font-size: 68px;
      line-height: 1.04;
      font-weight: 860;
      letter-spacing: -0.036em;
      color: #131419;
      margin-top: 18px;
    }
    .hook-headline em {
      font-style: normal;
      color: #174EE7;
    }
    .hook-sub {
      font-size: 31px;
      line-height: 1.38;
      font-weight: 560;
      color: #555763;
      margin-top: 28px;
    }
    .preview-note {
      background: #FFFFFF;
      border-radius: 32px;
      padding: 36px 40px;
      box-shadow: 0 22px 56px rgba(19, 22, 33, 0.08);
      border: 1.5px solid rgba(19, 20, 25, 0.06);
      margin-top: 36px;
    }
    .episode-row {
      display: flex;
      align-items: center;
      gap: 20px;
    }
    .avatar-tile {
      width: 68px;
      height: 68px;
      border-radius: 18px;
      background: #FFCE42;
      color: #131419;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: Georgia, "Times New Roman", serif;
      font-weight: 800;
      font-size: 30px;
      letter-spacing: -0.04em;
      flex-shrink: 0;
    }
    .ep-meta-title {
      font-size: 26px;
      font-weight: 760;
      line-height: 1.24;
      color: #131419;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .ep-meta-sub {
      font-size: 21px;
      font-weight: 560;
      color: #70727D;
      margin-top: 5px;
    }
    .peek-quote {
      margin-top: 26px;
      padding-top: 24px;
      border-top: 1.5px solid #EFECE4;
      font-size: 27px;
      line-height: 1.42;
      color: #363842;
      font-weight: 540;
    }
    .value-card {
      background: #FFFFFF;
      border-radius: 36px;
      padding: 50px 52px;
      box-shadow: 0 24px 64px rgba(19, 22, 33, 0.07);
      border: 1.5px solid rgba(19, 20, 25, 0.06);
      display: flex;
      flex-direction: column;
      gap: 32px;
    }
    .quote-text {
      font-size: 41px;
      line-height: 1.42;
      font-weight: 640;
      letter-spacing: -0.018em;
      color: #15171E;
    }
    .quote-text mark {
      background: #FFF099;
      color: #131419;
      padding: 2px 10px;
      border-radius: 10px;
    }
    .audio-bar-wrap {
      padding-top: 22px;
      border-top: 1.5px solid #F0EDE5;
    }
    .audio-bar-labels {
      display: flex;
      justify-content: space-between;
      font-size: 20px;
      font-weight: 650;
      color: #7B7D87;
      margin-bottom: 12px;
    }
    .audio-track {
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: #ECE9E0;
      overflow: hidden;
    }
    .audio-fill {
      height: 100%;
      border-radius: 999px;
      background: #174EE7;
    }
    .footer-clean {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 22px;
      font-weight: 650;
      color: #737580;
    }
    .swipe-cta {
      color: #174EE7;
      font-weight: 760;
    }
    .xray-card-list {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .xray-item {
      background: #FFFFFF;
      border-radius: 24px;
      padding: 24px 28px;
      display: grid;
      grid-template-columns: 118px 1fr;
      gap: 22px;
      align-items: baseline;
      box-shadow: 0 10px 28px rgba(19, 22, 33, 0.05);
      border: 1px solid rgba(19, 20, 25, 0.06);
    }
    .xray-badge {
      background: #E9EFFF;
      color: #174EE7;
      font-family: "SF Mono", Menlo, monospace;
      font-size: 21px;
      font-weight: 800;
      padding: 7px 12px;
      border-radius: 12px;
      text-align: center;
    }
    .xray-line {
      font-size: 28px;
      line-height: 1.38;
      font-weight: 580;
      color: #171920;
    }
    /* Final Soft-Reveal Slide w/ Real ChillScript Phone UI */
    .brand-wordmark {
      font-family: Georgia, "Times New Roman", serif;
      font-weight: 700;
      font-size: 36px;
      letter-spacing: -0.04em;
      color: #131419;
    }
    .reveal-headline {
      font-size: 62px;
      line-height: 1.03;
      font-weight: 870;
      letter-spacing: -0.036em;
      color: #131419;
      margin-top: 20px;
    }
    .reveal-headline em {
      font-style: normal;
      color: #174EE7;
    }
    .reveal-sub {
      font-size: 27px;
      line-height: 1.38;
      font-weight: 580;
      color: #4A4C57;
      margin-top: 18px;
    }
    .phone-frame {
      margin-top: 34px;
      background: #FFFFFF;
      border-radius: 44px 44px 28px 28px;
      padding: 36px 40px 34px;
      box-shadow: 0 28px 70px rgba(23, 78, 231, 0.14), 0 4px 16px rgba(19, 20, 25, 0.06);
      border: 6px solid #181A20;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
    }
    .phone-notch {
      width: 120px;
      height: 10px;
      border-radius: 999px;
      background: #E5E5EA;
      margin: -12px auto 22px;
    }
    .phone-tabs {
      display: flex;
      gap: 42px;
      margin-top: 24px;
      padding-bottom: 14px;
      border-bottom: 2px solid #ECECEF;
      font-size: 23px;
      font-weight: 700;
      color: #8E8E93;
    }
    .phone-tabs .active {
      color: #174EE7;
      position: relative;
    }
    .phone-transcript-label {
      font-size: 20px;
      font-weight: 700;
      color: #8E8E93;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-top: 20px;
    }
    .phone-transcript-body {
      font-size: 25px;
      line-height: 1.46;
      color: #22242B;
      font-weight: 520;
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .phone-bottom-pill {
      margin-top: 20px;
      background: #F3F6FF;
      border-radius: 20px;
      padding: 16px 22px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 21px;
      font-weight: 700;
      color: #174EE7;
    }
    """

    slides: list[str] = []

    if mode == "script-xray":
        chunk_size = 4
        seg_chunks = [segments[i : i + chunk_size] for i in range(0, min(len(segments), 16), chunk_size)]
        total_slides = 2 + len(seg_chunks)
        hook_raw = (metrics["opening_line"] or (segments[0]["text"] if segments else "")).rstrip(".!? ")
        hook_preview = html.escape(hook_raw)

        # Slide 1: De-Branded Hook Cover
        slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}</style></head>
        <body><div class="card bg-cream">
          <div class="topbar">
            <span class="tag-chip">Creator Script Breakdown</span>
            <span class="page-dots">1 / {total_slides}</span>
          </div>
          <div>
            <h1 class="hook-headline">Why <em>{creator}’s</em> {dur_human} clips hold crazy retention — word for word:</h1>
            <p class="hook-sub">I pulled the exact spoken transcript to measure the pacing: <strong>{metrics['total_words_transcribed']} words</strong> at <strong>{wpm} words/min</strong> with zero filler.</p>
            <div class="preview-note">
              <div class="episode-row">
                <div class="avatar-tile">{monogram}</div>
                <div>
                  <div class="ep-meta-title">{title}</div>
                  <div class="ep-meta-sub">{creator} · {platform} · {dur_human}</div>
                </div>
              </div>
              <div class="peek-quote"><strong>[00:00]</strong> “{hook_preview}…”</div>
            </div>
          </div>
          <div class="footer-clean">
            <span>Save to your script swipe file</span>
            <span class="swipe-cta">Read full word-for-word script →</span>
          </div>
        </div></body></html>""")

        # Middle Value Slides (Zero Brand Watermark)
        for idx, chunk in enumerate(seg_chunks, start=2):
            bg_cls = "bg-sand" if idx % 2 == 0 else "bg-cream"
            rows_html = "\n".join(
                f'<div class="xray-item"><span class="xray-badge">{format_timestamp(s["start"])}</span><p class="xray-line">{html.escape(s["text"])}</p></div>'
                for s in chunk
            )
            slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}</style></head>
            <body><div class="card {bg_cls}">
              <div class="topbar">
                <span class="tag-chip tag-blue">Word-for-Word Transcript · Part {idx - 1}</span>
                <span class="page-dots">{idx} / {total_slides}</span>
              </div>
              <div class="xray-card-list">{rows_html}</div>
              <div class="footer-clean">
                <span>{creator} · {wpm} WPM speaking pace</span>
                <span class="swipe-cta">Keep swiping →</span>
              </div>
            </div></body></html>""")
    else:
        total_slides = 2 + len(quotes)
        lead_quote = html.escape(quotes[0]["highlight_sentence"] or quotes[0]["text"][:125] + "…") if quotes else title
        first_ts = quotes[0]["timestamp"] if quotes else "00:00"

        # Slide 1: De-Branded Hook Cover ("I read the X-word transcript so you don't have to")
        slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}</style></head>
        <body><div class="card bg-cream">
          <div class="topbar">
            <span class="tag-chip">Creator Reading Notes</span>
            <span class="page-dots">1 / {total_slides}</span>
          </div>
          <div>
            <h1 class="hook-headline">I read the {ep_words}-word transcript of <em>{creator}’s</em> new episode so you don’t have to.</h1>
            <p class="hook-sub">Skip the {dur_human} replay. Here are <strong>{len(quotes)} exact word-for-word takeaways</strong> worth stealing (with timestamps):</p>
            <div class="preview-note">
              <div class="episode-row">
                <div class="avatar-tile">{monogram}</div>
                <div>
                  <div class="ep-meta-title">{title}</div>
                  <div class="ep-meta-sub">{creator} · {dur_human} · ~{ep_words} spoken words</div>
                </div>
              </div>
              <div class="peek-quote"><strong>[{first_ts}]</strong> “{lead_quote}”</div>
            </div>
          </div>
          <div class="footer-clean">
            <span>Bookmark for your next content session</span>
            <span class="swipe-cta">Swipe for the {len(quotes)} quotes →</span>
          </div>
        </div></body></html>""")

        # Slides 2..N-1: Pure Value Note Cards (Zero Brand Watermark!)
        for q_idx, q in enumerate(quotes, start=2):
            bg_cls = "bg-sand" if q_idx % 2 == 0 else "bg-cream"
            q_html = render_quote_html_with_highlight(q["text"], q.get("highlight_sentence", ""))
            takeaway_num = q_idx - 1
            slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}</style></head>
            <body><div class="card {bg_cls}">
              <div class="topbar">
                <span class="tag-chip tag-blue">Takeaway #{takeaway_num} · Timestamp {q['timestamp']}</span>
                <span class="page-dots">{q_idx} / {total_slides}</span>
              </div>
              <div class="value-card">
                <div class="episode-row">
                  <div class="avatar-tile" style="width:56px;height:56px;font-size:24px;">{monogram}</div>
                  <div>
                    <div class="ep-meta-title" style="font-size:23px;">{creator}</div>
                    <div class="ep-meta-sub" style="font-size:19px;">{title}</div>
                  </div>
                </div>
                <p class="quote-text">“{q_html}”</p>
                <div class="audio-bar-wrap">
                  <div class="audio-bar-labels">
                    <span>Exact words @ {q['timestamp']}</span>
                    <span>{dur_human} episode</span>
                  </div>
                  <div class="audio-track"><div class="audio-fill" style="width: {q['progress_pct']}%;"></div></div>
                </div>
              </div>
              <div class="footer-clean">
                <span>100% verbatim · zero AI fluff</span>
                <span class="swipe-cta">Next quote →</span>
              </div>
            </div></body></html>""")

    # Final Slide: Organic Soft-Reveal featuring ChillScript's Real iPhone Transcript UI
    total_slides_num = len(slides) + 1
    p1_raw = quotes[0]["text"] if quotes else (segments[0]["text"] if segments else "")
    p2_raw = quotes[1]["text"] if len(quotes) > 1 else (segments[1]["text"] if len(segments) > 1 else "")
    def trim_words(s: str, max_chars: int) -> str:
        if len(s) <= max_chars:
            return s
        return s[:max_chars].rsplit(" ", 1)[0].rstrip(",;:") + "…"

    p1 = html.escape(trim_words(p1_raw, 175))
    p2 = html.escape(trim_words(p2_raw, 165))

    slides.append(f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}</style></head>
    <body><div class="card bg-peach">
      <div class="topbar">
        <span class="brand-wordmark">ChillScript</span>
        <span class="page-dots">{total_slides_num} / {total_slides_num}</span>
      </div>
      <div>
        <h2 class="reveal-headline">Btw — don’t type transcripts by hand.<br><em>Get the text in 10s.</em></h2>
        <p class="reveal-sub">I drop any <strong>TikTok, Instagram Reel, YouTube, or Podcast</strong> link into <strong>ChillScript</strong> to search the exact spoken words.</p>
      </div>
      <div class="phone-frame">
        <div>
          <div class="phone-notch"></div>
          <div class="episode-row">
            <div class="avatar-tile" style="width:60px;height:60px;font-size:26px;">{monogram}</div>
            <div>
              <div class="ep-meta-title" style="font-size:24px;">{title}</div>
              <div class="ep-meta-sub" style="font-size:19px;">{creator} · {platform} · {dur_human}</div>
            </div>
          </div>
          <div class="phone-tabs">
            <span class="active">Note</span>
            <span>Create</span>
            <span>Record</span>
          </div>
          <div class="phone-transcript-label">Transcript · ~{ep_words} words</div>
          <div class="phone-transcript-body">
            <p>{p1}</p>
            {f"<p>{p2}</p>" if p2 else ""}
          </div>
        </div>
        <div class="phone-bottom-pill">
          <span>Searchable on iOS &amp; Android</span>
          <span>Try ChillScript (Link in bio) →</span>
        </div>
      </div>
    </div></body></html>""")

    return slides


def render_slides_to_png(slides_html: list[str], out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    png_paths: list[Path] = []
    with tempfile.TemporaryDirectory(prefix="chillscript_slides_", dir="/tmp") as tmp_str:
        tmp_dir = Path(tmp_str)
        chrome_profile = tmp_dir / "chrome_profile"
        chrome_profile.mkdir(parents=True, exist_ok=True)
        for idx, html_doc in enumerate(slides_html, start=1):
            html_file = tmp_dir / f"slide-{idx:02d}.html"
            html_file.write_text(html_doc, encoding="utf-8")
            out_png = out_dir / f"slide-{idx:02d}.png"
            cmd = [
                CHROME_BIN,
                "--headless=new",
                f"--user-data-dir={chrome_profile}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-gpu",
                "--no-sandbox",
                "--hide-scrollbars",
                "--window-size=1080,1350",
                "--force-device-scale-factor=2",
                f"--screenshot={out_png}",
                f"file://{html_file}",
            ]
            subprocess.run(cmd, check=True, capture_output=True, text=True)
            png_paths.append(out_png)
    return png_paths


def build_social_copy(mode: str, meta: dict[str, Any], metrics: dict[str, Any], quotes: list[dict[str, Any]], slug: str) -> dict[str, str]:
    creator = meta["creator"]
    title = meta["title"]
    dur_human = metrics["duration_human"]
    profile_key = meta.get("profile_key", "profile_1_mindset_leverage")

    is_creator_profile = "creator" in profile_key or meta.get("niche") == "creator_growth_playbooks"
    hashtags = (
        "#contentcreator #creatoreconomy #solocreator #storytelling #podcastnotes"
        if is_creator_profile
        else "#mindset #selfimprovement #podcastnotes #solobusiness #deepwork"
    )

    if mode == "script-xray":
        post_title = f"{title} — {creator} (30s Breakdown)"[:90]
        caption = (
            f"\"{title}\" — {creator} ({dur_human} breakdown in 30 seconds).\n\n"
            f"Save this to study the spoken hook and structure before your next shoot.\n\n"
            f"{hashtags}"
        )
    else:
        post_title = f"{title} — {creator} (30s Read)"[:90]
        caption = (
            f"{dur_human} of {creator} distilled into a 30-second read: \"{title}\"\n\n"
            f"Bookmark this carousel so you don't lose these takeaways.\n\n"
            f"{hashtags}"
        )

    first_comment = (
        f"Distilled from {creator}'s {dur_human} episode. Which slide hit hardest for you? "
        f"(If you want to turn any podcast or video link into clean text & scripts in seconds, "
        f"search \"ChillScript\" on the App Store or Google Play)"
    )
    x_short = (
        f"{dur_human} of {creator} in 30 seconds: \"{title}\"\n\n"
        f"Swipe the key takeaways:"
    )[:275]

    return {
        "title": post_title,
        "caption": caption,
        "x_text": x_short,
        "first_comment": first_comment,
        "seo_url": f"https://www.chillnoteai.com/transcripts/{slug}",
    }


SPONSOR_AD_PATTERNS = (
    "brought to you by",
    "our sponsor",
    "promo code",
    "use code ",
    "10% off",
    "20% off",
    "free shipping",
    "purdueglobal",
    "purdue global",
    "foratravel",
    "fora travel",
    "sequencing.com",
    "sequencing dot com",
    "shopify.com forward slash",
    "great brands at walmart",
)


def is_sponsor_ad_text(text: str) -> bool:
    lower = text.lower()
    return any(pat in lower for pat in SPONSOR_AD_PATTERNS)


def group_segments_into_paragraphs(segments: list[dict[str, Any]], max_paragraphs: int = 36) -> list[dict[str, str]]:
    paragraphs: list[dict[str, str]] = []
    buf: list[str] = []
    start_ts = "00:00"
    word_count = 0
    for seg in segments:
        txt = seg["text"].strip()
        if not txt or is_sponsor_ad_text(txt):
            continue
        if not buf:
            start_ts = format_timestamp(seg["start"])
        buf.append(txt)
        word_count += len(txt.split())
        if (word_count >= 52 and txt.endswith((".", "?", "!", '"', "”"))) or word_count >= 82:
            merged = " ".join(buf)
            if not is_sponsor_ad_text(merged):
                paragraphs.append({"timestamp": start_ts, "text": merged})
            buf = []
            word_count = 0
            if len(paragraphs) >= max_paragraphs:
                break
    if buf and len(paragraphs) < max_paragraphs:
        merged = " ".join(buf)
        if not is_sponsor_ad_text(merged):
            paragraphs.append({"timestamp": start_ts, "text": merged})
    return paragraphs


def write_website_seo_entry(
    slug: str,
    mode: str,
    meta: dict[str, Any],
    metrics: dict[str, Any],
    quotes: list[dict[str, Any]],
    segments: list[dict[str, Any]],
) -> Path:
    """
    Writes an attribution-safe podcast/video transcript entry into website/src/data/transcripts/<slug>.json.
    """
    SEO_DATA_DIR.mkdir(parents=True, exist_ok=True)
    preview_segments = group_segments_into_paragraphs(segments, max_paragraphs=36)
    payload = {
        "slug": slug,
        "mode": mode,
        "title": meta["title"],
        "creator": meta["creator"],
        "platform": meta["platform"],
        "sourceUrl": meta["source_url"],
        "publishedAt": meta.get("published_at") or dt.date.today().isoformat(),
        "durationHuman": metrics["duration_human"],
        "estimatedWords": metrics["estimated_episode_words"],
        "wpm": metrics["wpm"],
        "topTerms": metrics["top_terms"],
        "highlights": [
            {
                "timestamp": q["timestamp"],
                "text": q["text"],
                "keySentence": q.get("highlight_sentence", ""),
            }
            for q in quotes
        ],
        "previewSegments": preview_segments,
    }
    out_path = SEO_DATA_DIR / f"{slug}.json"
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return out_path


def render_sample_preview() -> int:
    dan_koe_deck = {
        "social_proof": "4.2M+ PEOPLE WATCHED THIS VIRAL BREAKDOWN",
        "topic_html": "How to fix your entire life <em>in 1 day.</em>",
        "speed_hook": "Read the 1-hour talk in 30 seconds →",
        "creator_sub": "From writer & 2M-follower solo creator Dan Koe’s podcast",
        "points": [
            {
                "heading": "You don’t lack discipline. You lack <em>disgust.</em>",
                "body": "Real change starts the day staying stuck hurts more than starting over.",
            },
            {
                "heading": "Write an <mark>anti-vision</mark> before setting goals.",
                "body": "Picture your life in 5 years if nothing changes today. Run from that.",
            },
            {
                "heading": "Cut cheap dopamine for <em>24 full hours.</em>",
                "body": "One quiet day without scrolling resets your brain enough to think clearly.",
            },
            {
                "heading": "Shrink a 10-year plan into <em>60 minutes a day.</em>",
                "body": "One focused hour building every morning beats a 14-hour distracted grind.",
            },
            {
                "heading": "Treat confusion as <mark>proof of progress.</mark>",
                "body": "Feeling lost just means you finally stepped outside your old autopilot loop.",
            },
            {
                "heading": "Build in public to lock in <em>leverage.</em>",
                "body": "Sharing what you learn turns messy personal growth into an audience.",
            },
        ],
        "source_credit": "Distilled from Dan Koe’s 58-min podcast",
        "cta_headline": "Read any 2-hour podcast in <em>30 seconds.</em>",
        "cta_sub": "Drop any YouTube, Podcast, TikTok, or Reel link into ChillScript to get the full text.",
    }
    out_minimal = OUTPUT_ROOT / "preview-pack" / "minimal-dan-koe"
    pngs = render_slides_to_png(build_minimal_deck_html(dan_koe_deck), out_minimal)
    print(f"Rendered {len(pngs)} V4 poster slides -> {out_minimal}")
    return 0


def render_from_deck_file(deck_path: Path, args: argparse.Namespace, env_vars: dict[str, str]) -> int:
    deck_data = json.loads(deck_path.read_text(encoding="utf-8"))
    run_dir = deck_path.parent
    png_paths = render_slides_to_png(build_minimal_deck_html(deck_data), run_dir)
    manifest_path = run_dir / "post_manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {
            "item_key": deck_data.get("item_key", f"deck:{deck_path.stem}"),
            "slug": deck_data.get("slug", slugify(deck_path.stem)),
            "mode": "minimal-digest",
            "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "profile_key": deck_data.get("profile_key", "profile_1_mindset_leverage"),
        }
    if "profile_key" in deck_data:
        manifest["profile_key"] = deck_data["profile_key"]
    manifest["slides"] = [str(p) for p in png_paths]
    if "social" in deck_data:
        manifest["social"] = deck_data["social"]
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Rendered {len(png_paths)} minimalist slides -> {run_dir}")

    if args.publish:
        api_key = os.environ.get("UPLOAD_POST_API_KEY") or env_vars.get("UPLOAD_POST_API_KEY", "")
        if api_key:
            pub_script = GROWTH_DIR / "upload_post_client.py"
            pub_cmd = [sys.executable, str(pub_script), "--publish", str(manifest_path)]
            if getattr(args, "next_ny_slot", False):
                pub_cmd.append("--next-ny-slot")
            if args.dry_run_publish:
                pub_cmd.append("--dry-run")
            subprocess.run(pub_cmd, check=True)
    return 0


def run_pipeline(args: argparse.Namespace) -> int:
    if args.render_sample_preview:
        return render_sample_preview()

    env_vars = load_env_file(ENV_LOCAL_PATH)
    if args.render_deck:
        return render_from_deck_file(args.render_deck.resolve(), args, env_vars)
    feeds_cfg = json.loads(FEEDS_PATH.read_text(encoding="utf-8"))
    ledger = load_ledger()

    if args.audio_file:
        audio_path = args.audio_file.resolve()
        item_key = "file:" + hashlib.sha1(str(audio_path).encode("utf-8")).hexdigest()[:14]
        candidates = [
            {
                "item_key": item_key,
                "title": args.title or audio_path.stem,
                "creator": args.creator or "Creator",
                "source_id": "local_file",
                "platform": "Podcast",
                "source_url": f"file://{audio_path}",
                "audio_url": None,
                "local_audio_path": str(audio_path),
                "published_at": dt.date.today().isoformat(),
                "niche": "creator_economy",
                "profile_key": args.profile_key or feeds_cfg.get("default_profile_key", "main_creator_ai"),
            }
        ]
    elif args.url:
        item_key = "url:" + hashlib.sha1(args.url.encode("utf-8")).hexdigest()[:14]
        candidate = {
            "item_key": item_key,
            "title": args.title or "",
            "creator": args.creator or "Creator",
            "source_id": "direct_url",
            "platform": detect_platform_from_url(args.url),
            "source_url": args.url,
            "audio_url": args.url if args.url.lower().endswith((".mp3", ".m4a", ".wav")) else None,
            "published_at": dt.date.today().isoformat(),
            "niche": "creator_economy",
            "profile_key": args.profile_key or feeds_cfg.get("default_profile_key", "main_creator_ai"),
        }
        candidates = [candidate]
    else:
        candidates = discover_from_feeds(
            feeds_cfg=feeds_cfg,
            ledger=ledger,
            source_filter=args.source,
            prefer_mode=args.mode,
        )

    if not candidates:
        print("No unprocessed episodes/videos found in configured feeds.")
        return 0

    limit = max(1, args.limit)
    completed = 0

    for cand in candidates:
        if completed >= limit:
            break
        print(f"[1/4] Extracting transcript: {cand['creator']} — {cand['title'] or cand['source_url']}")
        try:
            extracted = extract_transcript_and_meta(
                cand,
                max_audio_minutes=args.max_audio_minutes,
                whisper_model=args.whisper_model,
            )
        except Exception as exc:
            print(f"[warn] Skipping {cand['source_url']} due to extraction error: {exc}", file=sys.stderr)
            continue

        cand["title"] = extracted["title"]
        cand["creator"] = extracted["creator"]
        duration_sec = extracted["duration_sec"]
        segments = extracted["segments"]

        # Auto-select visual template based on duration if mode == auto
        effective_mode = args.mode
        if effective_mode == "auto":
            effective_mode = "script-xray" if duration_sec <= 185 else "podcast-receipts"

        metrics = compute_metrics(segments, duration_sec)
        quotes = select_verbatim_quotes(segments, duration_sec, count=6)
        slug = slugify(f"{cand['creator']}-{cand['title']}")
        today_str = dt.date.today().isoformat()
        run_dir = OUTPUT_ROOT / "runs" / f"{today_str}-{slug}"
        run_dir.mkdir(parents=True, exist_ok=True)

        full_transcript_txt = "\n".join(f"[{format_timestamp(s['start'])}] {s['text']}" for s in segments)
        (run_dir / "transcript.txt").write_text(full_transcript_txt + "\n", encoding="utf-8")

        seo_path_str = ""
        if args.write_seo:
            seo_path = write_website_seo_entry(slug, effective_mode, cand, metrics, quotes[:4], segments)
            seo_path_str = str(seo_path)
            print(f"[2/4] Wrote programmatic SEO transcript page data -> {seo_path}")

        social_copy = build_social_copy(effective_mode, cand, metrics, quotes, slug)

        if args.extract_only:
            manifest = {
                "item_key": cand["item_key"],
                "slug": slug,
                "mode": "minimal-digest",
                "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                "profile_key": cand["profile_key"],
                "meta": cand,
                "extraction_method": extracted["method"],
                "metrics": metrics,
                "transcript_path": str(run_dir / "transcript.txt"),
                "slides": [],
                "social": social_copy,
                "seo_json_path": seo_path_str,
            }
            manifest_path = run_dir / "post_manifest.json"
            manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            ledger.setdefault("processed", {})[cand["item_key"]] = {
                "slug": slug,
                "title": cand["title"],
                "creator": cand["creator"],
                "source_url": cand["source_url"],
                "processed_at": manifest["created_at"],
                "manifest_path": str(manifest_path),
                "published": False,
            }
            save_ledger(ledger)
            print(f"[extract-only] Saved transcript to {run_dir / 'transcript.txt'}")
            completed += 1
            continue

        print(f"[3/4] Rendering 1080x1350 V3 minimalist carousel -> {run_dir}")
        slides_html = build_minimal_deck_html(auto_deck_from_quotes(cand, metrics, quotes))
        png_paths = render_slides_to_png(slides_html, run_dir)

        manifest = {
            "item_key": cand["item_key"],
            "slug": slug,
            "mode": effective_mode,
            "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "profile_key": cand["profile_key"],
            "meta": cand,
            "extraction_method": extracted["method"],
            "metrics": metrics,
            "quotes": quotes,
            "slides": [str(p) for p in png_paths],
            "social": social_copy,
            "seo_json_path": seo_path_str,
        }
        manifest_path = run_dir / "post_manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        (run_dir / "caption.txt").write_text(social_copy["caption"] + "\n", encoding="utf-8")
        (run_dir / "first_comment.txt").write_text(social_copy["first_comment"] + "\n", encoding="utf-8")

        ledger.setdefault("processed", {})[cand["item_key"]] = {
            "slug": slug,
            "title": cand["title"],
            "creator": cand["creator"],
            "source_url": cand["source_url"],
            "processed_at": manifest["created_at"],
            "manifest_path": str(manifest_path),
            "published": False,
        }
        save_ledger(ledger)

        if args.publish:
            api_key = os.environ.get("UPLOAD_POST_API_KEY") or env_vars.get("UPLOAD_POST_API_KEY", "")
            if not api_key:
                print("[4/4] UPLOAD_POST_API_KEY not configured yet in .env.growth.local — saved ready-to-publish pack locally.")
            else:
                pub_script = GROWTH_DIR / "upload_post_client.py"
                pub_cmd = [sys.executable, str(pub_script), "--publish", str(manifest_path)]
                if args.dry_run_publish:
                    pub_cmd.append("--dry-run")
                subprocess.run(pub_cmd, check=True)
        else:
            print(f"[4/4] Ready! Generated {len(png_paths)} carousel PNGs at {run_dir}")

        completed += 1

    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="ChillScript Autonomous Growth Pipeline")
    p.add_argument("--url", help="Optional direct YouTube / TikTok / IG Reel / Podcast MP3 URL")
    p.add_argument("--audio-file", type=Path, help="Optional local MP3/MP4/WAV file on disk to transcribe via local Whisper")
    p.add_argument("--render-sample-preview", action="store_true", help="Render local design preview PNGs in output/growth/preview-pack (no SEO or live post)")
    p.add_argument("--extract-only", action="store_true", help="Extract transcript.txt only so the AI agent can author a concise minimalist deck.json")
    p.add_argument("--render-deck", type=Path, help="Render minimalist slides from an AI-distilled deck.json file")
    p.add_argument("--title", help="Optional title override when using --url or --audio-file")
    p.add_argument("--creator", help="Optional creator name override when using --url or --audio-file")
    p.add_argument("--source", help="Filter to a specific feed source id from feeds.json")
    p.add_argument("--profile-key", help="Profile key from feeds.json")
    p.add_argument("--mode", choices=["auto", "podcast-receipts", "script-xray"], default="auto")
    p.add_argument("--limit", type=int, default=1, help="Number of fresh items to process in this run")
    p.add_argument("--max-audio-minutes", type=int, default=22, help="Max audio minutes for local Whisper fallback")
    p.add_argument("--whisper-model", default="base.en", help="Local Whisper model name (default: base.en)")
    p.add_argument("--write-seo", action="store_true", help="Also generate website/src/data/transcripts/<slug>.json")
    p.add_argument("--publish", action="store_true", help="Publish generated carousel via Upload-Post API")
    p.add_argument("--next-ny-slot", action="store_true", help="Queue post into next open 08:30 or 20:30 NY time slot in Upload-Post")
    p.add_argument("--dry-run-publish", action="store_true", help="Validate Upload-Post payload without live posting")
    return p


if __name__ == "__main__":
    raise SystemExit(run_pipeline(build_arg_parser().parse_args()))
