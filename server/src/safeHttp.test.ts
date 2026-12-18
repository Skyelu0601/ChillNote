import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import {
  assertSafePublicURL,
  assertSafeYouTubeURL,
  readNodeStreamTextWithLimit,
  readResponseBufferWithLimit,
  readResponseTextWithLimit,
  ResponseTooLargeError
} from "./safeHttp.js";
import { parseYouTubeAtomFeed } from "./podcast.js";

test("assertSafePublicURL blocks private, metadata, loopback, credentialed and non-http URLs", () => {
  const blocked = [
    "http://169.254.169.254/latest/meta-data/",
    "http://127.0.0.1:3000/health",
    "http://localhost/admin",
    "http://[::1]/secret",
    "http://[::ffff:169.254.169.254]/latest/meta-data/",
    "http://10.0.0.5/internal",
    "http://172.16.0.10/internal",
    "http://192.168.1.1/",
    "http://2130706433/",
    "http://service.internal/api",
    "file:///etc/passwd",
    "https://user:pass@example.com/private"
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafePublicURL(url), `expected blocked URL: ${url}`);
  }

  assert.equal(assertSafePublicURL("https://example.com/article?a=1").hostname, "example.com");
});

test("assertSafeYouTubeURL allows official YouTube hosts and rejects impostor domains", () => {
  assert.equal(assertSafeYouTubeURL("https://www.youtube.com/feeds/videos.xml?channel_id=UC123").hostname, "www.youtube.com");
  assert.equal(assertSafeYouTubeURL("https://youtu.be/dQw4w9WgXcQ").hostname, "youtu.be");

  for (const url of [
    "https://notyoutube.com/feeds/videos.xml",
    "https://youtube.com.evil.example/feed.xml",
    "http://169.254.169.254/feeds/videos.xml"
  ]) {
    assert.throws(() => assertSafeYouTubeURL(url), `expected rejected YouTube URL: ${url}`);
  }
});

test("parseYouTubeAtomFeed sanitizes unsafe entry and channel links", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
    <yt:channelId>UC_TEST_123</yt:channelId>
    <title>Test Channel</title>
    <link rel="alternate" href="http://169.254.169.254/latest/meta-data/"/>
    <entry>
      <yt:videoId>abc123XYZ</yt:videoId>
      <title>Demo Video</title>
      <link rel="alternate" href="http://127.0.0.1:8080/internal"/>
      <published>2026-12-15T00:00:00Z</published>
    </entry>
  </feed>`;
  const parsed = parseYouTubeAtomFeed(xml);
  assert.equal(parsed.link, undefined);
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].link, "https://www.youtube.com/watch?v=abc123XYZ");
});

test("readResponseBufferWithLimit rejects oversized streamed responses", async () => {
  const small = new Response(Buffer.from("hello world"));
  const buf = await readResponseBufferWithLimit(small, 64);
  assert.equal(buf.toString("utf8"), "hello world");

  const oversized = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(60));
      controller.enqueue(new Uint8Array(60));
      controller.close();
    }
  }));
  await assert.rejects(() => readResponseBufferWithLimit(oversized, 100), ResponseTooLargeError);
});

test("readResponseTextWithLimit enforces cap and supports graceful truncation and stopMarker", async () => {
  const big = new Response("a".repeat(200));
  await assert.rejects(() => readResponseTextWithLimit(big, 100, { throwOnExceed: true }), ResponseTooLargeError);

  const trunc = new Response("a".repeat(200));
  const clipped = await readResponseTextWithLimit(trunc, 100, { throwOnExceed: false });
  assert.equal(clipped.length, 100);

  const html = new Response("<html><head><title>Hi</title></head><body>" + "x".repeat(5000) + "</body></html>");
  const head = await readResponseTextWithLimit(html, 64 * 1024, { stopMarker: "</head>", throwOnExceed: false });
  assert.ok(head.includes("<title>Hi</title>"));
});

test("readNodeStreamTextWithLimit stops at stopMarker or byte limit on Node Readable streams", async () => {
  const stream = Readable.from([
    Buffer.from("<html><head><meta property=\"og:title\" content=\"Demo\"/></head>"),
    Buffer.from("<body>" + "z".repeat(200_000) + "</body>")
  ]);
  const head = await readNodeStreamTextWithLimit(stream, 64 * 1024, { stopMarker: "</head>", throwOnExceed: false });
  assert.ok(head.includes("Demo"));
  assert.ok(head.length < 1024);

  const huge = Readable.from([Buffer.from("a".repeat(500)), Buffer.from("b".repeat(500))]);
  const bounded = await readNodeStreamTextWithLimit(huge, 128, { throwOnExceed: false });
  assert.equal(bounded.length, 128);
});
