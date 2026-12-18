#!/usr/bin/env python3
"""Create only an English reference-alignment contact sheet, never upload assets."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from generate import ROOT, sources, SLIDES


def display_font(size):
    face = ImageFont.truetype("/System/Library/Fonts/SFNS.ttf", size)
    face.set_variation_by_name("Condensed Black")
    return face


def render_preview():
    spec = json.loads((ROOT / "a-reference-layout.json").read_text())
    version = spec.get("preview_version", "v1")
    scale = 3
    w, h = (value * scale for value in spec["canvas"])
    sheet = Image.new("RGB", (w * 5 + 8 * scale * 4, h), "#FFFFFF")
    real_sheet = sheet.copy()
    reference_path = ROOT.parent / "app-store/screenshot/design-concepts/2026-10-02/a-swiss-blue.png"
    with Image.open(reference_path) as original_reference:
        reference_image = original_reference.convert("RGB")
    paths = sources("ios", None)
    report = []
    for index, config in enumerate(spec["panels"]):
        canvas = Image.new("RGB", (w, h), config["background"])
        draw = ImageDraw.Draw(canvas)
        brand = config["brand"]
        face = ImageFont.truetype("/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf", brand["size"] * scale)
        x, y = brand["x"] * scale, brand["y"] * scale
        for text, color in [("Chill", brand["chill"]), ("Script", brand["script"])]:
            draw.text((x, y), text, font=face, fill=color, anchor="lt")
            x += draw.textlength(text, font=face)
        if "label" in config:
            label = config["label"]
            face = ImageFont.truetype("/System/Library/Fonts/SFNS.ttf", label["size"] * scale)
            face.set_variation_by_name("Semibold")
            draw.text((label["x"] * scale, label["y"] * scale), label["text"], font=face,
                      fill=label["color"], anchor="lt")
        for line in config["lines"]:
            face = display_font(line["size"] * scale)
            x, y = line["x"] * scale, line["y"] * scale
            # Use a common baseline so a separately coloured period stays aligned.
            reference = face.getbbox("H", anchor="ls")
            baseline = y - reference[1]
            for text, color in line["spans"]:
                draw.text((x, baseline), text, font=face, fill=color, anchor="ls")
                box = draw.textbbox((x, baseline), text, font=face, anchor="ls")
                if box[2] > w - 6 * scale:
                    raise ValueError(f"Headline outside panel {index + 1}: {text}")
                report.append({"panel": index + 1, "text": text, "color": color, "box": list(box)})
                x += draw.textlength(text, font=face)
        screen = config["screen"]
        header_canvas = canvas.copy()
        with Image.open(paths[SLIDES[index]]) as original:
            screenshot = original.convert("RGB")
        target_width = screen["width"] * scale
        target_height = round(screenshot.height * target_width / screenshot.width)
        screenshot = screenshot.resize((target_width, target_height), Image.Resampling.LANCZOS)
        x, y = screen["x"] * scale, screen["y"] * scale
        # Let the screen extend beyond the canvas, as in the selected A reference.
        mask = Image.new("L", screenshot.size)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, screenshot.width - 1, screenshot.height - 1),
                                               radius=screen["radius"] * scale, fill=255)
        if index in (1, 3):
            shadow = Image.new("RGBA", (w, h))
            ImageDraw.Draw(shadow).rounded_rectangle((x, y, x + target_width, y + target_height),
                                                     radius=screen["radius"] * scale, fill=(0, 0, 0, 20))
            shadow = shadow.filter(ImageFilter.GaussianBlur(12 * scale))
            canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow).convert("RGB")
        canvas.paste(screenshot, (x, y), mask)
        real_sheet.paste(canvas, (index * (w + 8 * scale), 0))
        # The concept proof retains the selected reference UI, clearly separate
        # from the real-screen proof. It is never used as upload-ready artwork.
        ref_left, ref_right = [(0, 380), (380, 760), (761, 1140),
                               (1141, 1521), (1521, 1899)][index]
        reference_panel = reference_image.crop((ref_left, 0, ref_right, reference_image.height))
        reference_panel = reference_panel.resize((w, h), Image.Resampling.LANCZOS)
        header_canvas.paste(reference_panel.crop((0, y, w, h)), (0, y))
        sheet.paste(header_canvas, (index * (w + 8 * scale), 0))
    output = ROOT / "design-review"
    output.mkdir(parents=True, exist_ok=True)
    sheet.save(output / f"a-aligned-brand-{version}.png")
    real_sheet.save(output / f"a-real-ui-review-{version}.png")
    (output / f"a-aligned-brand-{version}-colors.json").write_text(json.dumps(report, indent=2) + "\n")
    # Comparison contains only the selected reference and this English preview.
    with Image.open(reference_path) as reference:
        thumb_reference = reference.convert("RGB").resize((1900, 828), Image.Resampling.LANCZOS)
    thumb_preview = sheet.resize((1900, 814), Image.Resampling.LANCZOS)
    comparison = Image.new("RGB", (1900, 828 + 814 + 84), "#EAEAEA")
    draw = ImageDraw.Draw(comparison)
    label_font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 22)
    draw.text((14, 8), "ORIGINAL A", font=label_font, fill="black")
    comparison.paste(thumb_reference, (0, 34))
    draw.text((14, 874), "ALIGNED PREVIEW / REFERENCE UI", font=label_font, fill="black")
    comparison.paste(thumb_preview, (0, 912))
    comparison.save(output / f"a-reference-comparison-{version}.jpg", quality=94)
    print(output / f"a-aligned-brand-{version}.png")


if __name__ == "__main__":
    render_preview()
