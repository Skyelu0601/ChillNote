import fetch from "node-fetch";
import { decodeJwt, importPKCS8, SignJWT } from "jose";

const APPLE_TOKEN_ENDPOINT = "https://appleid.apple.com/auth/token";
const APPLE_REVOKE_ENDPOINT = "https://appleid.apple.com/auth/revoke";
const APPLE_AUDIENCE = "https://appleid.apple.com";
const APPLE_CLIENT_SECRET_TTL_SECONDS = 300;
const APPLE_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_APPLE_CLIENT_ID = "com.sponteoai.chillnote";

export type AppleRevocationErrorCode =
  | "APPLE_REVOKE_NOT_CONFIGURED"
  | "APPLE_INVALID_CLIENT_ID"
  | "APPLE_IDENTITY_UNAVAILABLE"
  | "APPLE_IDENTITY_MISMATCH"
  | "APPLE_TOKEN_EXCHANGE_FAILED"
  | "APPLE_REVOKE_FAILED";

export class AppleAuthRevocationError extends Error {
  readonly code: AppleRevocationErrorCode;
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(
    code: AppleRevocationErrorCode,
    message: string,
    options: { statusCode: number; retryable: boolean }
  ) {
    super(message);
    this.name = "AppleAuthRevocationError";
    this.code = code;
    this.statusCode = options.statusCode;
    this.retryable = options.retryable;
  }
}

export interface AppleRevocationConfig {
  clientId: string;
  allowedClientIds: Set<string>;
  teamId: string;
  keyId: string;
  privateKey: string;
}

export interface AppleRevocationFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export type AppleRevocationFetch = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  }
) => Promise<AppleRevocationFetchResponse>;

export interface RevokeAppleAuthorizationParams {
  authorizationCode: string;
  clientId?: string;
  expectedAppleSubs?: string[];
}

export interface RevokeAppleAuthorizationOptions {
  config?: AppleRevocationConfig;
  fetchImpl?: AppleRevocationFetch;
  nowSeconds?: () => number;
  timeoutMs?: number;
}

export function normalizePrivateKeyPem(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    return "";
  }
  const normalizedNewlines = trimmed.replace(/\\n/g, "\n").trim();
  if (normalizedNewlines.includes("-----BEGIN ")) {
    return normalizedNewlines;
  }

  try {
    const decoded = Buffer.from(normalizedNewlines, "base64").toString("utf8").trim();
    if (decoded.includes("-----BEGIN ")) {
      return decoded;
    }
  } catch {
    // Fall through and let importPKCS8 reject malformed key material.
  }

  return normalizedNewlines;
}

export function readAppleRevocationConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): AppleRevocationConfig {
  const clientId = env.APPLE_CLIENT_ID?.trim()
    || env.APNS_BUNDLE_ID?.trim()
    || DEFAULT_APPLE_CLIENT_ID;
  const allowedClientIds = new Set<string>([clientId]);

  const webClientId = env.APPLE_WEB_CLIENT_ID?.trim();
  if (webClientId) {
    allowedClientIds.add(webClientId);
  }
  const extraClientIds = (env.APPLE_ALLOWED_CLIENT_IDS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of extraClientIds) {
    allowedClientIds.add(entry);
  }

  const teamId = env.APPLE_TEAM_ID?.trim() || env.APNS_TEAM_ID?.trim() || "";
  const keyId = env.APPLE_SIGN_IN_KEY_ID?.trim() || env.APPLE_KEY_ID?.trim() || "";
  const privateKey = normalizePrivateKeyPem(
    env.APPLE_SIGN_IN_PRIVATE_KEY ?? env.APPLE_PRIVATE_KEY
  );

  return {
    clientId,
    allowedClientIds,
    teamId,
    keyId,
    privateKey
  };
}

export function isAppleRevocationConfigured(config: AppleRevocationConfig): boolean {
  return Boolean(config.clientId && config.teamId && config.keyId && config.privateKey);
}

export async function createAppleClientSecret(params: {
  clientId: string;
  teamId: string;
  keyId: string;
  privateKey: string;
  nowSeconds?: number;
}): Promise<string> {
  const issuedAt = Math.floor(params.nowSeconds ?? Date.now() / 1000);
  const key = await importPKCS8(params.privateKey, "ES256");

  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: params.keyId })
    .setIssuer(params.teamId)
    .setSubject(params.clientId)
    .setAudience(APPLE_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + APPLE_CLIENT_SECRET_TTL_SECONDS)
    .sign(key);
}

export function extractAppleSubsFromSupabaseUser(user: {
  identities?: Array<{
    provider?: string | null;
    id?: string | null;
    identity_data?: Record<string, unknown> | null;
  }> | null;
} | null | undefined): string[] {
  if (!user?.identities?.length) {
    return [];
  }

  const subs = new Set<string>();
  for (const identity of user.identities) {
    if ((identity.provider ?? "").toLowerCase() !== "apple") {
      continue;
    }
    const id = typeof identity.id === "string" ? identity.id.trim() : "";
    if (id) {
      subs.add(id);
    }
    const dataSub = typeof identity.identity_data?.sub === "string"
      ? identity.identity_data.sub.trim()
      : "";
    if (dataSub) {
      subs.add(dataSub);
    }
  }
  return Array.from(subs);
}

function identityUnavailable(): AppleAuthRevocationError {
  return new AppleAuthRevocationError(
    "APPLE_IDENTITY_UNAVAILABLE", "Apple identity lookup unavailable",
    { statusCode: 503, retryable: true }
  );
}

type AppleIdentityUser = NonNullable<Parameters<typeof extractAppleSubsFromSupabaseUser>[0]> & { id: string };

export function createAccountAppleRevoker(
  lookup: (userId: string) => Promise<{ data: { user: AppleIdentityUser | null } | null; error: unknown }>,
  revoke = revokeAppleAuthorizationCode
) {
  return async ({ userId, authorizationCode, clientId }: {
    userId: string; authorizationCode: string; clientId?: string;
  }): Promise<void> => {
    // Never exchange a single-use code until the authenticated account is verified.
    let result: Awaited<ReturnType<typeof lookup>>;
    try {
      result = await lookup(userId);
    } catch {
      throw identityUnavailable();
    }
    const user = result.data?.user;
    if (result.error || !user || user.id.toLowerCase() !== userId.toLowerCase() || !user.identities?.length) {
      throw identityUnavailable();
    }
    const expectedAppleSubs = extractAppleSubsFromSupabaseUser(user);
    if (!expectedAppleSubs.length) {
      if (user.identities.some(identity => identity.provider?.toLowerCase() === "apple")) {
        throw identityUnavailable();
      }
      throw new AppleAuthRevocationError(
        "APPLE_IDENTITY_MISMATCH", "No matching Apple identity",
        { statusCode: 400, retryable: false }
      );
    }
    await revoke({ authorizationCode, clientId, expectedAppleSubs });
  };
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function safeAppleErrorCode(rawBody: string): string | null {
  const parsed = parseJsonObject(rawBody);
  const code = typeof parsed?.error === "string" ? parsed.error.trim() : "";
  return code || null;
}

function decodeAppleIdTokenSub(idToken: string): string | null {
  try {
    const payload = decodeJwt(idToken);
    return typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
  } catch {
    return null;
  }
}

async function postFormWithTimeout(
  url: string,
  form: URLSearchParams,
  fetchImpl: AppleRevocationFetch,
  timeoutMs: number
): Promise<AppleRevocationFetchResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form.toString(),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function revokeAppleAuthorizationCode(
  params: RevokeAppleAuthorizationParams,
  options: RevokeAppleAuthorizationOptions = {}
): Promise<void> {
  const authorizationCode = params.authorizationCode.trim();
  if (!authorizationCode) {
    throw new AppleAuthRevocationError(
      "APPLE_TOKEN_EXCHANGE_FAILED",
      "Apple authorization code is required",
      { statusCode: 400, retryable: false }
    );
  }

  const config = options.config ?? readAppleRevocationConfigFromEnv();
  if (!isAppleRevocationConfigured(config)) {
    throw new AppleAuthRevocationError(
      "APPLE_REVOKE_NOT_CONFIGURED",
      "Apple Sign-In token revocation credentials are not configured on the server",
      { statusCode: 503, retryable: true }
    );
  }

  const expectedSubs = (params.expectedAppleSubs ?? []).map(entry => entry.trim()).filter(Boolean);
  if (!expectedSubs.length) throw identityUnavailable();

  const clientId = params.clientId?.trim() || config.clientId;
  if (!config.allowedClientIds.has(clientId)) {
    throw new AppleAuthRevocationError(
      "APPLE_INVALID_CLIENT_ID",
      "Unsupported Apple client_id",
      { statusCode: 400, retryable: false }
    );
  }

  let clientSecret: string;
  try {
    clientSecret = await createAppleClientSecret({
      clientId,
      teamId: config.teamId,
      keyId: config.keyId,
      privateKey: config.privateKey,
      nowSeconds: options.nowSeconds?.()
    });
  } catch {
    throw new AppleAuthRevocationError(
      "APPLE_REVOKE_NOT_CONFIGURED",
      "Failed to sign Apple client secret",
      { statusCode: 503, retryable: true }
    );
  }

  const fetchImpl: AppleRevocationFetch = options.fetchImpl ?? ((url, init) =>
    fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: init.signal as never
    })
  );
  const timeoutMs = options.timeoutMs ?? APPLE_REQUEST_TIMEOUT_MS;

  let tokenResponse: AppleRevocationFetchResponse;
  let tokenRawBody: string;
  try {
    tokenResponse = await postFormWithTimeout(
      APPLE_TOKEN_ENDPOINT,
      new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: authorizationCode,
        grant_type: "authorization_code"
      }),
      fetchImpl,
      timeoutMs
    );
    tokenRawBody = await tokenResponse.text();
  } catch (error) {
    const reason = error instanceof Error ? error.name : "NetworkError";
    throw new AppleAuthRevocationError(
      "APPLE_TOKEN_EXCHANGE_FAILED",
      `Apple token exchange request failed (${reason})`,
      { statusCode: 502, retryable: true }
    );
  }

  if (!tokenResponse.ok) {
    const appleError = safeAppleErrorCode(tokenRawBody);
    throw new AppleAuthRevocationError(
      "APPLE_TOKEN_EXCHANGE_FAILED",
      `Apple token exchange failed with status ${tokenResponse.status}${appleError ? ` (${appleError})` : ""}`,
      { statusCode: 502, retryable: true }
    );
  }

  const tokenPayload = parseJsonObject(tokenRawBody);
  const refreshToken = typeof tokenPayload?.refresh_token === "string"
    ? tokenPayload.refresh_token.trim()
    : "";
  const accessToken = typeof tokenPayload?.access_token === "string"
    ? tokenPayload.access_token.trim()
    : "";
  const idToken = typeof tokenPayload?.id_token === "string"
    ? tokenPayload.id_token.trim()
    : "";

  const tokenSub = idToken ? decodeAppleIdTokenSub(idToken) : null;
  if (!tokenSub || !expectedSubs.includes(tokenSub)) {
    throw new AppleAuthRevocationError(
      "APPLE_IDENTITY_MISMATCH",
      "Apple authorization code does not match the signed-in account",
      { statusCode: 400, retryable: false }
    );
  }

  const tokenToRevoke = refreshToken || accessToken;
  const tokenTypeHint = refreshToken ? "refresh_token" : "access_token";
  if (!tokenToRevoke) {
    throw new AppleAuthRevocationError(
      "APPLE_TOKEN_EXCHANGE_FAILED",
      "Apple token exchange returned no revocable token",
      { statusCode: 502, retryable: true }
    );
  }

  let revokeResponse: AppleRevocationFetchResponse;
  let revokeRawBody: string;
  try {
    revokeResponse = await postFormWithTimeout(
      APPLE_REVOKE_ENDPOINT,
      new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: tokenToRevoke,
        token_type_hint: tokenTypeHint
      }),
      fetchImpl,
      timeoutMs
    );
    revokeRawBody = await revokeResponse.text();
  } catch (error) {
    const reason = error instanceof Error ? error.name : "NetworkError";
    throw new AppleAuthRevocationError(
      "APPLE_REVOKE_FAILED",
      `Apple token revocation request failed (${reason})`,
      { statusCode: 502, retryable: true }
    );
  }

  if (!revokeResponse.ok) {
    const appleError = safeAppleErrorCode(revokeRawBody);
    throw new AppleAuthRevocationError(
      "APPLE_REVOKE_FAILED",
      `Apple token revocation failed with status ${revokeResponse.status}${appleError ? ` (${appleError})` : ""}`,
      { statusCode: 502, retryable: true }
    );
  }
}
