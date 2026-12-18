"""Approved six-slide artwork: exact colour runs and real platform UI."""
from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter

ROOT = Path(__file__).resolve().parent
FORMATS = {"ios": (1290, 2796), "android": (1080, 1920)}
ART = ROOT / "assets/cover-folder.png"
CJK_FONTS = {
    "zh-Hans": "SourceHanSansSC-Heavy.otf", "zh-Hant": "SourceHanSansTC-Heavy.otf",
    "ja": "SourceHanSans-Heavy.otf", "ko": "SourceHanSansK-Heavy.otf",
}
BLUE, INK, WHITE, LIME, CORAL = "#2F80FF", "#080909", "#FFFFFF", "#E6FF4A", "#FFD8CA"


def font(language, size, weight="Condensed Black"):
    base = Path("/System/Library/Fonts")
    if language in CJK_FONTS and weight != "Semibold":
        return ImageFont.truetype(str(ROOT / "assets/fonts" / CJK_FONTS[language]), size)
    if language.startswith("zh"):
        return ImageFont.truetype(str(base / "Hiragino Sans GB.ttc"), size, index=2)
    if language == "ja":
        return ImageFont.truetype(str(base / "ヒラギノ角ゴシック W7.ttc"), size)
    if language == "ko":
        return ImageFont.truetype(str(base / "AppleSDGothicNeo.ttc"), size, index=14)
    face = ImageFont.truetype(str(base / "SFNS.ttf"), size)
    face.set_variation_by_name(weight)
    return face


def styled_lines(copy, index):
    """Colour semantic words and final punctuation individually, never whole lines by accident."""
    result = []
    for line_index, line in enumerate(copy["headlines"][index]):
        default = WHITE if index in (0, 2, 4) else INK
        accents = {}
        if index in (3, 4):
            word = copy["accents"]["chillo" if index == 3 else "record"]
            start = line.find(word)
            if start >= 0:
                accents.update({position: BLUE for position in range(start, start + len(word))})
        if line[-1:] in (".", "。"):
            if index == 0:
                accents[len(line) - 1] = LIME
            elif index in (1, 2, 3) and line_index == len(copy["headlines"][index]) - 1:
                accents[len(line) - 1] = BLUE
        runs = []
        for position, character in enumerate(line):
            color = accents.get(position, default)
            if runs and runs[-1][1] == color:
                runs[-1] = (runs[-1][0] + character, color)
            else:
                runs.append((character, color))
        result.append(runs)
    return result


def is_cjk(language):
    return language.startswith("zh") or language in ("ja", "ko")


# CJK glyphs occupy more vertical space than the condensed Latin capitals.
CJK_TITLE_SIZES = ((52, 52), (52, 52), (46, 46), (52, 52), (52, 52))


def draw_runs(draw, runs, language, x, top, requested_size, max_width, max_height, report, weight="Condensed Black"):
    text = "".join(text for text, _ in runs)
    sample = "国" if language.startswith("zh") else "あ" if language == "ja" else "가" if language == "ko" else "H"
    tracked = is_cjk(language)
    for size in range(round(requested_size), 39, -1):
        face = font(language, size, weight)
        tracking = size * (0.025 if weight != "Semibold" else 0.012) if tracked else 0
        baseline = top - face.getbbox(sample, anchor="ls")[1]
        if tracked:
            cursor, glyph_boxes = x, []
            for character in text:
                glyph_boxes.append(draw.textbbox((cursor, baseline), character, font=face, anchor="ls"))
                cursor += draw.textlength(character, font=face) + tracking
            box = (min(b[0] for b in glyph_boxes), min(b[1] for b in glyph_boxes),
                   max(b[2] for b in glyph_boxes), max(b[3] for b in glyph_boxes))
            text_width = cursor - x - tracking
        else:
            box = draw.textbbox((x, baseline), text, font=face, anchor="ls")
            text_width = draw.textlength(text, font=face)
        if text_width <= max_width and box[3] <= top + max_height:
            break
    else:
        raise ValueError(f"Text cannot fit: {language}: {text}")
    for text, color in runs:
        if tracked:
            glyph_boxes = []
            for character in text:
                draw.text((x, baseline), character, font=face, fill=color, anchor="ls")
                glyph_boxes.append(draw.textbbox((x, baseline), character, font=face, anchor="ls"))
                x += draw.textlength(character, font=face) + tracking
            span_box = (min(b[0] for b in glyph_boxes), min(b[1] for b in glyph_boxes),
                        max(b[2] for b in glyph_boxes), max(b[3] for b in glyph_boxes))
        else:
            draw.text((x, baseline), text, font=face, fill=color, anchor="ls")
            span_box = draw.textbbox((x, baseline), text, font=face, anchor="ls")
            x += draw.textlength(text, font=face)
        report.append({"text": text, "color": color, "box": list(span_box), "font_size": size,
                       "tracking": tracking})
    return box


def uniform_size(lines, language, requested_size, max_width, weight="Condensed Black", max_heights=None):
    """Fit the longest line once so all CJK lines keep exactly the same font size."""
    measure = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    sizes = []
    for index, line in enumerate(lines):
        report = []
        max_height = max_heights[index] if max_heights is not None else 10000
        draw_runs(measure, line, language, 0, 0, requested_size, max_width, max_height, report, weight)
        sizes.append(report[0]["font_size"])
    return min(sizes)


def brand(draw, config, sx, sy):
    face = ImageFont.truetype("/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf", round(config["size"] * sx))
    x, y = config["x"] * sx, config["y"] * sy
    for text, color in [("Chill", config["chill"]), ("Script", config["script"])]:
        draw.text((x, y), text, font=face, fill=color, anchor="lt")
        x += draw.textlength(text, font=face)


def render(platform, language, index, copy, source):
    width, height = FORMATS[platform]
    spec = json.loads((ROOT / "a-reference-layout.json").read_text())["panels"][index]
    sx, sy = width / 380, height / 828
    canvas = Image.new("RGB", (width, height), spec["background"])
    draw = ImageDraw.Draw(canvas)
    brand(draw, spec["brand"], sx, sy)
    runs, boxes = [], []
    if "label" in spec:
        label = spec["label"]
        draw_runs(draw, [(copy["labels"][index], BLUE)], language, label["x"] * sx, label["y"] * sy,
                  label["size"] * sx, width - (label["x"] + 18) * sx, 22 * sy, runs, weight="Semibold")
    lines = styled_lines(copy, index)
    tops = [line["y"] for line in spec["lines"]]
    if is_cjk(language):
        tops[1] = {1: 160, 2: 130}.get(index, tops[1])
    common_size = uniform_size(lines, language, CJK_TITLE_SIZES[index][0] * sy,
                               min(width - (line["x"] + 16) * sx for line in spec["lines"]),
                               max_heights=[(spec["screen"]["y"] - top - 7) * sy for top in tops]) if is_cjk(language) else None
    for line_index, (line_spec, line) in enumerate(zip(spec["lines"], lines, strict=True)):
        top = tops[line_index]
        boxes.append(draw_runs(draw, line, language, line_spec["x"] * sx, top * sy,
                               common_size if common_size is not None else line_spec["size"] * sy, width - (line_spec["x"] + 16) * sx,
                               (spec["screen"]["y"] - top - 7) * sy, runs))
    screen = spec["screen"]
    x, y = round(screen["x"] * sx), round(screen["y"] * sy)
    panel_width = round(screen["width"] * sx)
    with Image.open(source) as original:
        screenshot = original.convert("RGB")
    original_width, original_height = screenshot.size
    crop_top, crop_bottom = 0, original_height
    if index == 2:
        crop_top = 185 if platform == "ios" else 540
        crop_bottom = 2440 if platform == "ios" else 2280
    elif index == 4:
        crop_top = 140 if platform == "ios" else 560
        crop_bottom = 2350 if platform == "ios" else 2100
    elif platform == "android":
        crop_top, crop_bottom = 100, original_height - 45
    screenshot = screenshot.crop((0, crop_top, original_width, crop_bottom))
    scale = panel_width / screenshot.width
    if index == 4:
        scale = min(scale, (height - y - 20 * sy) / screenshot.height)
    screenshot = screenshot.resize((round(screenshot.width * scale), round(screenshot.height * scale)), Image.Resampling.LANCZOS)
    x = (width - screenshot.width) // 2 if index == 4 else x
    full_scaled_height = screenshot.height
    screenshot = screenshot.crop((0, 0, screenshot.width, min(screenshot.height, height - y)))
    mask = Image.new("L", screenshot.size)
    # Mask before clipping to retain the intentional bottom bleed on long pages.
    full_mask = Image.new("L", (screenshot.width, full_scaled_height))
    ImageDraw.Draw(full_mask).rounded_rectangle((0, 0, screenshot.width - 1, full_scaled_height - 1),
                                               radius=round(screen["radius"] * sx), fill=255)
    mask = full_mask.crop((0, 0, screenshot.width, screenshot.height))
    if index in (1, 3):
        shadow = Image.new("RGBA", canvas.size)
        ImageDraw.Draw(shadow).rounded_rectangle((x, y, x + screenshot.width, y + full_scaled_height),
                                                  radius=round(screen["radius"] * sx), fill=(0, 0, 0, 18))
        canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow.filter(ImageFilter.GaussianBlur(12 * sx))).convert("RGB")
    canvas.paste(screenshot, (x, y), mask)
    return canvas, {"title_boxes": [list(box) for box in boxes], "rendered_runs": runs,
                    "source_crop": [0, crop_top, original_width, crop_bottom],
                    "panel": [x, y, screenshot.width, screenshot.height],
                    "bottom_bleed": full_scaled_height > screenshot.height}


def render_cover(platform, language, copy):
    width, height = FORMATS[platform]
    sx, sy = width / 380, height / 828
    canvas = Image.new("RGB", (width, height), CORAL)
    draw = ImageDraw.Draw(canvas)
    brand(draw, {"x": 30, "y": 48, "size": 34, "chill": INK, "script": INK}, sx, sy)
    runs, boxes = [], []
    cover_sizes = (98, 98, 86)
    if is_cjk(language) or language == "de":
        common_size = uniform_size([[(line, INK)] for line in copy["cover"]["headlines"]], language,
                                   (72 if is_cjk(language) else 82) * sy, width - 56 * sx,
                                   weight="Ultra Compressed Black")
        cover_sizes = (common_size / sy,) * 3
    for index, (line, top, size) in enumerate(zip(copy["cover"]["headlines"], (118, 212, 306), cover_sizes, strict=True)):
        boxes.append(draw_runs(draw, [(line, BLUE if index == 2 else INK)], language, 30 * sx, top * sy,
                               size * sy, width - 56 * sx, (414 - top) * sy if index == 2 else 92 * sy, runs,
                               weight="Ultra Compressed Black"))
    with Image.open(ART) as original:
        illustration = original.convert("RGBA")
        illustration = illustration.crop(illustration.getbbox())
    illustration = ImageOps.contain(illustration, (round(330 * sx), round(284 * sy)), Image.Resampling.LANCZOS)
    x, y = (width - illustration.width) // 2, round(416 * sy)
    canvas.paste(illustration, (x, y), illustration)
    draw = ImageDraw.Draw(canvas)
    captions = []
    caption_tops = (721, 763) if is_cjk(language) else (721, 754)
    caption_size = uniform_size([[(line, INK)] for line in copy["cover"]["caption"]], language,
                                28 * sy, width - 56 * sx, weight="Semibold") if is_cjk(language) else 28 * sy
    for line, top in zip(copy["cover"]["caption"], caption_tops, strict=True):
        captions.append(list(draw_runs(draw, [(line, INK)], language, 30 * sx, top * sy, caption_size,
                                      width - 56 * sx, 36 * sy, runs, weight="Semibold")))
    return canvas, {"title_boxes": [list(box) for box in boxes], "caption_boxes": captions,
                    "rendered_runs": runs, "panel": [x, y, illustration.width, illustration.height],
                    "source_crop": None, "bottom_bleed": False}
