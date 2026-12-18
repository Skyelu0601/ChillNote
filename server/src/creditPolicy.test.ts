import assert from "node:assert/strict";
import test from "node:test";
import {
  isLinkImportCreditAlreadyAuthorized,
  resolveCreditCosts
} from "./creditPolicy.js";
import { refundLinkImportCredits } from "./linkImportJobs.js";

test("default credit costs use reduced per-action pricing with 50 initial credits", () => {
  assert.deepEqual(resolveCreditCosts({}), {
    import: 5,
    voice: 4,
    agent_recipe: 2,
    chat: 1
  });
});

test("environment overrides still take precedence when positive integers", () => {
  assert.deepEqual(resolveCreditCosts({
    CREDIT_COST_IMPORT: "6",
    CREDIT_COST_VOICE: "0",
    CREDIT_COST_AGENT_RECIPE: "-1",
    CREDIT_COST_CHAT: "3"
  }), {
    import: 6,
    voice: 4,
    agent_recipe: 2,
    chat: 3
  });
});

test("link import authorization treats refunded jobs as requiring re-authorization on retry", () => {
  const now = new Date("2026-12-16T03:00:00Z");
  assert.equal(isLinkImportCreditAlreadyAuthorized(null), false);
  assert.equal(isLinkImportCreditAlreadyAuthorized({ creditAuthorizedAt: null, creditRefundedAt: null }), false);
  // Active authorization (including legacy pre-refund jobs) stays authorized.
  assert.equal(isLinkImportCreditAlreadyAuthorized({ creditAuthorizedAt: now, creditRefundedAt: null }), true);
  // Refunded job must charge again if retried later.
  assert.equal(isLinkImportCreditAlreadyAuthorized({ creditAuthorizedAt: now, creditRefundedAt: now }), false);
});

function createRefundTx(initial: {
  status: string;
  creditChargedAmount: number | null;
  creditRefundedAt: Date | null;
  balance: number;
}) {
  const state = { ...initial };
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(" ");
      if (sql.includes('UPDATE "LinkImportJob"')) {
        const now = values[0] as Date;
        if (
          state.status === "failed"
          && state.creditChargedAmount != null
          && state.creditChargedAmount > 0
          && state.creditRefundedAt == null
        ) {
          state.creditRefundedAt = now;
          return [{ creditChargedAmount: state.creditChargedAmount }];
        }
        return [];
      }
      if (sql.includes('UPDATE "UserCredits"')) {
        const amount = Number(values[0]);
        state.balance += amount;
        return [{ balance: state.balance }];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    }
  };
  return { tx: tx as unknown as Parameters<typeof refundLinkImportCredits>[0], state };
}

test("refundLinkImportCredits refunds exact charged amount once and stays idempotent", async () => {
  const now = new Date("2026-12-16T03:05:00Z");
  const { tx, state } = createRefundTx({
    status: "failed",
    creditChargedAmount: 5,
    creditRefundedAt: null,
    balance: 45
  });

  const first = await refundLinkImportCredits(tx, { jobId: "job-1", userId: "user-1", now });
  assert.deepEqual(first, { refundedAmount: 5, balance: 50 });
  assert.equal(state.balance, 50);
  assert.equal(state.creditRefundedAt, now);

  // A second call must be a no-op and never double refund.
  const second = await refundLinkImportCredits(tx, { jobId: "job-1", userId: "user-1", now });
  assert.deepEqual(second, { refundedAmount: 0, balance: null });
  assert.equal(state.balance, 50);
});

test("refundLinkImportCredits skips legacy jobs and pro jobs with null charged amount", async () => {
  const now = new Date("2026-12-16T03:05:00Z");
  const { tx, state } = createRefundTx({
    status: "failed",
    creditChargedAmount: null,
    creditRefundedAt: null,
    balance: 20
  });

  const result = await refundLinkImportCredits(tx, { jobId: "legacy-job", userId: "user-1", now });
  assert.deepEqual(result, { refundedAmount: 0, balance: null });
  assert.equal(state.balance, 20);
  assert.equal(state.creditRefundedAt, null);
});
