#!/usr/bin/env python3
"""Check actual exported artwork, locale aliases and layout manifests."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image
from generate import FORMATS, LOCALES, ROOT, EXPORT_SLIDES


def validate(output: Path, platforms: list[str]) -> int:
    count = 0
    for platform in platforms:
        name = "app-store" if platform == "ios" else "google-play"
        width, height = FORMATS[platform]
        report_path = output / "previews" / platform / "validation.json"
        records = json.loads(report_path.read_text())
        expected = {(language, slide) for language in LOCALES[platform] for slide in EXPORT_SLIDES}
        actual = {(record["language"], record["slide"]) for record in records}
        if actual != expected or len(records) != len(expected):
            raise ValueError(f"Incomplete manifest: {platform}")
        for record in records:
            source = Path(record["source"])
            if hashlib.sha256(source.read_bytes()).hexdigest() != record["source_sha256"]:
                raise ValueError(f"Source changed after export: {source}")
            x, y, panel_width, panel_height = record["panel"]
            if not (0 <= x and x + panel_width <= width and y + panel_height <= height):
                raise ValueError(f"Panel outside canvas: {record}")
            for left, top, right, bottom in record["caption_boxes"] if "caption_boxes" in record else []:
                if not (0 <= left < right <= width and y + panel_height < top < bottom <= height):
                    raise ValueError(f"Caption overflow: {record}")
            if record["language"].startswith("zh") or record["language"] in ("ja", "ko"):
                for boxes in (record["title_boxes"], record.get("caption_boxes", [])):
                    if boxes:
                        sizes = {item["font_size"] for item in record["rendered_runs"]
                                 if any(box[1] <= item["box"][1] and item["box"][3] <= box[3] for box in boxes)}
                        if len(sizes) != 1:
                            raise ValueError(f"CJK font sizes differ: {record['language']}/{record['slide']}")
                for group in (record["title_boxes"], record.get("caption_boxes", [])):
                    for first, second in zip(group, group[1:]):
                        if second[1] - first[3] < 8 * height / 828:
                            raise ValueError(f"CJK lines too close: {record['language']}/{record['slide']}")
            for left, top, right, bottom in record["title_boxes"]:
                if not (0 <= left < right <= width and 0 <= top < bottom < y):
                    raise ValueError(f"Headline overflow: {record}")
        for language, locales in LOCALES[platform].items():
            reference = None
            for locale in locales:
                folder = output / name / locale
                if platform == "android":
                    folder = folder / "images/phoneScreenshots"
                expected_files = [f"{index + 1:02d}-{slide}.png" for index, slide in enumerate(EXPORT_SLIDES)]
                if sorted(path.name for path in folder.glob("*.png")) != expected_files:
                    raise ValueError(f"Unexpected screenshot set: {folder}")
                hashes = []
                for filename in expected_files:
                    path = folder / filename
                    with Image.open(path) as image:
                        image.load()
                        if image.size != (width, height) or image.mode != "RGB" or image.format != "PNG":
                            raise ValueError(f"Invalid format: {path}")
                    hashes.append(hashlib.sha256(path.read_bytes()).hexdigest())
                    count += 1
                if reference is not None and reference != hashes:
                    raise ValueError(f"Regional artwork differs: {language}/{locale}")
                reference = hashes
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-root", type=Path, default=ROOT / "output")
    parser.add_argument("--platform", choices=("ios", "android", "both"), default="both")
    args = parser.parse_args()
    platforms = list(FORMATS) if args.platform == "both" else [args.platform]
    count = validate(args.output_root, platforms)
    print(f"Validated {count} RGB PNG exports, all 9 languages, shared regional aliases and source integrity.")
