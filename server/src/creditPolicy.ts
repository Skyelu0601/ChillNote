export type CreditFeature = "voice" | "agent_recipe" | "chat" | "import";

export function positiveIntegerFromEnv(
  name: string,
  fallback: number,
  env: Record<string, string | undefined> = process.env
): number {
  const configuredValue = Number(env[name]);
  return Number.isInteger(configuredValue) && configuredValue > 0
    ? configuredValue
    : fallback;
}

// Keep initial free balance at 50 while making each action cheaper so users
// can finish multiple full workflows without requiring a client update.
export function resolveCreditCosts(
  env: Record<string, string | undefined> = process.env
): Record<CreditFeature, number> {
  return {
    voice: positiveIntegerFromEnv("CREDIT_COST_VOICE", 4, env),
    agent_recipe: positiveIntegerFromEnv("CREDIT_COST_AGENT_RECIPE", 2, env),
    import: positiveIntegerFromEnv("CREDIT_COST_IMPORT", 5, env),
    chat: positiveIntegerFromEnv("CREDIT_COST_CHAT", 1, env)
  };
}

export function isLinkImportCreditAlreadyAuthorized(row: {
  creditAuthorizedAt?: Date | null;
  creditRefundedAt?: Date | null;
} | null | undefined): boolean {
  return row?.creditAuthorizedAt != null && row?.creditRefundedAt == null;
}
