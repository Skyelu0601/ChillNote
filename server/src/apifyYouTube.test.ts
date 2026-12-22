import assert from "node:assert/strict";
import test from "node:test";
import { Response } from "node-fetch";
import {
  fetchYouTubeSubtitlesWithApify,
  parseApifyYouTubeDataset
} from "./apifyYouTube.js";

test("parseApifyYouTubeDataset prefers matching source language plaintext subtitles", () => {
  const result = parseApifyYouTubeDataset([{
    id: "Ix-Z0ggU5ak",
    title: "Cómo crear mejores videos",
    url: "https://www.youtube.com/watch?v=Ix-Z0ggU5ak",
    channelName: "Creator ES",
    channelUsername: "@creatores",
    duration: "00:02:15",
    subtitles: [
      { language: "en", type: "auto_generated", plaintext: "Auto translated English text" },
      { language: "es", type: "user_generated", plaintext: "Hola a todos, hoy vamos a ver tres trucos." }
    ]
  }], ["es"]);

  assert.deepEqual(result, {
    text: "Hola a todos, hoy vamos a ver tres trucos.",
    language: "es",
    mimeType: "text/plain",
    metadata: {
      resolvedURL: "https://www.youtube.com/watch?v=Ix-Z0ggU5ak",
      videoID: "Ix-Z0ggU5ak",
      title: "Cómo crear mejores videos",
      authorName: "Creator ES",
      authorUniqueID: "creatores",
      durationSec: 135
    }
  });
});

test("parseApifyYouTubeDataset parses SRT tracks and cue segment arrays", () => {
  const fromSrt = parseApifyYouTubeDataset([{
    id: "srt123",
    title: "SRT Demo",
    subtitles: [{
      language: "en",
      srt: [
        "1",
        "00:00:00,000 --> 00:00:02,000",
        "First line &amp; hello",
        "",
        "2",
        "00:00:02,000 --> 00:00:04,000",
        "First line &amp; hello",
        "",
        "3",
        "00:00:04,000 --> 00:00:06,000",
        "Second line here."
      ].join("\n")
    }]
  }]);
  assert.equal(fromSrt.text, "First line & hello Second line here.");

  const fromSegments = parseApifyYouTubeDataset([{
    id: "seg123",
    subtitles: [
      { start: "00:00:00,000", dur: "00:00:02,000", text: "Hello world" },
      { start: "00:00:02,000", dur: "00:00:02,000", text: "Hello world" },
      { start: "00:00:04,000", dur: "00:00:02,000", text: "Welcome back." }
    ]
  }]);
  assert.equal(fromSegments.text, "Hello world Welcome back.");
});

test("parseApifyYouTubeDataset rejects empty, error, or subtitle-less results", () => {
  assert.throws(() => parseApifyYouTubeDataset([]), /no YouTube result/i);
  assert.throws(
    () => parseApifyYouTubeDataset([{ error: "private_video", errorMessage: "Video is private" }]),
    /private_video/i
  );
  assert.throws(
    () => parseApifyYouTubeDataset([{ id: "nosubs", title: "Music only", subtitles: [] }]),
    /did not include subtitles/i
  );
  assert.throws(
    () => parseApifyYouTubeDataset([{
      id: "nosubs-with-desc",
      title: "Music only",
      text: "Follow me on Instagram and check out my links below!",
      subtitles: []
    }]),
    /did not include subtitles/i
  );
});

test("parseApifyYouTubeDataset does not pick alphabetically first Arabic track for English videos", () => {
  const result = parseApifyYouTubeDataset([{
    id: "PHSsdHu2Er0",
    title: "I RACED USAIN BOLT!",
    url: "https://www.youtube.com/watch?v=PHSsdHu2Er0",
    channelName: "IShowSpeed",
    subtitles: [
      { language: "ar", type: "user_generated", plaintext: "لم يعد أي شيء مهماً في تلك اللحظة" },
      { language: "de", type: "user_generated", plaintext: "Nichts anderes war in diesem Moment wichtig" },
      { language: "en", type: "user_generated", plaintext: "Nothing else mattered in that moment." }
    ]
  }], []);

  assert.equal(result.language, "en");
  assert.equal(result.text, "Nothing else mattered in that moment.");
});

test("parseApifyYouTubeDataset uses single auto_generated language or -orig to identify spoken language", () => {
  const result = parseApifyYouTubeDataset([{
    id: "vid-es",
    title: "12345",
    subtitles: [
      { language: "ar", type: "user_generated", plaintext: "ترجمة عربية" },
      { language: "en", type: "user_generated", plaintext: "English translation" },
      { language: "es", type: "user_generated", plaintext: "Texto original en español." },
      { language: "es", type: "auto_generated", plaintext: "texto auto en espanol" }
    ]
  }], []);

  assert.equal(result.language, "es");
  assert.equal(result.text, "Texto original en español.");
});

test("fetchYouTubeSubtitlesWithApify runs actor, waits, returns subtitles, and cleans up resources", async () => {
  const calls: Array<{ url: string; method: string }> = [];

  const mockFetch = async (url: string, init?: any) => {
    const method = init?.method || "GET";
    calls.push({ url, method });

    if (url.includes("/acts/streamers~youtube-scraper/runs") && method === "POST") {
      assert.ok(url.includes("maxTotalChargeUsd=0.05"));
      const parsedBody = JSON.parse(init.body);
      assert.deepEqual(parsedBody.startUrls, [{ url: "https://www.youtube.com/watch?v=Ix-Z0ggU5ak" }]);
      assert.equal(parsedBody.downloadSubtitles, true);
      assert.equal(parsedBody.subtitlesLanguage, "any");
      return new Response(JSON.stringify({
        data: {
          id: "run-yt-1",
          status: "RUNNING",
          defaultDatasetId: "ds-yt-1",
          defaultKeyValueStoreId: "kv-yt-1",
          defaultRequestQueueId: "rq-yt-1"
        }
      }), { status: 201 });
    }
    if (url.includes("/actor-runs/run-yt-1?waitForFinish=")) {
      return new Response(JSON.stringify({
        data: {
          id: "run-yt-1",
          status: "SUCCEEDED",
          defaultDatasetId: "ds-yt-1",
          defaultKeyValueStoreId: "kv-yt-1",
          defaultRequestQueueId: "rq-yt-1"
        }
      }), { status: 200 });
    }
    if (url.includes("/datasets/ds-yt-1/items")) {
      return new Response(JSON.stringify([{
        id: "Ix-Z0ggU5ak",
        title: "Creator breakdown",
        channelName: "Channel Name",
        duration: "01:05",
        subtitles: [{ language: "en", type: "auto_generated", plaintext: "Here is the key insight from this video." }]
      }]), { status: 200 });
    }
    if (method === "DELETE") {
      return new Response("", { status: 204 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const result = await fetchYouTubeSubtitlesWithApify(
    "https://www.youtube.com/watch?v=Ix-Z0ggU5ak",
    {
      token: "apify_token_test",
      actorID: "streamers~youtube-scraper",
      timeoutMs: 30_000,
      maxTotalChargeUSD: 0.05
    },
    mockFetch as any
  );

  assert.equal(result.text, "Here is the key insight from this video.");
  assert.equal(result.metadata.durationSec, 65);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/datasets/ds-yt-1")), true);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/key-value-stores/kv-yt-1")), true);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/request-queues/rq-yt-1")), true);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/actor-runs/run-yt-1")), true);
});
