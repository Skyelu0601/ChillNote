import test from "node:test";
import assert from "node:assert/strict";
import type { Express, RequestHandler } from "express";
import {
  FOLLOWING_RECENT_METADATA_LIMIT,
  FREE_FOLLOW_CHANNEL_LIMIT,
  PRO_FOLLOW_CHANNEL_LIMIT,
  followLimitForTier,
  registerFollowedChannelRoutes
} from "./followedChannels.js";

function createTestHarness(tier: "free" | "pro" = "pro") {
  const handlers = new Map<string, RequestHandler>();
  const app: any = {};
  for (const verb of ["get", "post", "patch", "delete"]) {
    app[verb] = (path: string, _auth: RequestHandler, handler: RequestHandler) => {
      handlers.set(`${verb.toUpperCase()} ${path}`, handler);
    };
  }

  registerFollowedChannelRoutes(app as Express, {
    requireAuth: (_req, _res, next) => next(),
    resolveUserTier: async () => tier,
    importCreditCost: 1,
    initialCredits: 10
  });

  async function invoke(method: string, path: string, options: {
    body?: any;
    query?: Record<string, string>;
    params?: Record<string, string>;
  } = {}) {
    const handler = handlers.get(`${method.toUpperCase()} ${path}`);
    assert.ok(handler, `Missing handler for ${method} ${path}`);

    let statusCode = 200;
    let payload: any;
    const req: any = {
      userId: "test-user",
      body: options.body ?? {},
      query: options.query ?? {},
      params: options.params ?? {},
      headers: {}
    };
    const res: any = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(body: any) {
        payload = body;
        return res;
      }
    };
    await handler(req, res, () => {});
    return { statusCode, payload };
  }

  return { invoke };
}

test("followLimitForTier disables following for free users and caps pro at 5", () => {
  assert.equal(followLimitForTier("free"), 0);
  assert.equal(followLimitForTier("free"), FREE_FOLLOW_CHANNEL_LIMIT);
  assert.equal(followLimitForTier("pro"), 5);
  assert.equal(followLimitForTier("pro"), PRO_FOLLOW_CHANNEL_LIMIT);
});

test("free users receive 403 pro_required when attempting to follow or transcribe an episode", async () => {
  const { invoke } = createTestHarness("free");
  const res = await invoke("POST", "/following", {
    body: { url: "https://podcasts.apple.com/us/podcast/id1545953110" }
  });
  assert.equal(res.statusCode, 403);
  assert.equal(res.payload?.error, "pro_required");
  assert.equal(res.payload?.limit, 0);

  const transcribeRes = await invoke("POST", "/following/:id/episodes/:itemId/transcribe", {
    params: { id: "chan-1", itemId: "item-1" }
  });
  assert.equal(transcribeRes.statusCode, 403);
  assert.equal(transcribeRes.payload?.error, "pro_required");
  assert.equal(FOLLOWING_RECENT_METADATA_LIMIT, 10);
});

test("registerFollowedChannelRoutes validates bad payloads before touching DB", async () => {
  const { invoke } = createTestHarness();

  const badResolve = await invoke("POST", "/following/resolve", {
    body: { url: "not-a-url" }
  });
  assert.equal(badResolve.statusCode, 400);

  const badCreate = await invoke("POST", "/following", {
    body: {}
  });
  assert.equal(badCreate.statusCode, 400);

  const badPatch = await invoke("PATCH", "/following/:id", {
    params: { id: "chan-1" },
    body: { enabled: "yes" }
  });
  assert.equal(badPatch.statusCode, 400);

  const emptySearch = await invoke("GET", "/following/search", {
    query: { q: "" }
  });
  assert.equal(emptySearch.statusCode, 200);
  assert.deepEqual(emptySearch.payload, { results: [] });
});
