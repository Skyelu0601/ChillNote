// Read-only report. Usage: node scripts/mediaImportUsageReport.mjs <since-ISO> [until-ISO]
// Counts acquisition attempts separately from paid model calls. No body/URL reads.
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/package.json");
require("dotenv").config({ path: ".env" });
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const since = new Date(process.argv[2]), until = process.argv[3] ? new Date(process.argv[3]) : new Date();
if (!Number.isFinite(+since) || !Number.isFinite(+until) || since >= until) throw new Error("Provide a valid since/until ISO interval");
try {
  const groups = await db.$queryRaw`
    WITH attempts AS (
      SELECT m.id, m.method, m.transport, m.feature, m.status, m."requestId",
        COUNT(a.id)::int AS calls,
        COUNT(a.id) FILTER (WHERE a."estimatedCostUSD" IS NULL)::int AS unknown_calls,
        COALESCE(SUM(a."inputTokens"), 0)::bigint AS input_tokens,
        COALESCE(SUM(a."outputTokens"), 0)::bigint AS output_tokens,
        COALESCE(SUM(a."estimatedCostUSD"), 0)::float8 AS known_usd,
        COALESCE(SUM(a."estimatedCostUSD") FILTER (WHERE a.phase = 'media_transcription'), 0)::float8 AS transcription_usd,
        COALESCE(SUM(a."estimatedCostUSD") FILTER (WHERE a.phase = 'media_text_polish'), 0)::float8 AS polish_usd
      FROM "MediaImportUsage" m LEFT JOIN "AIUsage" a ON a."mediaImportId" = m.id
      WHERE m."createdAt" >= ${since} AND m."createdAt" < ${until}
      GROUP BY m.id
    )
    SELECT method, transport, feature, COUNT(*)::int AS attempts,
      COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
      COUNT(*) FILTER (WHERE status = 'started')::int AS pending,
      COUNT(DISTINCT "requestId")::int AS distinct_request_ids,
      SUM(calls)::int AS model_calls, SUM(unknown_calls)::int AS unknown_cost_calls,
      SUM(input_tokens)::bigint AS input_tokens, SUM(output_tokens)::bigint AS output_tokens,
      SUM(known_usd)::float8 AS known_cost_usd,
      CASE WHEN SUM(unknown_calls) > 0 OR COUNT(*) FILTER (WHERE status = 'started') > 0
        THEN NULL ELSE SUM(known_usd)::float8 END AS estimated_cost_usd,
      SUM(transcription_usd)::float8 AS known_transcription_cost_usd,
      SUM(polish_usd)::float8 AS known_polish_cost_usd
    FROM attempts GROUP BY method, transport, feature ORDER BY known_cost_usd DESC, attempts DESC`;
  const unclassified = await db.$queryRaw`
    SELECT feature, COUNT(*)::int AS model_calls,
      COUNT(*) FILTER (WHERE "estimatedCostUSD" IS NULL)::int AS unknown_cost_calls,
      COALESCE(SUM("estimatedCostUSD"), 0)::float8 AS known_cost_usd
    FROM "AIUsage" WHERE "createdAt" >= ${since} AND "createdAt" < ${until}
      AND "mediaImportId" IS NULL
      AND feature IN ('link_import', 'free_tools', '/ai/media-link-transcript', '/ai/tiktok-transcript')
    GROUP BY feature`;
  console.log(JSON.stringify({ since, until, currency: "USD", costType: "estimated_gemini_only",
    notes: ["attempts include retries; not unique videos", "completed means transcription acquired, not final note saved",
      "costs include all linked transcription/polishing calls for attempts started in interval",
      "unknown costs and pending attempts are not free", "unclassified may include historic media or ordinary web imports",
      "download/extraction CPU, bandwidth and third-party charges are not included"], groups, unclassified
  }, (_, value) => typeof value === "bigint" ? value.toString() : value, 2));
} finally { await db.$disconnect(); }
