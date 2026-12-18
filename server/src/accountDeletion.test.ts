import assert from "node:assert/strict";
import test from "node:test";
import {
  handleAccountDeletion,
  type AccountDeletionLogger,
  type AccountDeletionResponse
} from "./accountDeletion.js";
import { AppleAuthRevocationError, createAccountAppleRevoker } from "./appleAuthRevocation.js";
import { deleteUser } from "./store.js";

class TestResponse implements AccountDeletionResponse {
  statusCode = 200;
  body: unknown;

  status(code: number): AccountDeletionResponse {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): unknown {
    this.body = body;
    return this;
  }
}

function silentLogger(): AccountDeletionLogger {
  return {
    error: () => undefined,
    log: () => undefined
  };
}

test("deleteUser removes sync metadata before the User in one idempotent transaction", async () => {
  const operations: string[] = [];
  let syncLogRows = 2;
  let tombstoneRows = 3;
  let userRows = 1;
  let transactionCount = 0;

  const transaction = {
    $queryRaw: async <T = unknown>() => {
      operations.push("lock");
      return [{ locked: 1 }] as T;
    },
    accountDeletionMarker: {
      upsert: async ({ where, create }: {
        where: { userId: string };
        create: { userId: string };
      }) => {
        assert.equal(where.userId, "user-1");
        assert.equal(create.userId, "user-1");
        operations.push("marker");
        return { userId: "user-1" };
      }
    },
    syncLog: {
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        assert.equal(where.userId, "user-1");
        operations.push("syncLog");
        const count = syncLogRows;
        syncLogRows = 0;
        return { count };
      }
    },
    hardDeleteTombstone: {
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        assert.equal(where.userId, "user-1");
        operations.push("hardDeleteTombstone");
        const count = tombstoneRows;
        tombstoneRows = 0;
        return { count };
      }
    },
    user: {
      deleteMany: async ({ where }: { where: { id: string } }) => {
        assert.equal(where.id, "user-1");
        operations.push("user");
        const count = userRows;
        userRows = 0;
        return { count };
      }
    }
  };
  const database = {
    async $transaction<T>(operation: (value: typeof transaction) => Promise<T>): Promise<T> {
      transactionCount += 1;
      return operation(transaction);
    }
  };

  await deleteUser("user-1", database);
  await deleteUser("user-1", database);

  assert.equal(transactionCount, 2);
  assert.deepEqual(operations, [
    "lock",
    "marker",
    "syncLog",
    "hardDeleteTombstone",
    "user",
    "lock",
    "marker",
    "syncLog",
    "hardDeleteTombstone",
    "user"
  ]);
  assert.equal(syncLogRows, 0);
  assert.equal(tombstoneRows, 0);
  assert.equal(userRows, 0);
});

test("account deletion returns success only after business data and Auth are both deleted", async () => {
  const response = new TestResponse();
  const operations: string[] = [];

  await handleAccountDeletion({ userId: "user-1" }, response, {
    deleteBusinessData: async () => { operations.push("business"); },
    deleteAuthUser: async () => {
      operations.push("auth");
      return { error: null };
    },
    onBusinessDataDeleted: () => { operations.push("cache"); },
    logger: silentLogger()
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { success: true });
  assert.deepEqual(operations, ["business", "cache", "auth"]);
});

test("account deletion does not report success when Supabase Auth deletion fails", async () => {
  const response = new TestResponse();
  let businessDeletionCount = 0;

  await handleAccountDeletion({ userId: "user-1" }, response, {
    deleteBusinessData: async () => { businessDeletionCount += 1; },
    deleteAuthUser: async () => ({ error: new Error("Supabase unavailable") }),
    logger: silentLogger()
  });

  assert.equal(businessDeletionCount, 1);
  assert.equal(response.statusCode, 502);
  assert.deepEqual(response.body, {
    error: "Failed to delete account",
    code: "ACCOUNT_AUTH_DELETE_FAILED",
    retryable: true
  });
  assert.notDeepEqual(response.body, { success: true });
});

test("account deletion treats a thrown Supabase Auth error as retryable failure", async () => {
  const response = new TestResponse();

  await handleAccountDeletion({ userId: "user-1" }, response, {
    deleteBusinessData: async () => undefined,
    deleteAuthUser: async () => { throw new Error("network failure"); },
    logger: silentLogger()
  });

  assert.equal(response.statusCode, 502);
  assert.deepEqual(response.body, {
    error: "Failed to delete account",
    code: "ACCOUNT_AUTH_DELETE_FAILED",
    retryable: true
  });
});

test("a retry after Auth failure safely repeats business deletion and can complete", async () => {
  let businessDeletionCount = 0;
  let authDeletionCount = 0;
  const dependencies = {
    deleteBusinessData: async () => { businessDeletionCount += 1; },
    deleteAuthUser: async () => {
      authDeletionCount += 1;
      return { error: authDeletionCount === 1 ? new Error("temporary failure") : null };
    },
    logger: silentLogger()
  };

  const firstResponse = new TestResponse();
  await handleAccountDeletion({ userId: "user-1" }, firstResponse, dependencies);
  assert.equal(firstResponse.statusCode, 502);

  const retryResponse = new TestResponse();
  await handleAccountDeletion({ userId: "user-1" }, retryResponse, dependencies);

  assert.equal(businessDeletionCount, 2);
  assert.equal(authDeletionCount, 2);
  assert.equal(retryResponse.statusCode, 200);
  assert.deepEqual(retryResponse.body, { success: true });
});

test("account deletion does not call Auth when the business-data transaction fails", async () => {
  const response = new TestResponse();
  let authCalled = false;

  await handleAccountDeletion({ userId: "user-1" }, response, {
    deleteBusinessData: async () => { throw new Error("database unavailable"); },
    deleteAuthUser: async () => {
      authCalled = true;
      return { error: null };
    },
    logger: silentLogger()
  });

  assert.equal(authCalled, false);
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: "Failed to delete account",
    code: "ACCOUNT_DATA_DELETE_FAILED",
    retryable: true
  });
});

test("account deletion revokes Apple authorization before deleting business data and Auth", async () => {
  const response = new TestResponse();
  const operations: string[] = [];

  await handleAccountDeletion(
    {
      userId: "user-apple-1",
      body: { appleAuthorizationCode: "apple-auth-code-xyz" }
    },
    response,
    {
      revokeAppleAuthorization: async ({ userId, authorizationCode }) => {
        assert.equal(userId, "user-apple-1");
        assert.equal(authorizationCode, "apple-auth-code-xyz");
        operations.push("apple_revoke");
      },
      deleteBusinessData: async () => { operations.push("business"); },
      onBusinessDataDeleted: () => { operations.push("cache"); },
      deleteAuthUser: async () => {
        operations.push("auth");
        return { error: null };
      },
      logger: silentLogger()
    }
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { success: true });
  assert.deepEqual(operations, ["apple_revoke", "business", "cache", "auth"]);
});

test("account deletion aborts before deleting data when Apple revocation fails", async () => {
  const response = new TestResponse();
  let businessCalled = false;
  let authCalled = false;

  await handleAccountDeletion(
    {
      userId: "user-apple-1",
      body: { appleAuthorizationCode: "expired-code" }
    },
    response,
    {
      revokeAppleAuthorization: async () => {
        throw new AppleAuthRevocationError(
          "APPLE_TOKEN_EXCHANGE_FAILED",
          "Apple token exchange failed with status 400 (invalid_grant)",
          { statusCode: 502, retryable: true }
        );
      },
      deleteBusinessData: async () => { businessCalled = true; },
      deleteAuthUser: async () => {
        authCalled = true;
        return { error: null };
      },
      logger: silentLogger()
    }
  );

  assert.equal(businessCalled, false);
  assert.equal(authCalled, false);
  assert.equal(response.statusCode, 502);
  assert.deepEqual(response.body, {
    error: "Failed to revoke Sign in with Apple authorization",
    code: "ACCOUNT_APPLE_REVOKE_FAILED",
    retryable: true
  });
});

test("account deletion returns 503 when Apple code is sent but server revocation credentials are missing", async () => {
  const response = new TestResponse();
  let businessCalled = false;

  await handleAccountDeletion(
    {
      userId: "user-apple-1",
      body: { appleAuthorizationCode: "fresh-code" }
    },
    response,
    {
      revokeAppleAuthorization: async () => {
        throw new AppleAuthRevocationError(
          "APPLE_REVOKE_NOT_CONFIGURED",
          "Not configured",
          { statusCode: 503, retryable: true }
        );
      },
      deleteBusinessData: async () => { businessCalled = true; },
      deleteAuthUser: async () => ({ error: null }),
      logger: silentLogger()
    }
  );

  assert.equal(businessCalled, false);
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, {
    error: "Apple Sign-In revocation is not configured",
    code: "ACCOUNT_APPLE_REVOKE_NOT_CONFIGURED",
    retryable: true
  });
});

test("account deletion rejects malformed appleAuthorizationCode before touching data", async () => {
  const response = new TestResponse();
  let businessCalled = false;

  await handleAccountDeletion(
    {
      userId: "user-apple-1",
      body: { appleAuthorizationCode: "   " }
    },
    response,
    {
      deleteBusinessData: async () => { businessCalled = true; },
      deleteAuthUser: async () => ({ error: null }),
      logger: silentLogger()
    }
  );

  assert.equal(businessCalled, false);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: "Invalid account deletion payload",
    code: "ACCOUNT_DELETE_INVALID_PAYLOAD",
    retryable: false
  });
});

test("Apple lookup failures and wrong identities never revoke or delete anything", async () => {
  type Lookup = Parameters<typeof createAccountAppleRevoker>[0];
  const valid = { id: "a", identities: [{ provider: "apple", id: "apple-a" }] };
  const cases: [Lookup, number][] = [
    [async () => { throw new Error("offline"); }, 503],
    [async () => ({ data: { user: valid }, error: new Error("failed") }), 503],
    [async () => ({ data: null, error: null }), 503],
    [async () => ({ data: { user: { ...valid, id: "b" } }, error: null }), 503],
    [async () => ({ data: { user: { id: "a", identities: [] } }, error: null }), 503],
    [async () => ({ data: { user: { id: "a", identities: [{ provider: "apple" }] } }, error: null }), 503],
    [async () => ({ data: { user: { id: "a", identities: [{ provider: "google" }] } }, error: null }), 400]
  ];
  for (const [lookup, status] of cases) {
    const response = new TestResponse();
    const calls: string[] = [];
    await handleAccountDeletion({ userId: "a", body: { appleAuthorizationCode: "code" } }, response, {
      revokeAppleAuthorization: createAccountAppleRevoker(lookup, async () => { calls.push("revoke"); }),
      deleteBusinessData: async () => { calls.push("delete"); },
      deleteAuthUser: async () => { calls.push("auth"); return { error: null }; },
      logger: silentLogger()
    });
    assert.equal(response.statusCode, status);
    assert.equal((response.body as { retryable: boolean }).retryable, status === 503);
    assert.deepEqual(calls, []);
  }
});

test("only Apple code requests look up identity and revoke before deletion", async () => {
  for (const apple of [false, true]) {
    const response = new TestResponse();
    const calls: string[] = [];
    await handleAccountDeletion({ userId: "a", body: apple ? { appleAuthorizationCode: "code" } : undefined }, response, {
      revokeAppleAuthorization: createAccountAppleRevoker(async id => {
        calls.push("lookup");
        return { data: { user: { id, identities: [{ provider: "apple", id: "apple-a" }] } }, error: null };
      }, async params => {
        assert.deepEqual(params.expectedAppleSubs, ["apple-a"]);
        calls.push("revoke");
      }),
      deleteBusinessData: async () => { calls.push("delete"); },
      deleteAuthUser: async () => { calls.push("auth"); return { error: null }; },
      logger: silentLogger()
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls, apple ? ["lookup", "revoke", "delete", "auth"] : ["delete", "auth"]);
  }
});
