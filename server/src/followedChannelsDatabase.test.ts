import test from "node:test";
import type { Express, RequestHandler } from "express";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "./db.js";
import { acquireUserSyncTransactionLock } from "./store.js";
import { enqueueLockedLinkImport, makeInitialLinkSource, runLinkImportWorker } from "./linkImportJobs.js";
import {
  registerFollowedChannelRoutes,
  checkSingleFollowedChannel,
  transcribeFollowedChannelItem,
  FOLLOWING_MONTHLY_AUTO_IMPORT_LIMIT as limit
} from "./followedChannels.js";

// The real import worker runs in this test. Use an isolated, migrated database only.
test("followed episodes: metadata sync, on-demand transcribe, concurrency, captions, quota and recovery", {
  skip: process.env.FOLLOW_DATABASE_TEST !== "1"
}, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "localhost");
  assert.equal(url.pathname, "/followtest");
  const userId = randomUUID();
  const channelKey = "podcast:apple:1234";
  const feedUrl = "https://example.com/rss";
  const sourceUrl = "https://podcasts.apple.com/us/podcast/id1234";
  let ids = [104, 103, 102, 101, 100];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === feedUrl) return new Response("<rss><channel>" + ids.map(id =>
      `<item><guid>${id}</guid><title>Show ${id}</title><enclosure url="https://example.com/audio/${id}"/>
      <itunes:duration>${id === 107 ? 99999 : 300}</itunes:duration>
      <podcast:transcript type="text/plain" url="https://example.com/${id}.txt"/></item>`
    ).join("") + "</channel></rss>");
    assert.ok(url.endsWith(".txt"));
    return new Response("Original transcript of episode " + url);
  });
  try {
    await prisma.user.create({ data: { id: userId } });
    const channel = await prisma.followedChannel.create({ data: {
      userId, channelKey, platform: "podcast", feedUrl, sourceUrl, title: "Show", lastSeenItemKey: "100"
    } });
    const check = () => checkSingleFollowedChannel({ userId, channelId: channel.id,
      resolveUserTier: async () => "pro", importCreditCost: 1, initialCredits: 10 });
    const count = (status: string) => prisma.followedChannelItem.count({ where: { userId, status } });
    const waitFor = async (expected: number) => {
      for (let i = 0; i < 100 && await count("completed") < expected; i++) await delay(50);
      assert.equal(await count("completed"), expected);
    };
    await prisma.note.create({ data: { userId, id: randomUUID(), content: "Manual", sourcePlatformID: "youtube",
      createdAt: new Date(), updatedAt: new Date() } });

    // Background check syncs metadata only (0 auto-transcribed LinkImportJobs).
    const firstCheck = await check();
    assert.equal(firstCheck.checked, true);
    assert.equal(firstCheck.imported, false);
    assert.equal(firstCheck.newCount, 4);
    assert.equal(await count("metadata"), 5);
    assert.equal(await prisma.linkImportJob.count({ where: { userId } }), 0);

    // On-demand transcribe queues only the selected episode into Inbox.
    const item101 = await prisma.followedChannelItem.findUniqueOrThrow({
      where: { userId_channelKey_itemKey: { userId, channelKey, itemKey: "101" } }
    });
    const request101 = () => transcribeFollowedChannelItem({
      userId,
      channelId: channel.id,
      itemId: item101.id,
      resolveUserTier: async () => "pro",
      importCreditCost: 1,
      initialCredits: 10
    });
    const concurrent = await Promise.all([request101(), request101()]);
    assert.equal(concurrent.filter(result => result.queued).length, 1);
    assert.equal(concurrent[0].noteId, concurrent[1].noteId);
    assert.equal(await prisma.followedImportUsage.count({ where: { userId } }), 1);
    await waitFor(1);
    const note = await prisma.note.findFirstOrThrow({ where: { userId, sourceTitle: "Show 101" } });
    assert.equal(note.sourceURL, sourceUrl);
    assert.match(note.content, /101\.txt/);

    // Repeating transcribe on an already-transcribed episode is idempotent.
    const repeat101 = await transcribeFollowedChannelItem({
      userId,
      channelId: channel.id,
      itemId: item101.id,
      resolveUserTier: async () => "pro",
      importCreditCost: 1,
      initialCredits: 10
    });
    assert.equal(repeat101.queued, false);
    assert.equal(repeat101.alreadyExists, true);
    assert.equal(repeat101.noteId, note.id);

    // Deleting the Note allows re-transcribing as a fresh Note.
    await prisma.note.update({ where: { id: note.id }, data: { deletedAt: new Date() } });
    const replacement = await transcribeFollowedChannelItem({
      userId,
      channelId: channel.id,
      itemId: item101.id,
      resolveUserTier: async () => "pro",
      importCreditCost: 1,
      initialCredits: 10
    });
    assert.equal(replacement.queued, true);
    assert.notEqual(replacement.noteId, note.id);
    await waitFor(1);

    // Quota & duration limits apply on-demand.
    ids = [107, 106, 105, 104];
    await check();
    const item107 = await prisma.followedChannelItem.findUniqueOrThrow({
      where: { userId_channelKey_itemKey: { userId, channelKey, itemKey: "107" } }
    });
    await assert.rejects(
      () => transcribeFollowedChannelItem({
        userId, channelId: channel.id, itemId: item107.id,
        resolveUserTier: async () => "pro", importCreditCost: 1, initialCredits: 10
      }),
      /exceeds/i
    );

    if (limit > 2) await prisma.followedImportUsage.createMany({ data: Array.from({ length: limit - 2 }, () => ({
      userId, queuedAt: new Date(), noteId: randomUUID()
    })) });
    const item106 = await prisma.followedChannelItem.findUniqueOrThrow({
      where: { userId_channelKey_itemKey: { userId, channelKey, itemKey: "106" } }
    });
    await assert.rejects(
      () => transcribeFollowedChannelItem({
        userId, channelId: channel.id, itemId: item106.id,
        resolveUserTier: async () => "pro", importCreditCost: 1, initialCredits: 10
      }),
      /limit/i
    );

    // Simulate a lost lease with the corresponding note still in progress.
    await prisma.note.update({ where: { id: replacement.noteId }, data: { importStatus: "processing" } });
    await prisma.followedChannel.update({ where: { id: channel.id }, data: { lastErrorCode: "feed_fetch_failed" } });
    await prisma.linkImportJob.updateMany({
      where: { userId, noteId: replacement.noteId },
      data: { status: "processing", attempts: 2, updatedAt: new Date(0) }
    });
    await runLinkImportWorker();
    assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: replacement.noteId } })).importStatus, "failed");
    assert.equal(await count("failed"), 1);
    assert.equal((await prisma.followedChannel.findUniqueOrThrow({ where: { id: channel.id } })).lastErrorCode, "feed_fetch_failed");

    const routes = new Map<string, RequestHandler>();
    const app: any = {};
    for (const verb of ["get", "post", "patch", "delete"]) {
      app[verb] = (path: string, _: RequestHandler, handler: RequestHandler) => routes.set(verb + path, handler);
    }
    registerFollowedChannelRoutes(app as Express, {
      requireAuth: (_req, _res, next) => next(), resolveUserTier: async () => "pro",
      importCreditCost: 1, initialCredits: 10
    });
    async function invoke(route: string, body: object = {}, id = channel.id, query = {}, expected = 200) {
      let status = 200;
      let payload: any;
      const response = { status(n: number) { status = n; return this; }, json(b: any) { payload = b; return this; } };
      await routes.get(route)!({ userId, params: { id }, query, body, headers: {} } as any,
        response as any, () => {});
      assert.equal(status, expected);
      return payload;
    }
    const episodesPayload = await invoke("get/following/:id/episodes");
    assert.ok(Array.isArray(episodesPayload.episodes));
    assert.ok(episodesPayload.episodes.length <= 10);
    // A directory outage must leave the RSS cache and the original episode IDs intact.
    const before = await prisma.followedChannelItem.findMany({ where: { userId, channelKey } });
    let outage = true;
    t.mock.method(globalThis, "fetch", async (request: string) => {
      if (request === feedUrl) return new Response("", { status: 503 });
      assert.ok(request.startsWith("https://itunes.apple.com/lookup?id=1234&"));
      return Response.json({ results: outage ? [] : [108, 107].map(id => ({
        collectionId: 1234, episodeGuid: String(id), trackName: "Show " + id,
        episodeUrl: "https://example.com/audio/" + id
      })) });
    });
    assert.equal((await check()).errorCode, "feed_fetch_failed");
    assert.equal(await prisma.followedChannelItem.count({ where: { userId, channelKey } }), before.length);
    outage = false;
    assert.equal((await check()).newCount, 1);
    assert.equal((await check()).newCount, 0);
    const restored = await prisma.followedChannelItem.findUniqueOrThrow({ where: { id: item107.id } });
    assert.equal((restored.payload as any).episode.transcriptUrl, "https://example.com/107.txt");
    assert.equal(await prisma.followedChannelItem.count({ where: { userId, channelKey } }), before.length + 1);

    const yt = "UCabcdefghijklmnopqrstuv";
    const url = "https://www.youtube.com/channel/" + yt;
    let videos = ["aaaaaaaaaaa", "bbbbbbbbbbb"];
    let unavailable = false;
    t.mock.method(globalThis, "fetch", async (request: string) => {
      assert.ok(request.includes("playlist_id=UULF") || request === url + "/videos?hl=en");
      if (unavailable) return new Response("", { status: 503 });
      return new Response(`<feed><yt:playlistId>UULF${yt.slice(2)}</yt:playlistId>
        <yt:channelId>${yt}</yt:channelId><author><name>Creator</name></author>
        ${videos.map(key => `<entry><yt:videoId>${key}</yt:videoId><title>${key}</title></entry>`).join("")}</feed>`);
    });
    const created = await invoke("post/following", { url }, channel.id, {}, 201);
    const id = created.channel.id;
    const list = () => invoke("get/following/:id/episodes", {}, id);
    const refresh = () => invoke("post/following/:id/check", {}, id);
    const toggle = (enabled: boolean) => invoke("patch/following/:id", { enabled }, id);
    const scope = { userId, channelKey: "youtube:" + yt };
    assert.equal((await invoke("post/following", { url })).channel.id, id);
    await prisma.followedChannelItem.create({ data: {
      ...scope, itemKey: "oldLive", payload: { title: "Live", isNew: true }, status: "completed",
      position: 0, noteId: randomUUID()
    } });
    await prisma.followedChannel.update({ where: { id }, data: { lastSeenItemTitle: "Live" } });
    const overview = await invoke("get/following");
    assert.equal(overview.channels.find((c: { id: string }) => c.id === id).lastSeenItemTitle, videos[0]);
    assert.equal((await list()).episodes.length, 2);
    videos.unshift("ccccccccccc");
    assert.equal((await refresh()).newCount, 1);
    assert.equal((await refresh()).newCount, 0);
    const latest = await list();
    assert.deepEqual(latest.episodes.map((item: { itemKey: string }) => item.itemKey), videos);
    assert.equal(latest.episodes[0].isNew, true);
    assert.equal((await list()).episodes[0].isNew, false);
    unavailable = true;
    const cached = await invoke("get/following/:id/episodes", {}, id, { refresh: "1" });
    assert.equal(cached.refreshErrorCode, "feed_fetch_failed");
    assert.equal(cached.episodes.length, 3);
    unavailable = false;
    await toggle(false);
    videos.unshift("ddddddddddd");
    assert.equal((await refresh()).checked, false);
    assert.equal((await invoke("get/following/:id/episodes", {}, id, { refresh: "1" })).episodes.length, 3);
    await toggle(true);
    assert.equal((await list()).episodes[0].isNew, false);
    assert.equal((await refresh()).channel.lastErrorCode, null);
    await invoke("delete/following/:id", {}, id);
    assert.equal(await prisma.followedChannelItem.count({ where: scope }), 1);
  } finally {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
});

test("shared Apple episode retries the same queued job and charges only once", {
  skip: process.env.FOLLOW_DATABASE_TEST !== "1"
}, async t => {
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "localhost");
  assert.equal(db.pathname, "/followtest");
  const userId = randomUUID(), noteId = randomUUID();
  const url = "https://podcasts.apple.com/us/podcast/show/id123456?i=987654";
  let failed = true;
  t.mock.method(globalThis, "fetch", async (request: string) => {
    if (failed) return new Response("", { status: 503 });
    if (request.startsWith("https://itunes.apple.com/lookup")) return Response.json({ results: [
      { kind: "podcast", collectionId: 123456, collectionName: "Publisher", feedUrl: "https://example.com/rss" },
      { trackId: 987654, episodeGuid: "correct", episodeUrl: "https://example.com/ep.mp3", trackName: "Episode" }
    ] });
    if (request === "https://example.com/rss") return new Response(`<rss><channel><item><guid>correct</guid>
      <enclosure url="https://example.com/ep.mp3"/><podcast:transcript type="text/plain" url="https://example.com/ep.txt"/>
      </item></channel></rss>`);
    assert.equal(request, "https://example.com/ep.txt");
    return new Response("Transcript recovered from the publisher after the outage.");
  });
  try {
    const job = await prisma.$transaction(async tx => {
      await acquireUserSyncTransactionLock(userId, tx);
      return enqueueLockedLinkImport(tx, {
        userId, noteId, url, source: makeInitialLinkSource(url), placeholderContent: "queued",
        creditAuthorization: { tier: "free", cost: 1, initialCredits: 10 }
      });
    });
    const where = { id: job.jobId };
    await runLinkImportWorker();
    const pending = await prisma.linkImportJob.findUniqueOrThrow({ where });
    assert.equal(pending.status, "queued");
    assert.equal(pending.attempts, 1);
    assert.ok(pending.updatedAt.getTime() > Date.now());
    failed = false;
    await prisma.linkImportJob.update({ where, data: { updatedAt: new Date(0) } });
    await runLinkImportWorker();
    const completed = await prisma.linkImportJob.findUniqueOrThrow({ where });
    assert.equal(completed.attempts, 2);
    assert.equal(completed.status, "completed");
    assert.match((await prisma.note.findUniqueOrThrow({ where: { id: noteId } })).content, /Transcript recovered/);
    assert.equal((await prisma.userCredits.findUniqueOrThrow({ where: { userId } })).balance, 9);
  } finally {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
});
