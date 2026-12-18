import assert from "node:assert/strict";
import test from "node:test";
import { Response } from "node-fetch";
import {
  downloadInstagramVideoWithApify,
  fetchInstagramMediaWithApify,
  isTrustedApifyInstagramMediaURL,
  makeApifyMediaRequestHeaders,
  parseApifyInstagramDataset,
  shouldSendApifyAuthorization
} from "./apifyInstagram.js";

test("parseApifyInstagramDataset extracts video URL, duration, and creator metadata", () => {
  const result = parseApifyInstagramDataset([{
    id: "3123456789012345678",
    shortCode: "DgoM13fhowg",
    url: "https://www.instagram.com/reel/DgoM13fhowg/",
    caption: "Morning workflow tips",
    ownerFullName: "Jane Creator",
    ownerUsername: "janecreator",
    videoUrl: "https://scontent-iad3-1.cdninstagram.com/v/t50.2886-16/video.mp4",
    videoDuration: 24.5
  }]);

  assert.deepEqual(result, {
    kind: "video",
    mediaURL: "https://scontent-iad3-1.cdninstagram.com/v/t50.2886-16/video.mp4",
    videoID: "DgoM13fhowg",
    durationSec: 24.5,
    metadata: {
      resolvedURL: "https://www.instagram.com/reel/DgoM13fhowg/",
      videoID: "DgoM13fhowg",
      title: "Morning workflow tips",
      authorName: "Jane Creator",
      authorUniqueID: "janecreator"
    }
  });
});

test("parseApifyInstagramDataset falls back to videoUrl in carousel childPosts", () => {
  const result = parseApifyInstagramDataset([{
    shortCode: "Carousel123",
    ownerUsername: "creator_handle",
    childPosts: [
      { type: "Image", displayUrl: "https://scontent.cdninstagram.com/slide1.jpg" },
      { videoUrl: "https://video.fbcdn.net/v/t50/clip.mp4", videoDuration: 12 }
    ]
  }]);

  assert.equal(result.kind, "video");
  if (result.kind === "video") {
    assert.equal(result.mediaURL, "https://video.fbcdn.net/v/t50/clip.mp4");
    assert.equal(result.durationSec, 12);
  }
  assert.equal(result.metadata.authorName, "creator_handle");
  assert.equal(result.metadata.authorUniqueID, "creator_handle");
});

test("parseApifyInstagramDataset extracts deduplicated slideshow images for Sidecar and Image posts", () => {
  const carousel = parseApifyInstagramDataset([{
    shortCode: "Slides123",
    type: "Sidecar",
    url: "https://www.instagram.com/p/Slides123/",
    caption: "5 tips for creators",
    ownerFullName: "Creator Studio",
    ownerUsername: "creatorstudio",
    displayUrl: "https://scontent.cdninstagram.com/slide1.jpg",
    images: [
      "https://scontent.cdninstagram.com/slide1.jpg",
      "https://scontent.cdninstagram.com/slide2.jpg"
    ],
    childPosts: [
      { type: "Image", displayUrl: "https://scontent.cdninstagram.com/slide2.jpg" },
      { type: "Image", displayUrl: "https://scontent.cdninstagram.com/slide3.jpg" }
    ]
  }]);

  assert.equal(carousel.kind, "images");
  if (carousel.kind === "images") {
    assert.deepEqual(carousel.imageURLs, [
      "https://scontent.cdninstagram.com/slide1.jpg",
      "https://scontent.cdninstagram.com/slide2.jpg",
      "https://scontent.cdninstagram.com/slide3.jpg"
    ]);
  }
  assert.equal(carousel.metadata.title, "5 tips for creators");

  const singlePhoto = parseApifyInstagramDataset([{
    shortCode: "SingleImg",
    type: "Image",
    displayUrl: "https://scontent.cdninstagram.com/only.jpg"
  }]);
  assert.equal(singlePhoto.kind, "images");
  if (singlePhoto.kind === "images") {
    assert.deepEqual(singlePhoto.imageURLs, ["https://scontent.cdninstagram.com/only.jpg"]);
  }
});

test("parseApifyInstagramDataset rejects empty, error, or media-less results", () => {
  assert.throws(() => parseApifyInstagramDataset([]), /no Instagram result/i);
  assert.throws(
    () => parseApifyInstagramDataset([{ error: "not_found", errorDescription: "Post unavailable" }]),
    /not_found/i
  );
  assert.throws(
    () => parseApifyInstagramDataset([{ shortCode: "NoMedia", caption: "Nothing here" }]),
    /did not include downloadable media/i
  );
});

test("Apify Instagram media URL trust and authorization headers prevent token leaks", () => {
  const cdnURL = "https://scontent-lax3-1.cdninstagram.com/v/t50/reel.mp4";
  const fbCdnURL = "https://video.xx.fbcdn.net/v/t50/reel.mp4";
  const apifyURL = "https://api.apify.com/v2/key-value-stores/store1/records/video.mp4";

  assert.equal(isTrustedApifyInstagramMediaURL(cdnURL), true);
  assert.equal(isTrustedApifyInstagramMediaURL(fbCdnURL), true);
  assert.equal(isTrustedApifyInstagramMediaURL(apifyURL), true);
  assert.equal(isTrustedApifyInstagramMediaURL("http://scontent.cdninstagram.com/video.mp4"), false);
  assert.equal(isTrustedApifyInstagramMediaURL("https://evil.example/video.mp4"), false);
  assert.equal(isTrustedApifyInstagramMediaURL("https://cdninstagram.com.evil.example/video.mp4"), false);

  assert.equal(shouldSendApifyAuthorization(apifyURL), true);
  assert.equal(shouldSendApifyAuthorization(cdnURL), false);
  assert.equal(makeApifyMediaRequestHeaders(cdnURL, "secret-token").Authorization, undefined);
  assert.equal(makeApifyMediaRequestHeaders(apifyURL, "secret-token").Authorization, "Bearer secret-token");
});

test("downloadInstagramVideoWithApify runs actor, downloads trusted CDN video, and cleans up resources", async () => {
  const calls: Array<{ url: string; method: string; auth?: string }> = [];
  const videoBytes = Buffer.from("fake-mp4-content");
  const mediaURL = "https://scontent-iad3-1.cdninstagram.com/v/t50/sample.mp4";

  const mockFetch = async (url: string, init?: any) => {
    const method = init?.method || "GET";
    const auth = init?.headers?.Authorization;
    calls.push({ url, method, auth });

    if (url.includes("/acts/apify~instagram-scraper/runs") && method === "POST") {
      assert.ok(url.includes("maxTotalChargeUsd=0.05"));
      const parsedBody = JSON.parse(init.body);
      assert.deepEqual(parsedBody, {
        directUrls: ["https://www.instagram.com/reel/DgoM13fhowg/"],
        resultsType: "posts",
        resultsLimit: 1
      });
      return new Response(JSON.stringify({
        data: {
          id: "run-1",
          status: "RUNNING",
          defaultDatasetId: "ds-1",
          defaultKeyValueStoreId: "kv-1",
          defaultRequestQueueId: "rq-1"
        }
      }), { status: 201 });
    }
    if (url.includes("/actor-runs/run-1?waitForFinish=")) {
      return new Response(JSON.stringify({
        data: {
          id: "run-1",
          status: "SUCCEEDED",
          defaultDatasetId: "ds-1",
          defaultKeyValueStoreId: "kv-1",
          defaultRequestQueueId: "rq-1"
        }
      }), { status: 200 });
    }
    if (url.includes("/datasets/ds-1/items")) {
      return new Response(JSON.stringify([{
        shortCode: "DgoM13fhowg",
        url: "https://www.instagram.com/reel/DgoM13fhowg/",
        caption: "Real caption",
        ownerFullName: "Creator",
        ownerUsername: "creator_ig",
        videoUrl: mediaURL,
        videoDuration: 18
      }]), { status: 200 });
    }
    if (url === mediaURL) {
      assert.equal(auth, undefined);
      return new Response(videoBytes, {
        status: 200,
        headers: { "content-type": "video/mp4", "content-length": String(videoBytes.byteLength) }
      });
    }
    if (method === "DELETE") {
      return new Response("", { status: 204 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const result = await downloadInstagramVideoWithApify(
    "https://www.instagram.com/reel/DgoM13fhowg/",
    {
      token: "apify_token_test",
      actorID: "apify~instagram-scraper",
      timeoutMs: 30_000,
      maxBytes: 1024 * 1024,
      maxTotalChargeUSD: 0.05
    },
    mockFetch as any
  );

  assert.deepEqual(result.bytes, videoBytes);
  assert.equal(result.mimeType, "video/mp4");
  assert.equal(result.durationSec, 18);
  assert.equal(result.metadata.title, "Real caption");
  assert.equal(result.metadata.authorUniqueID, "creator_ig");

  const deletes = calls.filter((call) => call.method === "DELETE").map((call) => call.url);
  assert.equal(deletes.some((u) => u.endsWith("/datasets/ds-1")), true);
  assert.equal(deletes.some((u) => u.endsWith("/key-value-stores/kv-1")), true);
  assert.equal(deletes.some((u) => u.endsWith("/request-queues/rq-1")), true);
  assert.equal(deletes.some((u) => u.endsWith("/actor-runs/run-1")), true);
});

test("fetchInstagramMediaWithApify downloads carousel images and returns metadata", async () => {
  const slide1 = Buffer.from("jpg-slide-1");
  const slide2 = Buffer.from("jpg-slide-2");
  const slide1URL = "https://scontent.cdninstagram.com/slide1.jpg";
  const slide2URL = "https://scontent.cdninstagram.com/slide2.jpg";

  const mockFetch = async (url: string, init?: any) => {
    const method = init?.method || "GET";
    if (url.includes("/runs") && method === "POST") {
      return new Response(JSON.stringify({
        data: { id: "run-img", status: "SUCCEEDED", defaultDatasetId: "ds-img" }
      }), { status: 201 });
    }
    if (url.includes("/datasets/ds-img/items")) {
      return new Response(JSON.stringify([{
        shortCode: "PostImg1",
        type: "Sidecar",
        url: "https://www.instagram.com/p/PostImg1/",
        caption: "Carousel checklist",
        ownerUsername: "carousel_pro",
        images: [slide1URL, slide2URL]
      }]), { status: 200 });
    }
    if (url === slide1URL) {
      return new Response(slide1, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    if (url === slide2URL) {
      return new Response(slide2, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    if (method === "DELETE") {
      return new Response("", { status: 204 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const result = await fetchInstagramMediaWithApify(
    "https://www.instagram.com/p/PostImg1/",
    {
      token: "apify_token_test",
      actorID: "apify~instagram-scraper",
      timeoutMs: 30_000,
      maxBytes: 10 * 1024 * 1024,
      maxTotalChargeUSD: 0.05
    },
    mockFetch as any
  );

  assert.equal(result.kind, "images");
  if (result.kind === "images") {
    assert.equal(result.images.length, 2);
    assert.deepEqual(result.images[0].bytes, slide1);
    assert.deepEqual(result.images[1].bytes, slide2);
  }
  assert.equal(result.metadata.title, "Carousel checklist");
  assert.equal(result.metadata.authorUniqueID, "carousel_pro");
});
