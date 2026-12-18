#!/usr/bin/env python3
"""Cloud Run GPU Job worker for long-form podcast transcription.

Reads an audio object from Google Cloud Storage (INPUT_GCS_URI), runs
faster-whisper with BatchedInferencePipeline + Silero VAD on GPU, formats the
resulting segments into readable paragraphs, and writes JSON output to
OUTPUT_GCS_URI.
"""

from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import time
from dataclasses import dataclass
from typing import Iterable, Protocol, Sequence

CJK_LANGUAGES = {"zh", "ja", "ko"}
SENTENCE_END_RE = re.compile(r"[.!?。！？…][\"'”’）)\]]*$")
CJK_CHAR_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]")
ASCII_WORD_START_RE = re.compile(r"^[A-Za-z0-9]")
ASCII_WORD_END_RE = re.compile(r"[A-Za-z0-9]$")
OUTRO_HALLUCINATION_RE = re.compile(
    r"(?:请不吝点赞[\s,，]*订阅[\s,，]*转发[\s,，]*打赏支持明镜与点点栏目"
    r"|字幕由\s*Amara\.org\s*社区提供"
    r"|Subtitles\s+by\s+the\s+Amara\.org\s+community"
    r"|Thank\s+you\s+for\s+watching\s*!?\s*$)",
    re.IGNORECASE,
)


class SegmentLike(Protocol):
    start: float
    end: float
    text: str


@dataclass(frozen=True)
class SimpleSegment:
    start: float
    end: float
    text: str


def parse_gcs_uri(uri: str) -> tuple[str, str]:
    raw = (uri or "").strip()
    if not raw.startswith("gs://"):
        raise ValueError(f"Expected gs:// URI, got: {uri!r}")
    rest = raw[5:]
    slash = rest.find("/")
    if slash <= 0 or slash == len(rest) - 1:
        raise ValueError(f"Invalid GCS URI (missing bucket or object): {uri!r}")
    bucket = rest[:slash].strip()
    blob_name = rest[slash + 1 :].strip()
    if not bucket or not blob_name:
        raise ValueError(f"Invalid GCS URI (empty bucket or object): {uri!r}")
    return bucket, blob_name


def build_initial_prompt(title: str | None = None, author: str | None = None) -> str | None:
    clean_title = re.sub(r"\s+", " ", (title or "").strip())[:100]
    clean_author = re.sub(r"\s+", " ", (author or "").strip())[:60]
    if not clean_title and not clean_author:
        return None

    combined = f"{clean_title} {clean_author}"
    has_cjk = bool(CJK_CHAR_RE.search(combined))
    parts: list[str] = []
    if has_cjk:
        parts.append("以下是播客逐字转写，请使用规范标点。")
        if clean_title:
            parts.append(f"标题：{clean_title}。")
        if clean_author:
            parts.append(f"主播：{clean_author}。")
    else:
        if clean_title:
            parts.append(f"Podcast: {clean_title}.")
        if clean_author:
            parts.append(f"Host: {clean_author}.")
    return " ".join(parts)[:200]


def normalize_segment_text(text: str) -> str:
    cleaned = OUTRO_HALLUCINATION_RE.sub("", text or "")
    return re.sub(r"\s+", " ", cleaned.strip())


def _canonical_repeat_key(text: str) -> str:
    return re.sub(r"[\s,.!?;:'\"，。！？；：、\-_]+", "", text).lower()


def join_paragraph_parts(parts: Sequence[str], language: str | None = None) -> str:
    if not parts:
        return ""
    is_cjk = (language or "").lower().split("-")[0] in CJK_LANGUAGES
    out = parts[0]
    for part in parts[1:]:
        if not part:
            continue
        if is_cjk or CJK_CHAR_RE.search(out[-1:]) or CJK_CHAR_RE.search(part[:1]):
            if ASCII_WORD_END_RE.search(out) and ASCII_WORD_START_RE.search(part):
                out += " " + part
            else:
                out += part
        else:
            out += " " + part
    return out.strip()


def format_transcript_segments(
    segments: Iterable[SegmentLike],
    language: str | None = None,
    pause_break_sec: float = 1.4,
    soft_pause_break_sec: float = 0.5,
    min_pause_paragraph_chars: int = 40,
    max_paragraph_chars: int = 240,
) -> str:
    is_cjk = (language or "").lower().split("-")[0] in CJK_LANGUAGES
    hard_max_chars = 380 if is_cjk else 650

    paragraphs: list[str] = []
    current_parts: list[str] = []
    current_len = 0
    prev_end: float | None = None
    last_repeat_key = ""
    consecutive_repeats = 0

    for seg in segments:
        text = normalize_segment_text(seg.text)
        if not text:
            continue

        repeat_key = _canonical_repeat_key(text)
        if repeat_key and repeat_key == last_repeat_key:
            consecutive_repeats += 1
            # Suppress Whisper hallucination loops over background music or silence.
            if consecutive_repeats >= 2 and len(repeat_key) <= 40:
                prev_end = seg.end
                continue
        else:
            last_repeat_key = repeat_key
            consecutive_repeats = 0

        if current_parts and prev_end is not None:
            gap = max(0.0, float(seg.start) - float(prev_end))
            prev_text = current_parts[-1]
            ended_sentence = bool(SENTENCE_END_RE.search(prev_text))
            should_break = (
                (gap >= pause_break_sec and (current_len >= min_pause_paragraph_chars or ended_sentence))
                or (current_len >= max_paragraph_chars and (ended_sentence or gap >= soft_pause_break_sec))
                or (current_len >= hard_max_chars)
            )
            if should_break:
                paragraphs.append(join_paragraph_parts(current_parts, language))
                current_parts = []
                current_len = 0

        current_parts.append(text)
        current_len += len(text)
        prev_end = float(seg.end)

    if current_parts:
        paragraphs.append(join_paragraph_parts(current_parts, language))

    return "\n".join(p for p in paragraphs if p).strip()


def _load_whisper_model(
    model_name: str,
    device: str,
    compute_type: str,
    download_root: str,
):
    from faster_whisper import WhisperModel

    try:
        return WhisperModel(
            model_name,
            device=device,
            compute_type=compute_type,
            download_root=download_root,
            local_files_only=True,
        )
    except Exception:
        return WhisperModel(
            model_name,
            device=device,
            compute_type=compute_type,
            download_root=download_root,
            local_files_only=False,
        )


def run_job() -> None:
    started_at = time.monotonic()
    input_uri = os.environ.get("INPUT_GCS_URI", "").strip()
    output_uri = os.environ.get("OUTPUT_GCS_URI", "").strip()
    if not input_uri or not output_uri:
        raise RuntimeError("INPUT_GCS_URI and OUTPUT_GCS_URI must be set")

    input_bucket_name, input_blob_name = parse_gcs_uri(input_uri)
    output_bucket_name, output_blob_name = parse_gcs_uri(output_uri)

    model_name = os.environ.get("WHISPER_MODEL", "large-v3-turbo").strip() or "large-v3-turbo"
    model_dir = os.environ.get("WHISPER_MODEL_DIR", "/models/whisper").strip() or "/models/whisper"
    device = os.environ.get("WHISPER_DEVICE", "cuda").strip() or "cuda"
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "float16").strip() or "float16"
    batch_size = max(1, int(os.environ.get("WHISPER_BATCH_SIZE", "16")))
    beam_size = max(1, int(os.environ.get("WHISPER_BEAM_SIZE", "5")))
    language = os.environ.get("PODCAST_LANGUAGE", "").strip() or None

    from faster_whisper import BatchedInferencePipeline
    from google.cloud import storage

    storage_client = storage.Client()

    with tempfile.TemporaryDirectory(prefix="chillscript-asr-") as tmp_dir:
        ext = os.path.splitext(input_blob_name)[1] or ".audio"
        local_audio = os.path.join(tmp_dir, f"input{ext}")

        dl_start = time.monotonic()
        storage_client.bucket(input_bucket_name).blob(input_blob_name).download_to_filename(local_audio)
        dl_sec = round(time.monotonic() - dl_start, 2)

        load_start = time.monotonic()
        model = _load_whisper_model(
            model_name=model_name,
            device=device,
            compute_type=compute_type,
            download_root=model_dir,
        )
        pipeline = BatchedInferencePipeline(model=model)
        load_sec = round(time.monotonic() - load_start, 2)

        asr_start = time.monotonic()
        # Do NOT pass initial_prompt to BatchedInferencePipeline: faster-whisper
        # prepends initial_prompt to every parallel 30s chunk, causing Whisper to
        # echo prompt words (e.g. "Host:", podcast title/author) across the audio.
        raw_segments, info = pipeline.transcribe(
            local_audio,
            batch_size=batch_size,
            beam_size=beam_size,
            language=language,
            initial_prompt=None,
            compression_ratio_threshold=2.2,
            log_prob_threshold=-1.0,
            no_speech_threshold=0.6,
            vad_filter=True,
            vad_parameters={
                "threshold": 0.5,
                "min_silence_duration_ms": 500,
                "speech_pad_ms": 250,
            },
        )
        collected = [SimpleSegment(start=float(s.start), end=float(s.end), text=str(s.text)) for s in raw_segments]
        asr_sec = round(time.monotonic() - asr_start, 2)

        detected_lang = getattr(info, "language", None) or language
        transcript_text = format_transcript_segments(collected, language=detected_lang)

        payload = {
            "text": transcript_text,
            "language": detected_lang,
            "languageProbability": round(float(getattr(info, "language_probability", 0.0) or 0.0), 4),
            "durationSec": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
            "segmentCount": len(collected),
            "model": model_name,
            "timingsSec": {
                "download": dl_sec,
                "modelLoad": load_sec,
                "transcribe": asr_sec,
                "total": round(time.monotonic() - started_at, 2),
            },
        }

        storage_client.bucket(output_bucket_name).blob(output_blob_name).upload_from_string(
            json.dumps(payload, ensure_ascii=False),
            content_type="application/json; charset=utf-8",
        )

        print(
            json.dumps(
                {
                    "event": "podcast_asr_completed",
                    "model": model_name,
                    "language": detected_lang,
                    "durationSec": payload["durationSec"],
                    "segmentCount": payload["segmentCount"],
                    "textChars": len(transcript_text),
                    "timingsSec": payload["timingsSec"],
                }
            )
        )


if __name__ == "__main__":
    try:
        run_job()
    except Exception as exc:
        print(json.dumps({"event": "podcast_asr_failed", "error": str(exc)}), file=sys.stderr)
        sys.exit(1)
