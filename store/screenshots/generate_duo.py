#!/usr/bin/env python3
"""Compose the approved ChillScript artwork around real iPhone Duo captures.

This creates new local RGB artwork. It never alters captures, existing artwork,
or App Store Connect. Run with Python 3.12 and Pillow on the design Mac.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

from render_layout import ART, BLUE, CORAL, INK, WHITE, brand, draw_runs, font, styled_lines


ROOT = Path(__file__).resolve().parent
SLIDES = ("cover", "home", "transcript", "skills", "chillo", "record")
BACKGROUNDS = (CORAL, BLUE, "#FCFCF8", "#020201", "#FCFBF9", "#020201")
VARIANTS = {
    "inner-landscape": {"size": (2853, 2007), "source_folder": "inner"},
    "outer-portrait": {"size": (1398, 2034), "source_folder": "outer"},
}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def draw_title(draw, runs, *, x, top, size, width, height, report, weight="Condensed Black"):
    # The shared renderer aligns against an H baseline. Normalize the actual
    # glyph top here so descenders and punctuation cannot close the row gap.
    text = "".join(text for text, _ in runs)
    for fitted_size in range(round(size), 39, -1):
        face = font("en", fitted_size, weight)
        baseline = -face.getbbox("H", anchor="ls")[1]
        measured = draw.textbbox((x, baseline), text, font=face, anchor="ls")
        if draw.textlength(text, font=face) <= width and measured[3] - measured[1] <= height:
            break
    else:
        raise ValueError(f"Text cannot fit: {text}")
    glyph_offset = measured[1]
    box = draw_runs(draw, runs, "en", x, top - glyph_offset, fitted_size,
                    width, height + glyph_offset, report, weight=weight)
    if box[0] < 0 or box[1] < 0 or box[2] > draw.im.size[0] or box[3] > draw.im.size[1]:
        raise ValueError(f"Text outside canvas: {runs}: {box}")
    return list(box)


def draw_brand(draw, x: int, y: int, size: int, dark: bool, blue_background: bool = False,
               monochrome: bool = False) -> None:
    brand(draw, {
        "x": x, "y": y, "size": size,
        "chill": WHITE if dark or blue_background else INK,
        "script": INK if monochrome else WHITE if dark or blue_background else BLUE,
    }, 1, 1)


def validate_boxes(boxes: list[list[float]], panel_top: int | None = None) -> None:
    for previous, current in zip(boxes, boxes[1:]):
        if previous[3] + 8 > current[1]:
            raise ValueError(f"Headline rows overlap or have less than 8 px spacing: {previous}, {current}")
    if panel_top is not None and boxes and boxes[-1][3] + 28 > panel_top:
        raise ValueError("Headline is too close to the interface panel")


def render_cover(variant: str, copy: dict) -> tuple[Image.Image, dict]:
    width, height = VARIANTS[variant]["size"]
    canvas = Image.new("RGB", (width, height), CORAL)
    draw = ImageDraw.Draw(canvas)
    inner = variant == "inner-landscape"
    if inner:
        draw_brand(draw, 160, 100, 82, dark=False, monochrome=True)
        title_x, tops, title_size, title_width = 160, (292, 548, 804), 292, 1300
        caption_x, caption_tops, caption_size, caption_width = 165, (1545, 1660), 84, 1280
        art_box = (1510, 420, 1190, 1150)
    else:
        draw_brand(draw, 92, 92, 82, dark=False, monochrome=True)
        title_x, tops, title_size, title_width = 92, (252, 450, 648), 228, width - 184
        caption_x, caption_tops, caption_size, caption_width = 92, (1750, 1845), 72, width - 184
        art_box = (110, 950, width - 220, 670)

    title_boxes, caption_boxes, runs = [], [], []
    for index, (line, top) in enumerate(zip(copy["cover"]["headlines"], tops, strict=True)):
        title_boxes.append(draw_title(
            draw, [(line, BLUE if index == 2 else INK)], x=title_x, top=top,
            size=title_size, width=title_width, height=195 if not inner else 245,
            report=runs, weight="Ultra Compressed Black",
        ))
    validate_boxes(title_boxes)

    with Image.open(ART) as original:
        illustration = original.convert("RGBA")
        illustration = illustration.crop(illustration.getbbox())
    illustration = ImageOps.contain(illustration, art_box[2:], Image.Resampling.LANCZOS)
    art_x = art_box[0] + (art_box[2] - illustration.width) // 2
    art_y = art_box[1] + (art_box[3] - illustration.height) // 2
    canvas.paste(illustration, (art_x, art_y), illustration)
    # ImageDraw stays bound to the same RGB canvas after the artwork paste.
    for line, top in zip(copy["cover"]["caption"], caption_tops, strict=True):
        caption_boxes.append(draw_title(
            draw, [(line, INK)], x=caption_x, top=top, size=caption_size,
            width=caption_width, height=95, report=runs, weight="Semibold",
        ))
    validate_boxes(caption_boxes)
    if not inner and title_boxes[-1][3] + 28 > art_y:
        raise ValueError("Cover artwork is too close to the headline")
    if art_y + illustration.height + 28 > caption_boxes[0][1]:
        raise ValueError("Cover illustration overlaps the caption")
    return canvas, {
        "input": str(ART), "input_sha256": sha256(ART),
        "title_boxes": title_boxes, "caption_boxes": caption_boxes, "rendered_runs": runs,
        "panel": [art_x, art_y, illustration.width, illustration.height],
        "panel_kind": "original_cover_illustration", "source_crop": None,
        "bottom_bleed": False,
    }


def render_feature(variant: str, index: int, copy: dict, source: Path) -> tuple[Image.Image, dict]:
    """Place one immutable capture with a single uniform scale and bottom bleed."""
    width, height = VARIANTS[variant]["size"]
    inner = variant == "inner-landscape"
    canvas = Image.new("RGB", (width, height), BACKGROUNDS[index + 1])
    draw = ImageDraw.Draw(canvas)
    dark = index in (2, 4)
    if inner:
        draw_brand(draw, 160, 76, 70, dark=dark, blue_background=index == 0)
        x, title_width, label_top, label_size = 160, width - 320, 176, 42
        tops = (238, 430) if copy["labels"][index] else (214, 414)
        requested_sizes = ((200, 180), (185, 185), (185, 166), (185, 190), (200, 190))[index]
        panel_top, max_panel_width, corner_radius = 620, 2625, 90
    else:
        draw_brand(draw, 92, 70, 64, dark=dark, blue_background=index == 0)
        x, title_width, label_top, label_size = 92, width - 184, 166, 40
        tops = (222, 390) if copy["labels"][index] else (198, 370)
        requested_sizes = ((175, 150), (170, 170), (155, 130), (175, 170), (175, 170))[index]
        panel_top, max_panel_width, corner_radius = 548, 1278, 82

    runs, title_boxes, label_boxes = [], [], []
    label = copy["labels"][index]
    if label:
        label_boxes.append(draw_title(
            draw, [(label, BLUE)], x=x, top=label_top, size=label_size,
            width=title_width, height=50, report=runs, weight="Semibold",
        ))
    for line_index, (line_runs, top, size) in enumerate(zip(styled_lines(copy, index), tops, requested_sizes, strict=True)):
        maximum_height = panel_top - top - 30
        if line_index + 1 < len(tops):
            maximum_height = min(maximum_height, tops[line_index + 1] - top - 12)
        title_boxes.append(draw_title(
            draw, line_runs, x=x, top=top, size=size, width=title_width,
            height=maximum_height, report=runs,
        ))
    validate_boxes(title_boxes, panel_top)
    if label_boxes and label_boxes[0][3] + 12 > title_boxes[0][1]:
        raise ValueError("Feature label overlaps the headline")

    with Image.open(source) as original:
        original_size = original.size
        capture = original.convert("RGB")
    scale = max_panel_width / capture.width
    # Keep the complete recording controls visible rather than cropping the CTA.
    fit_complete_capture = index == 4
    if fit_complete_capture:
        scale = min(scale, (height - panel_top - 70) / capture.height)
    scaled_size = (round(capture.width * scale), round(capture.height * scale))
    capture = capture.resize(scaled_size, Image.Resampling.LANCZOS)
    panel_x = (width - capture.width) // 2
    visible_height = min(capture.height, height - panel_top)

    # Rounded composition mask and a subtle shadow match the original A artwork.
    # The input file, image pixels before scaling, and interface layout stay intact.
    mask = Image.new("L", scaled_size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, scaled_size[0] - 1, scaled_size[1] - 1),
        radius=min(corner_radius, scaled_size[0] // 2, scaled_size[1] // 2), fill=255,
    )
    if index in (1, 3):
        shadow = Image.new("RGBA", canvas.size)
        ImageDraw.Draw(shadow).rounded_rectangle(
            (panel_x, panel_top, panel_x + capture.width, panel_top + capture.height),
            radius=corner_radius, fill=(0, 0, 0, 18),
        )
        canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow.filter(ImageFilter.GaussianBlur(24))).convert("RGB")
    canvas.paste(capture, (panel_x, panel_top), mask)
    visible_source_height = min(original_size[1], visible_height / scale)
    return canvas, {
        "input": str(source.resolve()), "input_sha256": sha256(source),
        "input_size": list(original_size), "title_boxes": title_boxes,
        "label_boxes": label_boxes, "rendered_runs": runs,
        "panel": [panel_x, panel_top, *scaled_size],
        "visible_panel": [panel_x, panel_top, capture.width, visible_height],
        "uniform_scale": scale, "source_crop": [0, 0, original_size[0], round(visible_source_height, 3)],
        "visible_fraction": round(visible_source_height / original_size[1], 6),
        "bottom_bleed": visible_height < capture.height,
        "fit_complete_capture": fit_complete_capture,
    }


def contact_sheet(images: list[Image.Image], variant: str) -> Image.Image:
    thumb_width = 620 if variant == "inner-landscape" else 420
    thumb_height = round(images[0].height * thumb_width / images[0].width)
    gap, label_height = 18, 40
    canvas = Image.new("RGB", (thumb_width * 2 + gap * 3, (thumb_height + label_height) * 3 + gap * 4), "#E8E8E8")
    draw = ImageDraw.Draw(canvas)
    for index, image in enumerate(images):
        x = gap + index % 2 * (thumb_width + gap)
        y = gap + index // 2 * (thumb_height + label_height + gap)
        draw.text((x + 2, y + 4), f"{index + 1:02d}  {SLIDES[index]}", fill=INK, font=font("en", 24, "Semibold"))
        thumbnail = image.resize((thumb_width, thumb_height), Image.Resampling.LANCZOS)
        canvas.paste(thumbnail, (x, y + label_height))
    return canvas


def validate_inputs(source_root: Path, variants: list[str]) -> dict[str, dict[str, Path]]:
    inputs = {}
    missing = []
    if not ART.is_file():
        missing.append(str(ART))
    for variant in variants:
        folder = source_root / VARIANTS[variant]["source_folder"]
        inputs[variant] = {slide: folder / f"{slide}.png" for slide in SLIDES[1:]}
        for path in inputs[variant].values():
            if not path.is_file():
                missing.append(str(path))
    if missing:
        raise ValueError("Missing real Duo captures; no artwork was written:\n" + "\n".join(missing))
    for variant in variants:
        for path in inputs[variant].values():
            with Image.open(path) as image:
                if image.size != VARIANTS[variant]["size"]:
                    raise ValueError(f"Wrong capture dimensions: {path}: {image.size}, expected {VARIANTS[variant]['size']}")
                if all(low == high for low, high in image.convert("RGB").getextrema()):
                    raise ValueError(f"Capture contains no visible interface (possibly an inactive Duo display): {path}")
    return inputs


def generate(source_root: Path, output_root: Path, variants: list[str]) -> list[dict]:
    copy = json.loads((ROOT / "copy.json").read_text())["en"]
    inputs = validate_inputs(source_root, variants)
    # Render everything before writing, so a layout error cannot leave a partial set.
    prepared, records = {}, []
    for variant in variants:
        prepared[variant] = []
        for index, slide in enumerate(SLIDES):
            image, layout = (render_cover(variant, copy) if index == 0 else
                             render_feature(variant, index - 1, copy, inputs[variant][slide]))
            if image.mode != "RGB" or image.size != VARIANTS[variant]["size"]:
                raise ValueError(f"Invalid output format for {variant}/{slide}")
            filename = f"{index + 1:02d}-{slide}.png"
            destination = output_root / "en-US" / variant / filename
            prepared[variant].append((image, destination))
            records.append({"variant": variant, "locale": "en-US", "slide": slide,
                            "filename": filename, "size": list(image.size), "mode": image.mode,
                            "output": str(destination.resolve()), **layout})
    for variant, assets in prepared.items():
        for image, destination in assets:
            destination.parent.mkdir(parents=True, exist_ok=True)
            image.save(destination, optimize=True)
        preview = output_root / "previews" / "en-US" / f"{variant}.png"
        preview.parent.mkdir(parents=True, exist_ok=True)
        contact_sheet([image for image, _ in assets], variant).save(preview, optimize=True)
    manifest = output_root / "en-US" / "validation.json"
    if manifest.exists():
        previous = json.loads(manifest.read_text())
        records.extend(record for record in previous if record["variant"] not in variants)
    manifest.parent.mkdir(parents=True, exist_ok=True)
    manifest.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n")
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=ROOT / "source-captures" / "duo")
    parser.add_argument("--output-root", type=Path, default=ROOT / "output" / "iphone-duo")
    parser.add_argument("--variant", choices=tuple(VARIANTS), action="append")
    args = parser.parse_args()
    variants = list(dict.fromkeys(args.variant or VARIANTS))
    try:
        records = generate(args.source_root.resolve(), args.output_root.resolve(), variants)
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(f"Created {len(variants) * len(SLIDES)} RGB Duo screenshots in {args.output_root.resolve()}")
    print(f"Contact sheets: {args.output_root.resolve() / 'previews' / 'en-US'}")
    print(f"Validation: {len(records)} records")


if __name__ == "__main__":
    main()
