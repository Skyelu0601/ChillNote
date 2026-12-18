import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  PodcastCloudRunAsrError,
  clearPodcastCloudRunTokenCache,
  loadPodcastCloudRunAsrConfig,
  parseServiceAccountCredentials,
  transcribePodcastWithCloudRunJob
} from "./podcastCloudRunAsr.js";

function makeTestServiceAccount() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    client_email: "podcast-asr-runner@demo-project.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    token_uri: "https://oauth2.googleapis.com/token"
  };
}

test("parseServiceAccountCredentials supports raw JSON and base64 JSON", () => {
  const sa = makeTestServiceAccount();
  const raw = JSON.stringify(sa);
  const b64 = Buffer.from(raw, "utf8").toString("base64");

  const parsedRaw = parseServiceAccountCredentials(raw);
  const parsedB64 = parseServiceAccountCredentials(b64);

  assert.equal(parsedRaw?.client_email, sa.client_email);
  assert.equal(parsedB64?.client_email, sa.client_email);
  assert.equal(parseServiceAccountCredentials("not-json"), null);
});

test("loadPodcastCloudRunAsrConfig reads env vars and defaults safely", () => {
  const sa = makeTestServiceAccount();
  const config = loadPodcastCloudRunAsrConfig({
    PODCAST_CLOUD_RUN_PROJECT: "demo-project",
    PODCAST_CLOUD_RUN_BUCKET: "demo-asr-bucket",
    PODCAST_CLOUD_RUN_SERVICE_ACCOUNT_JSON: JSON.stringify(sa)
  });

  assert.ok(config);
  assert.equal(config.projectId, "demo-project");
  assert.equal(config.region, "us-central1");
  assert.equal(config.jobName, "chillscript-podcast-asr");
  assert.equal(config.bucketName, "demo-asr-bucket");
  assert.equal(config.fallbackToGemini, true);
});

test("transcribePodcastWithCloudRunJob uploads audio, triggers job, polls execution, reads output, and cleans up GCS", async () => {
  clearPodcastCloudRunTokenCache();
  const sa = makeTestServiceAccount();
  const calls: Array<{ method: string; url: string }> = [];
  let pollCount = 0;
  let capturedInputUri = "";
  let capturedOutputUri = "";

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url });

    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "test-access-token", expires_in: 3600 });
    }
    if (url.startsWith("https://storage.googleapis.com/upload/storage/v1/b/demo-asr-bucket/o")) {
      assert.equal(method, "POST");
      return Response.json({ name: "uploaded" });
    }
    if (url.endsWith("/jobs/chillscript-podcast-asr:run")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const env = body.overrides.containerOverrides[0].env as Array<{ name: string; value: string }>;
      capturedInputUri = env.find((e) => e.name === "INPUT_GCS_URI")?.value ?? "";
      capturedOutputUri = env.find((e) => e.name === "OUTPUT_GCS_URI")?.value ?? "";
      assert.ok(capturedInputUri.startsWith("gs://demo-asr-bucket/inputs/"));
      assert.ok(capturedOutputUri.startsWith("gs://demo-asr-bucket/outputs/"));
      assert.equal(env.find((e) => e.name === "PODCAST_TITLE")?.value, "Long Episode");
      return Response.json({
        name: "projects/demo-project/locations/us-central1/operations/op-1",
        metadata: {
          name: "projects/demo-project/locations/us-central1/jobs/chillscript-podcast-asr/executions/exec-1"
        }
      });
    }
    if (url.endsWith("/executions/exec-1")) {
      pollCount += 1;
      if (pollCount === 1) {
        return Response.json({
          reconciling: true,
          conditions: [{ type: "Completed", state: "CONDITION_RECONCILING" }]
        });
      }
      return Response.json({
        reconciling: false,
        succeededCount: 1,
        conditions: [{ type: "Completed", state: "CONDITION_SUCCEEDED" }]
      });
    }
    if (url.includes("/storage/v1/b/demo-asr-bucket/o/") && url.endsWith("?alt=media")) {
      return Response.json({
        text: "Paragraph one.\nParagraph two.",
        language: "en",
        durationSec: 5400,
        model: "large-v3-turbo"
      });
    }
    if (method === "DELETE" && url.includes("/storage/v1/b/demo-asr-bucket/o/")) {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };

  const result = await transcribePodcastWithCloudRunJob(
    {
      audioBytes: Buffer.from("fake-mp3-data"),
      mimeType: "audio/mpeg",
      title: "Long Episode",
      authorName: "Host"
    },
    {
      fetchFn: mockFetch,
      sleepFn: async () => {},
      config: {
        projectId: "demo-project",
        region: "us-central1",
        jobName: "chillscript-podcast-asr",
        bucketName: "demo-asr-bucket",
        serviceAccount: sa,
        timeoutMs: 60_000,
        pollIntervalMs: 10,
        minDurationSec: 0,
        fallbackToGemini: true
      }
    }
  );

  assert.equal(result.text, "Paragraph one.\nParagraph two.");
  assert.equal(result.language, "en");
  assert.equal(result.model, "large-v3-turbo");
  assert.equal(pollCount, 2);
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 2);
});

test("transcribePodcastWithCloudRunJob cleans up GCS and surfaces failure when execution fails", async () => {
  clearPodcastCloudRunTokenCache();
  const sa = makeTestServiceAccount();
  const deletes: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "test-access-token", expires_in: 3600 });
    }
    if (url.startsWith("https://storage.googleapis.com/upload/")) {
      return Response.json({ name: "uploaded" });
    }
    if (url.endsWith(":run")) {
      return Response.json({
        metadata: {
          name: "projects/demo-project/locations/us-central1/jobs/chillscript-podcast-asr/executions/exec-fail"
        }
      });
    }
    if (url.endsWith("/executions/exec-fail")) {
      return Response.json({
        reconciling: false,
        failedCount: 1,
        conditions: [{ type: "Completed", state: "CONDITION_FAILED", message: "CUDA OOM" }]
      });
    }
    if (method === "DELETE") {
      deletes.push(url);
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };

  await assert.rejects(
    () => transcribePodcastWithCloudRunJob(
      { audioBytes: Buffer.from("fake-mp3"), mimeType: "audio/mpeg" },
      {
        fetchFn: mockFetch,
        sleepFn: async () => {},
        config: {
          projectId: "demo-project",
          region: "us-central1",
          jobName: "chillscript-podcast-asr",
          bucketName: "demo-asr-bucket",
          serviceAccount: sa,
          timeoutMs: 60_000,
          pollIntervalMs: 10,
          minDurationSec: 0,
          fallbackToGemini: true
        }
      }
    ),
    (err: unknown) => {
      assert.ok(err instanceof PodcastCloudRunAsrError);
      assert.equal(err.code, "failed");
      assert.match(err.message, /CUDA OOM/);
      return true;
    }
  );
  assert.equal(deletes.length, 2);
});
