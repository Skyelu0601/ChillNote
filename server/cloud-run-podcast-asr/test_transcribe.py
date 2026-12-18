import unittest

from transcribe import (
    SimpleSegment,
    build_initial_prompt,
    format_transcript_segments,
    join_paragraph_parts,
    parse_gcs_uri,
)


class TranscribeHelpersTest(unittest.TestCase):
    def test_parse_gcs_uri(self):
        self.assertEqual(parse_gcs_uri("gs://my-bucket/inputs/a.mp3"), ("my-bucket", "inputs/a.mp3"))
        with self.assertRaises(ValueError):
            parse_gcs_uri("https://example.com/a.mp3")
        with self.assertRaises(ValueError):
            parse_gcs_uri("gs://my-bucket/")

    def test_build_initial_prompt(self):
        self.assertIsNone(build_initial_prompt("", ""))
        en = build_initial_prompt("Deep Work", "Cal Newport")
        self.assertIn("Podcast: Deep Work.", en)
        self.assertIn("Host: Cal Newport.", en)
        zh = build_initial_prompt("播客第一期", "张三")
        self.assertIn("规范标点", zh)
        self.assertIn("播客第一期", zh)

    def test_join_paragraph_parts_mixed_cjk_and_english(self):
        self.assertEqual(
            join_paragraph_parts(["今天我们聊", "AI", "Agents", "的未来。"], language="zh"),
            "今天我们聊AI Agents的未来。",
        )
        self.assertEqual(
            join_paragraph_parts(["Hello world.", "How are you?"], language="en"),
            "Hello world. How are you?",
        )

    def test_format_transcript_segments_breaks_on_pauses_and_suppresses_loops(self):
        segments = [
            SimpleSegment(0.0, 2.0, "Welcome back to the podcast."),
            SimpleSegment(2.2, 5.0, "Today we are talking about long audio transcription."),
            SimpleSegment(7.5, 10.0, "First, let's look at cost."),
            # Hallucination loop during music/silence should collapse to a single line.
            SimpleSegment(10.1, 11.0, "Thank you."),
            SimpleSegment(11.1, 12.0, "Thank you."),
            SimpleSegment(12.1, 13.0, "Thank you."),
            SimpleSegment(13.1, 14.0, "Thank you."),
            SimpleSegment(16.0, 19.0, "Now back to the episode."),
        ]
        formatted = format_transcript_segments(segments, language="en")
        lines = formatted.split("\n")
        self.assertEqual(len(lines), 3)
        self.assertEqual(lines[0], "Welcome back to the podcast. Today we are talking about long audio transcription.")
        self.assertEqual(lines[1], "First, let's look at cost. Thank you. Thank you.")
        self.assertEqual(lines[2], "Now back to the episode.")

    def test_strips_known_whisper_outro_hallucinations(self):
        segments = [
            SimpleSegment(0.0, 2.0, "感谢收听今天的节目。"),
            SimpleSegment(2.1, 4.0, "请不吝点赞 订阅 转发 打赏支持明镜与点点栏目"),
        ]
        self.assertEqual(format_transcript_segments(segments, language="zh"), "感谢收听今天的节目。")

    def test_breaks_unpunctuated_japanese_streams_into_readable_paragraphs(self):
        chunk = "今日は思想シリーズの第2弾としてカールシュミットとレオシュトラウスについて話します"
        segments = [
            SimpleSegment(i * 4.0, i * 4.0 + 3.9, f"{chunk}{i}")
            for i in range(20)
        ]
        formatted = format_transcript_segments(segments, language="ja")
        paragraphs = formatted.split("\n")
        self.assertGreaterEqual(len(paragraphs), 2)
        self.assertTrue(all(len(p) <= 460 for p in paragraphs))


if __name__ == "__main__":
    unittest.main()
