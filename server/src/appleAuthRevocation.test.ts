import assert from "node:assert/strict";
import test from "node:test";
import { exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from "jose";
import {
  AppleAuthRevocationError,
  createAppleClientSecret,
  extractAppleSubsFromSupabaseUser,
  normalizePrivateKeyPem,
  readAppleRevocationConfigFromEnv,
  revokeAppleAuthorizationCode,
  type AppleRevocationConfig
} from "./appleAuthRevocation.js";

async function makeTestKeyPair() {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const pem = await exportPKCS8(privateKey);
  return { pem, publicKey, privateKey };
}

async function makeSignedTestIdToken(sub: string, privateKey: Awaited<ReturnType<typeof makeTestKeyPair>>["privateKey"]) {
  return new SignJWT({ sub })
    .setProtectedHeader({ alg: "ES256" })
    .setIssuer("https://appleid.apple.com")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

test("createAppleClientSecret produces a valid ES256 JWT with Apple claims", async () => {
  const { pem, publicKey } = await makeTestKeyPair();
  const jwt = await createAppleClientSecret({
    clientId: "com.sponteoai.chillnote",
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: pem,
    nowSeconds: 1_700_000_000
  });

  const verified = await jwtVerify(jwt, publicKey, {
    issuer: "TEAM123456",
    subject: "com.sponteoai.chillnote",
    audience: "https://appleid.apple.com",
    currentDate: new Date(1_700_000_010 * 1000)
  });

  assert.equal(verified.protectedHeader.alg, "ES256");
  assert.equal(verified.protectedHeader.kid, "KEY1234567");
  assert.equal(verified.payload.iat, 1_700_000_000);
  assert.equal(verified.payload.exp, 1_700_000_300);
});

test("normalizePrivateKeyPem supports escaped newlines and base64-encoded PEM", async () => {
  const { pem } = await makeTestKeyPair();
  const escaped = pem.replace(/\n/g, "\\n");
  const base64 = Buffer.from(pem, "utf8").toString("base64");

  assert.equal(normalizePrivateKeyPem(`"${escaped}"`), pem.trim());
  assert.equal(normalizePrivateKeyPem(base64), pem.trim());
});

test("readAppleRevocationConfigFromEnv falls back to APNS_TEAM_ID and supports aliases", () => {
  const config = readAppleRevocationConfigFromEnv({
    APPLE_CLIENT_ID: "com.sponteoai.chillnote",
    APNS_TEAM_ID: "TEAMAPNS99",
    APPLE_SIGN_IN_KEY_ID: "SIGNINKEY1",
    APPLE_SIGN_IN_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----",
    APPLE_WEB_CLIENT_ID: "com.sponteoai.chillnote.web"
  });

  assert.equal(config.clientId, "com.sponteoai.chillnote");
  assert.equal(config.teamId, "TEAMAPNS99");
  assert.equal(config.keyId, "SIGNINKEY1");
  assert.ok(config.privateKey.includes("\nabc\n"));
  assert.equal(config.allowedClientIds.has("com.sponteoai.chillnote"), true);
  assert.equal(config.allowedClientIds.has("com.sponteoai.chillnote.web"), true);
});

test("extractAppleSubsFromSupabaseUser collects apple identity id and identity_data.sub", () => {
  const subs = extractAppleSubsFromSupabaseUser({
    identities: [
      { provider: "google", id: "google-sub" },
      { provider: "apple", id: "001234.apple-id", identity_data: { sub: "001234.apple-sub" } }
    ]
  });

  assert.deepEqual(subs.sort(), ["001234.apple-id", "001234.apple-sub"]);
});

test("revokeAppleAuthorizationCode exchanges code and revokes refresh_token", async () => {
  const { pem, publicKey, privateKey } = await makeTestKeyPair();
  const idToken = await makeSignedTestIdToken("001234.apple-user", privateKey);
  const requests: Array<{ url: string; params: URLSearchParams }> = [];
  const config: AppleRevocationConfig = {
    clientId: "com.sponteoai.chillnote",
    allowedClientIds: new Set(["com.sponteoai.chillnote"]),
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: pem
  };

  await revokeAppleAuthorizationCode(
    {
      authorizationCode: "auth-code-123",
      expectedAppleSubs: ["001234.apple-user"]
    },
    {
      config,
      nowSeconds: () => 1_700_000_000,
      fetchImpl: async (url, init) => {
        const params = new URLSearchParams(init.body);
        requests.push({ url, params });

        if (url === "https://appleid.apple.com/auth/token") {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              access_token: "apple-access-token",
              refresh_token: "apple-refresh-token",
              id_token: idToken
            })
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => ""
        };
      }
    }
  );

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://appleid.apple.com/auth/token");
  assert.equal(requests[0].params.get("grant_type"), "authorization_code");
  assert.equal(requests[0].params.get("code"), "auth-code-123");
  assert.equal(requests[0].params.get("client_id"), "com.sponteoai.chillnote");

  const secret = requests[0].params.get("client_secret");
  assert.ok(secret);
  await jwtVerify(secret, publicKey, {
    issuer: "TEAM123456",
    subject: "com.sponteoai.chillnote",
    audience: "https://appleid.apple.com",
    currentDate: new Date(1_700_000_010 * 1000)
  });

  assert.equal(requests[1].url, "https://appleid.apple.com/auth/revoke");
  assert.equal(requests[1].params.get("token"), "apple-refresh-token");
  assert.equal(requests[1].params.get("token_type_hint"), "refresh_token");
  assert.equal(requests[1].params.get("client_id"), "com.sponteoai.chillnote");
});

test("revokeAppleAuthorizationCode rejects mismatched Apple sub before calling revoke", async () => {
  const { pem, privateKey } = await makeTestKeyPair();
  const idToken = await makeSignedTestIdToken("009999.other-user", privateKey);
  let revokeCalled = false;
  const config: AppleRevocationConfig = {
    clientId: "com.sponteoai.chillnote",
    allowedClientIds: new Set(["com.sponteoai.chillnote"]),
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: pem
  };

  await assert.rejects(
    () => revokeAppleAuthorizationCode(
      {
        authorizationCode: "auth-code-123",
        expectedAppleSubs: ["001234.expected-user"]
      },
      {
        config,
        fetchImpl: async (url) => {
          if (url === "https://appleid.apple.com/auth/revoke") {
            revokeCalled = true;
          }
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              refresh_token: "apple-refresh-token",
              id_token: idToken
            })
          };
        }
      }
    ),
    (error: unknown) =>
      error instanceof AppleAuthRevocationError
      && error.code === "APPLE_IDENTITY_MISMATCH"
      && error.statusCode === 400
  );

  assert.equal(revokeCalled, false);
});

test("revokeAppleAuthorizationCode fails with APPLE_REVOKE_NOT_CONFIGURED when keys are missing", async () => {
  await assert.rejects(
    () => revokeAppleAuthorizationCode(
      { authorizationCode: "auth-code-123" },
      {
        config: {
          clientId: "com.sponteoai.chillnote",
          allowedClientIds: new Set(["com.sponteoai.chillnote"]),
          teamId: "",
          keyId: "",
          privateKey: ""
        }
      }
    ),
    (error: unknown) =>
      error instanceof AppleAuthRevocationError
      && error.code === "APPLE_REVOKE_NOT_CONFIGURED"
      && error.statusCode === 503
  );
});

test("revokeAppleAuthorizationCode surfaces retryable error when Apple revoke endpoint fails", async () => {
  const { pem, privateKey } = await makeTestKeyPair();
  const idToken = await makeSignedTestIdToken("apple-user", privateKey);
  const config: AppleRevocationConfig = {
    clientId: "com.sponteoai.chillnote",
    allowedClientIds: new Set(["com.sponteoai.chillnote"]),
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: pem
  };

  await assert.rejects(
    () => revokeAppleAuthorizationCode(
      { authorizationCode: "auth-code-123", expectedAppleSubs: ["apple-user"] },
      {
        config,
        fetchImpl: async (url) => {
          if (url === "https://appleid.apple.com/auth/token") {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ access_token: "apple-access-token", id_token: idToken })
            };
          }
          return {
            ok: false,
            status: 400,
            text: async () => JSON.stringify({ error: "invalid_request" })
          };
        }
      }
    ),
    (error: unknown) =>
      error instanceof AppleAuthRevocationError
      && error.code === "APPLE_REVOKE_FAILED"
      && error.statusCode === 502
      && error.retryable === true
  );
});

test("empty expected Apple identity blocks even the token exchange", async () => {
  let called = false;
  await assert.rejects(revokeAppleAuthorizationCode({ authorizationCode: "code", expectedAppleSubs: [] }, {
    config: { clientId: "app", allowedClientIds: new Set(["app"]), teamId: "team", keyId: "key", privateKey: "unused" },
    fetchImpl: async () => { called = true; throw new Error("unexpected"); }
  }), { code: "APPLE_IDENTITY_UNAVAILABLE" });
  assert.equal(called, false);
});
