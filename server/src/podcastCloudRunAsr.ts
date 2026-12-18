import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { SignJWT, importPKCS8 } from "jose";

export type PodcastCloudRunAsrErrorCode = "config_error" | "timeout" | "failed" | "empty";

export class PodcastCloudRunAsrError extends Error {
  readonly code: PodcastCloudRunAsrErrorCode;

  constructor(code: PodcastCloudRunAsrErrorCode, message: string) {
    super(message);
    this.name = "PodcastCloudRunAsrError";
    this.code = code;
  }
}

export type GoogleServiceAccountCredentials = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

export type PodcastCloudRunAsrConfig = {
  projectId: string;
  region: string;
  jobName: string;
  bucketName: string;
  serviceAccount: GoogleServiceAccountCredentials;
  timeoutMs: number;
  pollIntervalMs: number;
  minDurationSec: number;
  fallbackToGemini: boolean;
};

export type PodcastCloudRunAsrInput = {
  audioBytes: Buffer;
  mimeType: string;
  fileExtension?: string;
  title?: string;
  authorName?: string;
  language?: string;
};

export type PodcastCloudRunAsrResult = {
  text: string;
  language?: string;
  durationSec?: number;
  model?: string;
  executionName?: string;
};

type FetchLike = typeof fetch;

export type PodcastCloudRunAsrDeps = {
  fetchFn?: FetchLike;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
  config?: PodcastCloudRunAsrConfig;
};

const tokenCache = new Map<string, { accessToken: string; expiresAtMs: number }>();

export function clearPodcastCloudRunTokenCache(): void {
  tokenCache.clear();
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

export function parseServiceAccountCredentials(rawJsonOrBase64?: string, filePath?: string): GoogleServiceAccountCredentials | null {
  let raw = rawJsonOrBase64?.trim() || "";
  if (!raw && filePath?.trim()) {
    try {
      raw = readFileSync(filePath.trim(), "utf8").trim();
    } catch {
      return null;
    }
  }
  if (!raw) return null;

  const candidates = [raw];
  if (!raw.startsWith("{")) {
    try {
      candidates.push(Buffer.from(raw, "base64").toString("utf8").trim());
    } catch {
      // Ignore base64 decode errors.
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Partial<GoogleServiceAccountCredentials>;
      if (
        typeof parsed?.client_email === "string"
        && parsed.client_email.trim()
        && typeof parsed?.private_key === "string"
        && parsed.private_key.includes("PRIVATE KEY")
      ) {
        return {
          client_email: parsed.client_email.trim(),
          private_key: parsed.private_key.replace(/\\n/g, "\n"),
          token_uri: typeof parsed.token_uri === "string" && parsed.token_uri.trim()
            ? parsed.token_uri.trim()
            : "https://oauth2.googleapis.com/token"
        };
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

export function loadPodcastCloudRunAsrConfig(env: NodeJS.ProcessEnv = process.env): PodcastCloudRunAsrConfig | null {
  const projectId = env.PODCAST_CLOUD_RUN_PROJECT?.trim() || "";
  const bucketName = env.PODCAST_CLOUD_RUN_BUCKET?.trim() || "";
  if (!projectId || !bucketName) return null;

  const serviceAccount = parseServiceAccountCredentials(
    env.PODCAST_CLOUD_RUN_SERVICE_ACCOUNT_JSON,
    env.PODCAST_CLOUD_RUN_SERVICE_ACCOUNT_FILE
  );
  if (!serviceAccount) return null;

  const region = env.PODCAST_CLOUD_RUN_REGION?.trim() || "us-central1";
  const jobName = env.PODCAST_CLOUD_RUN_JOB?.trim() || "chillscript-podcast-asr";
  const timeoutMs = parsePositiveInt(env.PODCAST_CLOUD_RUN_TIMEOUT_MS, 9 * 60 * 1000);
  const pollIntervalMs = parsePositiveInt(env.PODCAST_CLOUD_RUN_POLL_INTERVAL_MS, 3_000);
  const minDurationSec = parseNonNegativeInt(env.PODCAST_CLOUD_RUN_MIN_DURATION_SEC, 0);
  const fallbackToGemini = (env.PODCAST_CLOUD_RUN_FALLBACK_TO_GEMINI ?? "true").trim().toLowerCase() !== "false";

  return {
    projectId,
    region,
    jobName,
    bucketName,
    serviceAccount,
    timeoutMs,
    pollIntervalMs,
    minDurationSec,
    fallbackToGemini
  };
}

export function isPodcastCloudRunAsrConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return loadPodcastCloudRunAsrConfig(env) !== null;
}

export async function mintGoogleAccessToken(
  serviceAccount: GoogleServiceAccountCredentials,
  fetchFn: FetchLike = fetch,
  nowFn: () => number = Date.now
): Promise<string> {
  const cacheKey = serviceAccount.client_email;
  const cached = tokenCache.get(cacheKey);
  const nowMs = nowFn();
  if (cached && cached.expiresAtMs - 60_000 > nowMs) {
    return cached.accessToken;
  }

  const tokenUri = serviceAccount.token_uri || "https://oauth2.googleapis.com/token";
  const nowSec = Math.floor(nowMs / 1000);
  const privateKey = await importPKCS8(serviceAccount.private_key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/cloud-platform"
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(serviceAccount.client_email)
    .setSubject(serviceAccount.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + 3600)
    .sign(privateKey);

  const form = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });

  const response = await fetchFn(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });

  if (!response.ok) {
    throw new PodcastCloudRunAsrError("failed", `Google OAuth token exchange failed with HTTP ${response.status}`);
  }

  const data = await response.json() as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new PodcastCloudRunAsrError("failed", "Google OAuth token response missing access_token");
  }

  const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
  tokenCache.set(cacheKey, {
    accessToken: data.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000
  });
  return data.access_token;
}

async function uploadToGcs(
  bucket: string,
  objectName: string,
  bytes: Buffer,
  contentType: string,
  accessToken: string,
  fetchFn: FetchLike
): Promise<void> {
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`;
  const response = await fetchFn(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": contentType || "application/octet-stream"
    },
    body: new Uint8Array(bytes)
  });
  if (!response.ok) {
    throw new PodcastCloudRunAsrError("failed", `GCS upload failed with HTTP ${response.status}`);
  }
}

async function downloadJsonFromGcs(
  bucket: string,
  objectName: string,
  accessToken: string,
  fetchFn: FetchLike
): Promise<any> {
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;
  const response = await fetchFn(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) {
    throw new PodcastCloudRunAsrError("failed", `GCS transcript download failed with HTTP ${response.status}`);
  }
  return response.json();
}

async function deleteFromGcsBestEffort(
  bucket: string,
  objectName: string,
  accessToken: string,
  fetchFn: FetchLike
): Promise<void> {
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}`;
    await fetchFn(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
  } catch {
    // Cleanup is best-effort and must never mask the transcription result.
  }
}

function normalizeResourcePath(name: string): string {
  return name.replace(/^\/+/, "");
}

function sanitizeFileExtension(ext?: string, mimeType?: string): string {
  const cleaned = (ext ?? "").trim().toLowerCase().replace(/[^a-z0-9.]/g, "");
  if (/^\.[a-z0-9]{1,8}$/.test(cleaned)) return cleaned;
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (mime === "audio/mpeg" || mime === "audio/mp3") return ".mp3";
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a") return ".m4a";
  if (mime === "audio/ogg" || mime === "audio/opus") return ".ogg";
  if (mime === "audio/wav" || mime === "audio/x-wav") return ".wav";
  return ".mp3";
}

function evaluateExecutionStatus(resource: any): "running" | "succeeded" | { failed: string } {
  if (typeof resource?.done === "boolean") {
    if (!resource.done) return "running";
    if (resource.error) {
      return { failed: String(resource.error.message || resource.error.code || "Cloud Run operation failed") };
    }
    return "succeeded";
  }

  const conditions = Array.isArray(resource?.conditions) ? resource.conditions : [];
  const completed = conditions.find((c: any) => c?.type === "Completed");
  if (completed) {
    const status = String(completed.state ?? completed.status ?? "").toUpperCase();
    if (status === "TRUE" || status === "CONDITION_SUCCEEDED") {
      return "succeeded";
    }
    if (status === "FALSE" || status === "CONDITION_FAILED") {
      const detail = completed.message || completed.reason || "Cloud Run execution failed";
      return { failed: String(detail) };
    }
  }

  if (resource?.reconciling === false) {
    if (Number(resource?.failedCount ?? 0) > 0 || Number(resource?.cancelledCount ?? 0) > 0) {
      return { failed: "Cloud Run execution failed or was cancelled" };
    }
    if (Number(resource?.succeededCount ?? 0) > 0) {
      return "succeeded";
    }
  }

  return "running";
}

export async function transcribePodcastWithCloudRunJob(
  input: PodcastCloudRunAsrInput,
  deps: PodcastCloudRunAsrDeps = {}
): Promise<PodcastCloudRunAsrResult> {
  const config = deps.config ?? loadPodcastCloudRunAsrConfig();
  if (!config) {
    throw new PodcastCloudRunAsrError("config_error", "Cloud Run podcast ASR is not configured");
  }

  const fetchFn = deps.fetchFn ?? fetch;
  const sleepFn = deps.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const nowFn = deps.nowFn ?? Date.now;

  const jobRunId = randomUUID();
  const ext = sanitizeFileExtension(input.fileExtension, input.mimeType);
  const inputObject = `inputs/${jobRunId}${ext}`;
  const outputObject = `outputs/${jobRunId}.json`;
  const inputGcsUri = `gs://${config.bucketName}/${inputObject}`;
  const outputGcsUri = `gs://${config.bucketName}/${outputObject}`;

  const accessToken = await mintGoogleAccessToken(config.serviceAccount, fetchFn, nowFn);
  let uploadedInput = false;

  try {
    await uploadToGcs(
      config.bucketName,
      inputObject,
      input.audioBytes,
      input.mimeType,
      accessToken,
      fetchFn
    );
    uploadedInput = true;

    const envOverrides: Array<{ name: string; value: string }> = [
      { name: "INPUT_GCS_URI", value: inputGcsUri },
      { name: "OUTPUT_GCS_URI", value: outputGcsUri }
    ];
    if (input.title?.trim()) {
      envOverrides.push({ name: "PODCAST_TITLE", value: input.title.trim().slice(0, 120) });
    }
    if (input.authorName?.trim()) {
      envOverrides.push({ name: "PODCAST_AUTHOR", value: input.authorName.trim().slice(0, 80) });
    }
    if (input.language?.trim()) {
      envOverrides.push({ name: "PODCAST_LANGUAGE", value: input.language.trim().slice(0, 16) });
    }

    const runUrl = `https://run.googleapis.com/v2/projects/${encodeURIComponent(config.projectId)}/locations/${encodeURIComponent(config.region)}/jobs/${encodeURIComponent(config.jobName)}:run`;
    const runResponse = await fetchFn(runUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        overrides: {
          containerOverrides: [
            {
              env: envOverrides
            }
          ]
        }
      })
    });

    if (!runResponse.ok) {
      throw new PodcastCloudRunAsrError("failed", `Cloud Run job trigger failed with HTTP ${runResponse.status}`);
    }

    const runData = await runResponse.json() as any;
    const executionName: string =
      (typeof runData?.metadata?.name === "string" && runData.metadata.name.includes("/executions/")
        ? runData.metadata.name
        : undefined)
      ?? (typeof runData?.response?.name === "string" && runData.response.name.includes("/executions/")
        ? runData.response.name
        : undefined)
      ?? (typeof runData?.name === "string" ? runData.name : "");

    if (!executionName) {
      throw new PodcastCloudRunAsrError("failed", "Cloud Run job response missing execution name");
    }

    const pollPath = normalizeResourcePath(executionName);
    const pollUrl = `https://run.googleapis.com/v2/${pollPath}`;
    const deadline = nowFn() + config.timeoutMs;

    let initialCheck = evaluateExecutionStatus(runData?.metadata?.name ? runData.metadata : runData);
    while (initialCheck === "running") {
      if (nowFn() >= deadline) {
        throw new PodcastCloudRunAsrError("timeout", "Cloud Run podcast transcription timed out");
      }
      await sleepFn(config.pollIntervalMs);
      const freshToken = await mintGoogleAccessToken(config.serviceAccount, fetchFn, nowFn);
      const pollResponse = await fetchFn(pollUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${freshToken}` }
      });
      if (!pollResponse.ok) {
        const bodySnippet = await pollResponse.text().catch(() => "");
        throw new PodcastCloudRunAsrError(
          "failed",
          `Cloud Run execution poll failed with HTTP ${pollResponse.status} (${pollPath})${bodySnippet ? `: ${bodySnippet.slice(0, 200)}` : ""}`
        );
      }
      const pollData = await pollResponse.json();
      initialCheck = evaluateExecutionStatus(pollData);
    }

    if (typeof initialCheck === "object" && "failed" in initialCheck) {
      throw new PodcastCloudRunAsrError("failed", initialCheck.failed);
    }

    const freshToken = await mintGoogleAccessToken(config.serviceAccount, fetchFn, nowFn);
    const output = await downloadJsonFromGcs(config.bucketName, outputObject, freshToken, fetchFn);
    const text = typeof output?.text === "string" ? output.text.trim() : "";
    if (!text) {
      throw new PodcastCloudRunAsrError("empty", "Cloud Run podcast transcript is empty");
    }

    return {
      text,
      language: typeof output?.language === "string" ? output.language : undefined,
      durationSec: typeof output?.durationSec === "number" ? output.durationSec : undefined,
      model: typeof output?.model === "string" ? output.model : undefined,
      executionName: pollPath
    };
  } finally {
    if (uploadedInput) {
      const cleanupToken = await mintGoogleAccessToken(config.serviceAccount, fetchFn, nowFn).catch(() => accessToken);
      await Promise.all([
        deleteFromGcsBestEffort(config.bucketName, inputObject, cleanupToken, fetchFn),
        deleteFromGcsBestEffort(config.bucketName, outputObject, cleanupToken, fetchFn)
      ]);
    }
  }
}
