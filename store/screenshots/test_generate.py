import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw
from generate import COPY, LOCALES, fitted_font, sources
from validate import validate
from render_layout import styled_lines, draw_runs, uniform_size, font


class ScreenshotChecks(unittest.TestCase):
    def test_colour_runs_preserve_words_and_punctuation(self):
        copy = json.loads(COPY.read_text())
        self.assertEqual(styled_lines(copy["en"], 3)[1], [("next", "#2F80FF"), (" idea", "#080909"), (".", "#2F80FF")])
        self.assertEqual(styled_lines(copy["en"], 4)[1], [("Set. ", "#FFFFFF"), ("Record.", "#2F80FF")])
        for language, content in copy.items():
            with self.subTest(language=language):
                for line in styled_lines(content, 0):
                    self.assertTrue(all(color == "#FFFFFF" for _, color in line[:-1]))
                    if line[-1][0] in (".", "。"):
                        self.assertEqual(line[-1][1], "#E6FF4A")
                for index in (3, 4):
                    styled = styled_lines(content, index)
                    self.assertEqual(["".join(text for text, _ in line) for line in styled], content["headlines"][index])
                    self.assertIn("#2F80FF", {color for line in styled for _, color in line})

    def test_cjk_tracking_preserves_coloured_runs(self):
        draw = ImageDraw.Draw(Image.new("RGB", (600, 200)))
        for language, text in (("zh-Hans", "下一个选题"), ("zh-Hant", "下一個題材"), ("ja", "次のアイデア"), ("ko", "다음 아이디어")):
            report = []
            runs = [(text[:2], "#2F80FF"), (text[2:], "#080909")]
            box = draw_runs(draw, runs, language, 20, 20, 72, 500, 100, report)
            self.assertEqual([(item["text"], item["color"]) for item in report], runs)
            self.assertTrue(all(item["tracking"] > 0 for item in report))
            self.assertGreater(report[1]["box"][0], report[0]["box"][2])
            self.assertLessEqual(box[2], 520)

    def test_cjk_lines_share_a_size_even_when_lengths_differ(self):
        copy = json.loads(COPY.read_text())
        for language in ("zh-Hans", "zh-Hant", "ja", "ko"):
            for index in range(5):
                lines = styled_lines(copy[language], index)
                size = uniform_size(lines, language, 160, 950)
                draw = ImageDraw.Draw(Image.new("RGB", (1000, 500)))
                report = []
                for line, top in zip(lines, (0, 220), strict=True):
                    draw_runs(draw, line, language, 0, top, size, 950, 200, report)
                self.assertEqual({item["font_size"] for item in report}, {size})

    def test_cjk_headlines_use_heavy_and_captions_keep_original_font(self):
        for language in ("zh-Hans", "zh-Hant", "ja", "ko"):
            self.assertIn("Heavy", " ".join(font(language, 100).getname()))
            self.assertNotIn("Source Han", " ".join(font(language, 100, "Semibold").getname()))

    def test_chinese_and_japanese_have_no_full_stops(self):
        copy = json.loads(COPY.read_text())
        for language in ("zh-Hans", "zh-Hant", "ja"):
            content = copy[language]
            text = "".join(sum(content["headlines"], []) + content["cover"]["headlines"] + content["cover"]["caption"])
            self.assertNotIn("。", text)
            self.assertNotIn(".", text)

    def test_every_language_fits_long_headlines(self):
        copy = json.loads(COPY.read_text())
        self.assertEqual(set(copy), set(LOCALES["ios"]))
        draw = ImageDraw.Draw(Image.new("RGB", (1080, 1920)))
        for language, content in copy.items():
            for lines in content["headlines"]:
                with self.subTest(language=language, lines=lines):
                    face, gap = fitted_font(draw, lines, language, 960, 320, 146)
                    self.assertLessEqual(gap * len(lines), 320)
                    self.assertTrue(all(draw.textbbox((0, 0), line, font=face)[2] <= 960 for line in lines))

    def test_android_requires_its_real_chat_screenshot(self):
        with tempfile.TemporaryDirectory() as temporary:
            with patch("generate.STORE", Path(temporary)):
                with self.assertRaisesRegex(ValueError, "--android-chat"):
                    sources("android", None)

    def test_validator_rejects_incomplete_manifest(self):
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary)
            report = output / "previews/ios/validation.json"
            report.parent.mkdir(parents=True)
            report.write_text("[]")
            with self.assertRaisesRegex(ValueError, "Incomplete manifest"):
                validate(output, ["ios"])


if __name__ == "__main__":
    unittest.main()
