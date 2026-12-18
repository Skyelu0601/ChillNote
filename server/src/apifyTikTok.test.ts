import assert from "node:assert/strict";
import test from "node:test";
import { Response } from "node-fetch";
import {
  fetchTikTokMediaWithApify,
  isTrustedApifyTikTokMediaURL,
  makeApifyTikTokRequestHeaders,
  parseApifyTikTokDataset,
  shouldSendApifyTikTokAuthorization
} from "./apifyTikTok.js";

test("parseApifyTikTokDataset extracts slideshow image URLs and creator metadata", () => {
  const result = parseApifyTikTokDataset([{
    id: "7648728865342524693",
    text: "5 habits that changed my mornings",
    webVideoUrl: "https://www.tiktok.com/@creator/photo/7648728865342524693",
    isSlideshow: true,
    authorMeta: {
      name: "creator",
      nickName: "Creator Name"
    },
    slideshowImageLinks: [
      { tiktokLink: "https://p16-sign.tiktokcdn-us.com/slide1.jpg" },
      { downloadLink: "https://api.apify.com/v2/key-value-stores/kv1/records/slide2.jpg", tiktokLink: "https://p16-sign.tiktokcdn-us.com/slide2.jpg" },
      "https://p16-sign.tiktokcdn-us.com/slide3.jpg"
    ]
  }]);

  assert.deepEqual(result, {
    kind: "images",
    videoID: "7648728865342524693",
    imageURLs: [
      "https://p16-sign.tiktokcdn-us.com/slide1.jpg",
      "https://api.apify.com/v2/key-value-stores/kv1/records/slide2.jpg",
      "https://p16-sign.tiktokcdn-us.com/slide3.jpg"
    ],
    metadata: {
      resolvedURL: "https://www.tiktok.com/@creator/photo/7648728865342524693",
      videoID: "7648728865342524693",
      title: "5 habits that changed my mornings",
      authorName: "Creator Name",
      authorUniqueID: "creator"
    }
  });
});

test("parseApifyTikTokDataset extracts video download URL when slideshow is absent", () => {
  const result = parseApifyTikTokDataset([{
    id: "7717377015371844895",
    text: "Video caption",
    mediaUrls: ["https://api.apify.com/v2/key-value-stores/store-abc/records/video.mp4"],
    videoMeta: { duration: 31 }
  }]);

  assert.equal(result.kind, "video");
  if (result.kind === "video") {
    assert.equal(result.mediaURL, "https://api.apify.com/v2/key-value-stores/store-abc/records/video.mp4");
    assert.equal(result.durationSec, 31);
  }
});

test("Apify TikTok media URL trust and authorization headers protect credentials", () => {
  const cdnURL = "https://p16-sign.tiktokcdn-us.com/slide1.jpg";
  const apifyURL = "https://api.apify.com/v2/key-value-stores/kv1/records/video.mp4";

  assert.equal(isTrustedApifyTikTokMediaURL(cdnURL), true);
  assert.equal(isTrustedApifyTikTokMediaURL(apifyURL), true);
  assert.equal(isTrustedApifyTikTokMediaURL("https://evil.example/slide1.jpg"), false);
  assert.equal(isTrustedApifyTikTokMediaURL("http://p16-sign.tiktokcdn-us.com/slide1.jpg"), false);

  assert.equal(shouldSendApifyTikTokAuthorization(apifyURL), true);
  assert.equal(shouldSendApifyTikTokAuthorization(cdnURL), false);
  assert.equal(makeApifyTikTokRequestHeaders(cdnURL, "secret").Authorization, undefined);
  assert.equal(makeApifyTikTokRequestHeaders(apifyURL, "secret").Authorization, "Bearer secret");
});

test("fetchTikTokMediaWithApify downloads slideshow images and cleans up Apify resources", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const slideBytes = Buffer.from("fake-jpg-slide");
  const slideURL = "https://p16-sign.tiktokcdn-us.com/slide1.jpg";

  const mockFetch = async (url: string, init?: any) => {
    const method = init?.method || "GET";
    calls.push({ url, method });

    if (url.includes("/acts/clockworks~tiktok-video-scraper/runs") && method === "POST") {
      const parsedBody = JSON.parse(init.body);
      assert.equal(parsedBody.shouldDownloadVideos, false);
      assert.deepEqual(parsedBody.postURLs, ["https://www.tiktok.com/@creator/photo/7648728865342524693"]);
      return new Response(JSON.stringify({
        data: {
          id: "run-tt-1",
          status: "SUCCEEDED",
          defaultDatasetId: "ds-tt-1",
          defaultKeyValueStoreId: "kv-tt-1",
          defaultRequestQueueId: "rq-tt-1"
        }
      }), { status: 201 });
    }
    if (url.includes("/datasets/ds-tt-1/items")) {
      return new Response(JSON.stringify([{
        id: "7648728865342524693",
        text: "Photo carousel caption",
        authorMeta: { name: "creator", nickName: "Creator" },
        slideshowImageLinks: [{ tiktokLink: slideURL }]
      }]), { status: 200 });
    }
    if (url === slideURL) {
      return new Response(slideBytes, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    if (method === "DELETE") {
      return new Response("", { status: 204 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const result = await fetchTikTokMediaWithApify(
    "https://www.tiktok.com/@creator/photo/7648728865342524693",
    {
      token: "apify_test",
      actorID: "clockworks~tiktok-video-scraper",
      timeoutMs: 30_000,
      maxBytes: 10 * 1024 * 1024,
      maxTotalChargeUSD: 0.05
    },
    "slideshow",
    mockFetch as any
  );

  assert.equal(result.kind, "images");
  if (result.kind === "images") {
    assert.equal(result.images.length, 1);
    assert.deepEqual(result.images[0].bytes, slideBytes);
  }
  assert.equal(result.metadata.title, "Photo carousel caption");
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/datasets/ds-tt-1")), true);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.url.endsWith("/actor-runs/run-tt-1")), true);
});
