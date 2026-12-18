import { AppleAuthRevocationError } from "./appleAuthRevocation.js";

export interface AccountDeletionRequest {
  userId?: string;
  body?: unknown;
}

export interface AccountDeletionResponse {
  status(code: number): AccountDeletionResponse;
  json(body: unknown): unknown;
}

export interface AccountDeletionLogger {
  error(...values: unknown[]): void;
  log(...values: unknown[]): void;
}

export interface AccountDeletionDependencies {
  revokeAppleAuthorization?(params: {
    userId: string;
    authorizationCode: string;
    clientId?: string;
  }): Promise<void>;
  deleteBusinessData(userId: string): Promise<void>;
  deleteAuthUser(userId: string): Promise<{ error: unknown | null }>;
  onBusinessDataDeleted?(userId: string): void;
  logger?: AccountDeletionLogger;
}

type AccountDeletionErrorCode =
  | "ACCOUNT_DELETE_INVALID_PAYLOAD"
  | "ACCOUNT_APPLE_IDENTITY_MISMATCH"
  | "ACCOUNT_APPLE_REVOKE_NOT_CONFIGURED"
  | "ACCOUNT_APPLE_REVOKE_FAILED"
  | "ACCOUNT_DATA_DELETE_FAILED"
  | "ACCOUNT_AUTH_DELETE_FAILED";

const failureBody = (
  code: AccountDeletionErrorCode,
  options: { error?: string; retryable?: boolean } = {}
) => ({
  error: options.error ?? "Failed to delete account",
  code,
  retryable: options.retryable ?? true
});

interface ParsedAccountDeletionBody {
  appleAuthorizationCode?: string;
  appleClientId?: string;
}

function parseAccountDeletionBody(body: unknown): ParsedAccountDeletionBody | null {
  if (body === undefined || body === null) {
    return {};
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    return null;
  }

  const record = body as Record<string, unknown>;
  let appleAuthorizationCode: string | undefined;
  if ("appleAuthorizationCode" in record && record.appleAuthorizationCode !== undefined && record.appleAuthorizationCode !== null) {
    if (typeof record.appleAuthorizationCode !== "string") {
      return null;
    }
    const trimmed = record.appleAuthorizationCode.trim();
    if (!trimmed || trimmed.length > 2048) {
      return null;
    }
    appleAuthorizationCode = trimmed;
  }

  let appleClientId: string | undefined;
  if ("appleClientId" in record && record.appleClientId !== undefined && record.appleClientId !== null) {
    if (typeof record.appleClientId !== "string") {
      return null;
    }
    const trimmed = record.appleClientId.trim();
    if (!trimmed || trimmed.length > 256) {
      return null;
    }
    appleClientId = trimmed;
  }

  return {
    appleAuthorizationCode,
    appleClientId
  };
}

export async function handleAccountDeletion(
  request: AccountDeletionRequest,
  response: AccountDeletionResponse,
  dependencies: AccountDeletionDependencies
): Promise<void> {
  const userId = request.userId;
  const logger = dependencies.logger ?? console;

  if (!userId) {
    response.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parsedBody = parseAccountDeletionBody(request.body);
  if (!parsedBody) {
    response.status(400).json(
      failureBody("ACCOUNT_DELETE_INVALID_PAYLOAD", {
        error: "Invalid account deletion payload",
        retryable: false
      })
    );
    return;
  }

  if (parsedBody.appleAuthorizationCode) {
    if (!dependencies.revokeAppleAuthorization) {
      logger.error(`❌ [Backend] Apple revocation handler is not configured for user ${userId}`);
      response.status(503).json(
        failureBody("ACCOUNT_APPLE_REVOKE_NOT_CONFIGURED", {
          error: "Apple Sign-In revocation is not configured",
          retryable: true
        })
      );
      return;
    }

    try {
      // Revoke Sign in with Apple authorization before erasing business data or
      // Supabase Auth. If Apple rejects or times out, the user's account remains
      // intact and they can safely retry.
      await dependencies.revokeAppleAuthorization({
        userId,
        authorizationCode: parsedBody.appleAuthorizationCode,
        clientId: parsedBody.appleClientId
      });
    } catch (error) {
      logger.error(
        `❌ [Backend] Failed to revoke Sign in with Apple authorization for user ${userId}:`,
        error instanceof Error ? error.message : "UnknownError"
      );

      if (error instanceof AppleAuthRevocationError) {
        if (error.code === "APPLE_IDENTITY_UNAVAILABLE") {
          response.status(503).json(failureBody("ACCOUNT_APPLE_REVOKE_FAILED", {
            error: "Could not verify Apple identity",
            retryable: true
          }));
          return;
        }
        if (error.code === "APPLE_REVOKE_NOT_CONFIGURED") {
          response.status(503).json(
            failureBody("ACCOUNT_APPLE_REVOKE_NOT_CONFIGURED", {
              error: "Apple Sign-In revocation is not configured",
              retryable: true
            })
          );
          return;
        }
        if (error.code === "APPLE_IDENTITY_MISMATCH") {
          response.status(400).json(
            failureBody("ACCOUNT_APPLE_IDENTITY_MISMATCH", {
              error: "Apple account does not match signed-in account",
              retryable: false
            })
          );
          return;
        }
        if (error.code === "APPLE_INVALID_CLIENT_ID") {
          response.status(400).json(
            failureBody("ACCOUNT_DELETE_INVALID_PAYLOAD", {
              error: "Unsupported Apple client identifier",
              retryable: false
            })
          );
          return;
        }
      }

      response.status(502).json(
        failureBody("ACCOUNT_APPLE_REVOKE_FAILED", {
          error: "Failed to revoke Sign in with Apple authorization",
          retryable: true
        })
      );
      return;
    }
  }

  try {
    // Delete database data first. If the external Auth deletion then fails,
    // the still-valid session can call this endpoint again; database deletion
    // is transactional and idempotent, so that retry is safe.
    await dependencies.deleteBusinessData(userId);
  } catch (error) {
    logger.error(`❌ [Backend] Failed to delete business data for user ${userId}:`, error);
    response.status(500).json(failureBody("ACCOUNT_DATA_DELETE_FAILED"));
    return;
  }

  try {
    dependencies.onBusinessDataDeleted?.(userId);
  } catch (error) {
    // Cache cleanup must never turn an otherwise retryable deletion into an
    // unrecoverable state. The persistent business data is already gone.
    logger.error(`⚠️ [Backend] Failed to clear deleted-user cache ${userId}:`, error);
  }

  let authError: unknown | null = null;
  try {
    const result = await dependencies.deleteAuthUser(userId);
    authError = result.error;
  } catch (error) {
    authError = error;
  }

  if (authError) {
    logger.error(`❌ [Backend] Failed to delete Supabase Auth user ${userId}:`, authError);
    response.status(502).json(failureBody("ACCOUNT_AUTH_DELETE_FAILED"));
    return;
  }

  logger.log(`🗑️ [Backend] Deleted user account: ${userId}`);
  response.json({ success: true });
}
