#!/usr/bin/env python3
"""Render the approved Swiss-blue layout using real platform screenshots.

Requires Python 3.12, Pillow and the system fonts installed on macOS.
This only writes local artwork; it never uploads or replaces live listings.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from render_layout import font, render, render_cover, ART

ROOT = Path(__file__).resolve().parent
STORE = ROOT.parent
COPY = ROOT / "copy.json"
BLUE, WHITE, BLACK = "#2F80FF", "#FAFAF8", "#080909"
SLIDES = ("home", "transcript", "skills", "chillo", "record")
EXPORT_SLIDES = ("cover", *SLIDES)
FORMATS = {"ios": (1290, 2796), "android": (1080, 1920)}
LOCALES = {
    "ios": {"en": ["en-US", "en-GB"], "zh-Hans": ["zh-Hans"],
            "zh-Hant": ["zh-Hant"], "ja": ["ja"], "ko": ["ko"], "de": ["de-DE"],
            "fr": ["fr-FR"], "es": ["es-MX"], "pt": ["pt-BR"]},
    "android": {"en": ["en-US"], "zh-Hans": ["zh-CN"], "zh-Hant": ["zh-TW"],
                "ja": ["ja-JP"], "ko": ["ko-KR"], "de": ["de-DE"], "fr": ["fr-FR"],
                "es": ["es-ES", "es-419"], "pt": ["pt-BR", "pt-PT"]},
}


def sources(platform: str, android_chat: Path | None) -> dict[str, Path]:
    if platform == "ios":
        base = STORE / "app-store/screenshot/source-captures/en"
        names = ["IMG_1187.PNG", "IMG_1089.PNG", "IMG_2432.PNG", "IMG_2440.PNG", "IMG_1098.PNG"]
    else:
        base = STORE / "google-play/source-captures/pixel7"
        names = ["Screenshot_20260825-094618.png", "Screenshot_20260825-094425.png",
                 "Screenshot_20260825-094514.png", "Screenshot_20261002-160552.png", "Screenshot_20260825-094549.png"]
    result = dict(zip(SLIDES, (base / name for name in names)))
    if platform == "android" and android_chat:
        result["chillo"] = android_chat.resolve()
    missing = [str(path) for path in result.values() if not path.is_file()]
    if missing:
        raise ValueError("Missing real screenshots: " + ", ".join(missing)
                         + (". Supply the Android Chillo capture with --android-chat PATH." if platform == "android" else ""))
    return result


def fitted_font(draw: ImageDraw.ImageDraw, lines: list[str], language: str,
                max_width: int, max_height: int, initial_size: int) -> tuple[ImageFont.FreeTypeFont, int]:
    for size in range(initial_size, 43, -1):
        face = font(language, size)
        gap = round(size * 1.12)
        widths = [draw.textbbox((0, 0), line, font=face)[2] for line in lines]
        if max(widths) <= max_width and gap * len(lines) <= max_height:
            return face, gap
    raise ValueError(f"Headline cannot fit: {lines}")


def generate(platform: str, languages: list[str], copy: dict, output: Path, source_paths: dict[str, Path]) -> None:
    platform_root = output / ("app-store" if platform == "ios" else "google-play")
    previews = output / "previews" / platform
    previews.mkdir(parents=True, exist_ok=True)
    rows, report = [], []
    for language in languages:
        thumbnails = []
        prepared = []
        for index, slide in enumerate(EXPORT_SLIDES):
            source = ART if index == 0 else source_paths[slide]
            image, layout = (render_cover(platform, language, copy[language]) if index == 0
                             else render(platform, language, index - 1, copy[language], source))
            prepared.append((slide, source, image, layout))
        for locale in LOCALES[platform][language]:
            folder = platform_root / locale
            if platform == "android":
                folder = folder / "images/phoneScreenshots"
            # Remove only the five filenames produced by the superseded draft.
            for old_index, old_slide in enumerate(SLIDES):
                (folder / f"{old_index + 1:02d}-{old_slide}.png").unlink(missing_ok=True)
        for index, (slide, source, image, layout) in enumerate(prepared):
            filename = f"{index + 1:02d}-{slide}.png"
            # Regional aliases share identical artwork, rather than separate translations.
            for locale in LOCALES[platform][language]:
                destination = platform_root / locale
                if platform == "android":
                    destination = destination / "images/phoneScreenshots"
                destination.mkdir(parents=True, exist_ok=True)
                image.save(destination / filename, optimize=True)
            thumb = image.resize((258, round(image.height * 258 / image.width)), Image.Resampling.LANCZOS)
            thumbnails.append(thumb)
            report.append({"language": language, "slide": slide, "size": list(image.size),
                           "mode": image.mode, "source": str(source),
                           "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(), **layout})
        sheet = Image.new("RGB", (258 * len(EXPORT_SLIDES), thumbnails[0].height), WHITE)
        for index, thumb in enumerate(thumbnails):
            sheet.paste(thumb, (index * 258, 0))
        sheet.save(previews / f"{language}.png")
        rows.append((language, sheet.resize((1548, round(sheet.height * 1548 / sheet.width)))))
    # A single-language update keeps the other exported languages in the audit and overview.
    manifest = previews / "validation.json"
    if manifest.exists():
        previous = json.loads(manifest.read_text())
        report.extend(record for record in previous if record["language"] not in languages)
    present = {language: sheet for language, sheet in rows}
    rows = []
    for language in LOCALES[platform]:
        path = previews / f"{language}.png"
        if language in present:
            rows.append((language, present[language]))
        elif path.exists():
            with Image.open(path) as existing:
                rows.append((language, existing.convert("RGB")))
    overview = Image.new("RGB", (1548, sum(sheet.height + 40 for _, sheet in rows)), WHITE)
    overview_draw = ImageDraw.Draw(overview)
    y = 0
    for language, sheet in rows:
        overview_draw.text((12, y + 5), language, font=font("en", 24), fill=BLACK)
        overview.paste(sheet, (0, y + 40))
        y += sheet.height + 40
    overview.save(previews / "all-languages.jpg", quality=92)
    (previews / "validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(f"{platform}: {len(languages)} languages, {len(languages) * len(EXPORT_SLIDES)} unique screenshots -> {platform_root}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--platform", choices=("ios", "android", "both"), default="both")
    parser.add_argument("--language", action="append", choices=tuple(LOCALES["ios"]))
    parser.add_argument("--android-chat", type=Path)
    parser.add_argument("--output-root", type=Path, default=ROOT / "output")
    args = parser.parse_args()
    copy = json.loads(COPY.read_text())
    languages = args.language or list(LOCALES["ios"])
    for language in languages:
        item = copy[language]
        if len(item["headlines"]) != 5 or len(item["labels"]) != 5 or len(item["cover"]["headlines"]) != 3 or len(item["cover"]["caption"]) != 2:
            parser.error(f"Expected a cover and five function slides for {language}")
        if any(not lines or any(not line.strip() for line in lines) for lines in item["headlines"]) or any(not line.strip() for line in item["cover"]["headlines"] + item["cover"]["caption"]):
            parser.error(f"Empty headline for {language}")
        for index, key in ((3, "chillo"), (4, "record")):
            if not item["accents"][key] or not any(item["accents"][key] in line for line in item["headlines"][index]):
                parser.error(f"Missing semantic highlight {key}: {language}")
    if not ART.is_file():
        parser.error(f"Missing cover illustration: {ART}")
    platforms = list(FORMATS) if args.platform == "both" else [args.platform]
    try:
        inputs = {platform: sources(platform, args.android_chat) for platform in platforms}
    except ValueError as error:
        parser.error(str(error))
    for platform in platforms:
        generate(platform, languages, copy, args.output_root, inputs[platform])


if __name__ == "__main__":
    main()
