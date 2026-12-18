#!/usr/bin/env node
// Hourly production watchdog for ChillScript media transcription & AI cost.
// Read-only DB queries on aggregate metadata only (no note bodies, transcripts, or URLs).
// Silent when healthy; sends email via Amazon SES when thresholds are breached.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_THRESHOLDS = {
  stuckJobMinutes: 20,
  stuckJobMinCount: 2,
  stuckJobCriticalMinutes: 35,
  windowHoursFailure: 6,
  windowHoursChannel: 24,
  windowHoursCost: 24,
  platformFailureRules: {
    tiktok: { minTotal: 10, maxFailRate: 0.20, minFailedUsers: 3 },
    instagram: { minTotal: 5, maxFailRate: 0.25, minFailedUsers: 2 },
    youtube: { minTotal: 5, maxFailRate: 0.30, minFailedUsers: 2 },
    podcast: { minFailedCount: 2 }
  },
  tiktokApifyVideoMinCount: 5,
  tiktokApifyVideoMaxRatio: 0.15,
  instagramApifyMinTotal: 10,
  instagramApifyMaxRatio: 0.50,
  youtubeApifyMinTotal: 10,
  youtubeApifyMaxRatio: 0.85,
  podcastGeminiFallbackMinCount: 2,
  dailyGeminiCostMaxUsd: 5.0,
  singleImportCostMaxUsd: 0.15,
  cooldownMs: 6 * 60 * 60 * 1000
};

function severityRank(severity) {
  if (severity === "critical") return 3;
  if (severity === "high") return 2;
  return 1;
}

function pct(num, den) {
  if (!den) return "0.0%";
  return `${((num / den) * 100).toFixed(1)}%`;
}

function usd(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function evaluateWatchdogMetrics(snapshot, thresholds = DEFAULT_THRESHOLDS) {
  const alerts = [];

  // 1. Health check
  if (!snapshot.health?.ok) {
    alerts.push({
      key: "service_unhealthy",
      severity: "critical",
      title: "后端 API 健康检查失败",
      detail: snapshot.health?.error || `HTTP ${snapshot.health?.status ?? "unknown"}`,
      advice: "请立即登录服务器检查 pm2 list 与 pm2 logs chillnote。"
    });
  }

  // 2. Database connectivity
  if (snapshot.dbError) {
    alerts.push({
      key: "database_unreachable",
      severity: "critical",
      title: "生产数据库连接失败",
      detail: snapshot.dbError,
      advice: "检查服务器网络、Supabase 状态与 DATABASE_URL 配置。"
    });
    return alerts;
  }

  // 3. Stuck link import jobs
  const stuck = snapshot.stuckJobs ?? { count: 0, oldestMinutes: 0 };
  if (
    stuck.count >= thresholds.stuckJobMinCount
    || (stuck.count >= 1 && stuck.oldestMinutes >= thresholds.stuckJobCriticalMinutes)
  ) {
    alerts.push({
      key: "queue_stuck",
      severity: stuck.oldestMinutes >= thresholds.stuckJobCriticalMinutes ? "critical" : "high",
      title: `导入队列出现卡死/积压（${stuck.count} 条）`,
      detail: `当前有 ${stuck.count} 个 LinkImportJob 超过 ${thresholds.stuckJobMinutes} 分钟未推进，最久已卡住 ${Math.round(stuck.oldestMinutes)} 分钟。`,
      advice: "检查 LinkImportWorker 是否阻塞、yt-dlp/ffmpeg/Apify 是否超时挂起，必要时重启 pm2 chillnote。"
    });
  }

  // 4. Platform failure rates (6h window)
  for (const row of snapshot.platformFailures6h ?? []) {
    const platform = row.platform;
    const rule = thresholds.platformFailureRules?.[platform];
    if (!rule) continue;
    const total = Number(row.total || 0);
    const failed = Number(row.failed || 0);
    const failedUsers = Number(row.failedUsers ?? 0);
    const failRate = total > 0 ? failed / total : 0;
    const meetsMinUsers = typeof rule.minFailedUsers !== "number" || failedUsers >= rule.minFailedUsers;
    const breached = typeof rule.minFailedCount === "number"
      ? (failed >= rule.minFailedCount && meetsMinUsers)
      : (total >= rule.minTotal && failRate >= rule.maxFailRate && meetsMinUsers);

    if (breached) {
      const topErr = row.topErrors ? `；主要错误：${row.topErrors}` : "";
      const userHint = failedUsers > 0 ? `（涉及 ${failedUsers} 位用户）` : "";
      alerts.push({
        key: `platform_fail_${platform}`,
        severity: failRate >= 0.5 || platform === "tiktok" ? "high" : "medium",
        title: `${platform.toUpperCase()} 近 ${thresholds.windowHoursFailure} 小时失败率异常（${pct(failed, total)}）`,
        detail: `共 ${total} 条导入，失败 ${failed} 条${userHint}${topErr}。`,
        advice: "检查是否出现平台风控、yt-dlp 需更新、Apify 余额不足或 Cloud Run ASR 报错。"
      });
    }
  }

  // 5. Fallback ratio spikes (24h window)
  for (const row of snapshot.channelMix24h ?? []) {
    const platform = row.platform;
    const total = Number(row.totalCompleted || 0);
    const apifyVideo = Number(row.apifyNonOcrCompleted || 0);
    const apifyAll = Number(row.apifyCompleted || 0);
    const geminiChunks = Number(row.podcastGeminiCompleted || 0);

    if (platform === "tiktok") {
      const videoTotal = Number(row.nonOcrCompleted || 0);
      const ratio = videoTotal > 0 ? apifyVideo / videoTotal : 0;
      if (apifyVideo >= thresholds.tiktokApifyVideoMinCount && ratio >= thresholds.tiktokApifyVideoMaxRatio) {
        alerts.push({
          key: "fallback_spike_tiktok",
          severity: "medium",
          title: `TikTok 视频走 Apify 兜底占比飙升（${pct(apifyVideo, videoTotal)}）`,
          detail: `近 24 小时 TikTok 视频共成功 ${videoTotal} 条，其中 ${apifyVideo} 条回落到 Apify（平时接近 0%）。`,
          advice: "TikTok 主通道 yt-dlp 可能触发机房 IP 风控或需要升级 yt-dlp，持续放任会让单条成本翻倍。"
        });
      }
    } else if (platform === "instagram") {
      const ratio = total > 0 ? apifyAll / total : 0;
      if (total >= thresholds.instagramApifyMinTotal && ratio >= thresholds.instagramApifyMaxRatio) {
        alerts.push({
          key: "fallback_spike_instagram",
          severity: "medium",
          title: `Instagram 走 Apify 兜底占比过高（${pct(apifyAll, total)}）`,
          detail: `近 24 小时 Instagram 共成功 ${total} 条，其中 ${apifyAll} 条走了 Apify（平时约 15%）。`,
          advice: "服务器 IP 可能被 Instagram 严厉限流，关注 Apify 余额并评估是否调整策略。"
        });
      }
    } else if (platform === "youtube") {
      const ratio = total > 0 ? apifyAll / total : 0;
      if (total >= thresholds.youtubeApifyMinTotal && ratio >= thresholds.youtubeApifyMaxRatio) {
        alerts.push({
          key: "fallback_spike_youtube",
          severity: "medium",
          title: `YouTube 几乎全走 Apify 兜底（${pct(apifyAll, total)}）`,
          detail: `近 24 小时 YouTube 共成功 ${total} 条，其中 ${apifyAll} 条走了 Apify、仅 ${total - apifyAll} 条走了 yt-dlp。`,
          advice: "yt-dlp 对 YouTube 基本被拦截，可考虑把 YouTube 改为 Apify 优先或为 yt-dlp 配置 PO Token / 代理。"
        });
      }
    } else if (platform === "podcast") {
      if (geminiChunks >= thresholds.podcastGeminiFallbackMinCount) {
        alerts.push({
          key: "podcast_gemini_fallback",
          severity: "high",
          title: `播客频繁回落到 Gemini 分片转写（${geminiChunks} 次）`,
          detail: `近 24 小时有 ${geminiChunks} 次播客走了 Gemini 分片而不是 Cloud Run GPU。`,
          advice: "检查 Cloud Run GPU Job（chillscript-podcast-asr）日志、配额或服务账号权限，避免长播客烧钱/幻觉。"
        });
      }
    }
  }

  // 6. AI cost spikes
  const cost24h = Number(snapshot.aiCost24h?.totalUsd || 0);
  if (cost24h >= thresholds.dailyGeminiCostMaxUsd) {
    const breakdown = (snapshot.aiCost24h?.byFeature ?? [])
      .slice(0, 4)
      .map((item) => `${item.feature}: ${usd(item.usd)}`)
      .join(" / ");
    alerts.push({
      key: "ai_cost_24h_high",
      severity: cost24h >= thresholds.dailyGeminiCostMaxUsd * 2 ? "critical" : "high",
      title: `近 24 小时 Gemini 估算费用偏高（${usd(cost24h)}）`,
      detail: `已超过告警阈值 ${usd(thresholds.dailyGeminiCostMaxUsd)}${breakdown ? `；主要来源：${breakdown}` : ""}。`,
      advice: "核查是否有单账号高频调用或长音频转写异常。"
    });
  }

  const expensive = snapshot.expensiveImports6h ?? [];
  if (expensive.length > 0) {
    const maxItem = expensive[0];
    alerts.push({
      key: "single_import_cost_spike",
      severity: "high",
      title: `检测到单次转写异常高费（最高 ${usd(maxItem.costUsd)}）`,
      detail: `近 ${thresholds.windowHoursFailure} 小时内有 ${expensive.length} 次媒体导入单条费用 ≥ ${usd(thresholds.singleImportCostMaxUsd)}（最高：平台 ${maxItem.platform} / 通道 ${maxItem.transport ?? "unknown"} / ${maxItem.calls} 次调用 / 输出 ${maxItem.outputTokens} tokens / 估算 ${usd(maxItem.costUsd)}）。`,
      advice: "可能是长音频触发 Gemini 幻觉循环或 Cloud Run GPU 回落，请检查该次任务的模型输出量。"
    });
  }

  alerts.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  return alerts;
}

export function filterAlertsWithCooldown(alerts, previousState, nowMs, cooldownMs = DEFAULT_THRESHOLDS.cooldownMs) {
  const prevActive = previousState?.activeAlerts ?? {};
  const nextActive = {};
  const toNotify = [];

  for (const alert of alerts) {
    const prior = prevActive[alert.key];
    const shouldSend = !prior
      || severityRank(alert.severity) > severityRank(prior.severity)
      || (nowMs - Number(prior.lastNotifiedAt || 0)) >= cooldownMs;

    if (shouldSend) {
      toNotify.push(alert);
      nextActive[alert.key] = {
        severity: alert.severity,
        lastNotifiedAt: nowMs
      };
    } else {
      nextActive[alert.key] = prior;
    }
  }

  return {
    toNotify,
    nextState: {
      lastCheckedAt: new Date(nowMs).toISOString(),
      activeAlerts: nextActive
    }
  };
}

export function formatAlertEmail({ alerts, snapshot, isTest = false, generatedAt = new Date() }) {
  const cstTime = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(generatedAt);

  const highest = alerts[0]?.severity;
  const tag = isTest
    ? "[测试]"
    : highest === "critical"
      ? "[严重告警]"
      : highest === "high"
        ? "[告警]"
        : "[提醒]";

  const subject = isTest
    ? `${tag} ChillScript 自动巡检机器人已上线（当前健康快照）`
    : `${tag} ChillScript 线上巡检发现 ${alerts.length} 项异常：${alerts[0].title}`;

  const severityBadge = (sev) => {
    if (sev === "critical") return { label: "严重", color: "#b91c1c", bg: "#fee2e2" };
    if (sev === "high") return { label: "高", color: "#c2410c", bg: "#ffedd5" };
    return { label: "中", color: "#a16207", bg: "#fef9c3" };
  };

  const alertTextLines = alerts.length > 0
    ? alerts.map((a, idx) => `${idx + 1}. [${a.severity.toUpperCase()}] ${a.title}\n   详情：${a.detail}\n   建议：${a.advice}`).join("\n\n")
    : "当前未检测到异常，所有监控指标均在正常范围内。";

  const channelLines = (snapshot.channelMix24h ?? []).map((row) =>
    `- ${row.platform}: 成功 ${row.totalCompleted}（yt_dlp ${row.ytDlpCompleted} / apify ${row.apifyCompleted} / cloud_run ${row.cloudRunCompleted} / gemini_chunks ${row.podcastGeminiCompleted} / rss ${row.podcastRssCompleted}）`
  ).join("\n") || "- 近 24 小时暂无媒体导入记录";

  const failLines = (snapshot.platformFailures6h ?? []).map((row) =>
    `- ${row.platform}: 总计 ${row.total}，失败 ${row.failed}（${pct(row.failed, row.total)}）${row.topErrors ? ` [${row.topErrors}]` : ""}`
  ).join("\n") || "- 近 6 小时暂无媒体导入记录";

  const costBreakdown = (snapshot.aiCost24h?.byFeature ?? [])
    .slice(0, 5)
    .map((f) => `${f.feature}: ${usd(f.usd)} (${f.calls}次)`)
    .join(" | ") || "无";

  const text = [
    `ChillScript 线上自动巡检报告（${cstTime} 北京时间）`,
    "",
    isTest ? "这是一封测试邮件，用于确认你的 126 邮箱能正常收到告警通知。以后每小时自动巡检，平时完全静音，只有触发异常阈值才会发信。" : "检测到以下需要关注的异常：",
    "",
    alertTextLines,
    "",
    "--- 当前实时快照 ---",
    `API 健康检查：${snapshot.health?.ok ? "正常" : `异常 (${snapshot.health?.error || snapshot.health?.status})`}`,
    `队列卡死任务（>20m）：${snapshot.stuckJobs?.count ?? 0} 条`,
    `近 24 小时 Gemini 估算总费用：${usd(snapshot.aiCost24h?.totalUsd)}（${costBreakdown}）`,
    "",
    "近 6 小时各平台成功率：",
    failLines,
    "",
    "近 24 小时各平台通道分布：",
    channelLines
  ].join("\n");

  const alertsHtml = alerts.length > 0
    ? alerts.map((a) => {
        const badge = severityBadge(a.severity);
        return `
          <div style="border:1px solid #e5e7eb;border-left:4px solid ${badge.color};border-radius:8px;padding:12px 14px;margin-bottom:12px;background:#ffffff;">
            <div style="margin-bottom:6px;">
              <span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;color:${badge.color};background:${badge.bg};margin-right:8px;">${badge.label}</span>
              <strong style="font-size:15px;color:#111827;">${escapeHtml(a.title)}</strong>
            </div>
            <div style="font-size:13px;color:#374151;line-height:1.6;">${escapeHtml(a.detail)}</div>
            <div style="font-size:13px;color:#4b5563;margin-top:6px;">💡 <strong>建议：</strong>${escapeHtml(a.advice)}</div>
          </div>`;
      }).join("")
    : `<div style="border:1px solid #bbf7d0;background:#f0fdf4;color:#166534;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px;">✅ 当前所有核心指标正常，未触发任何告警。</div>`;

  const failRowsHtml = (snapshot.platformFailures6h ?? []).map((row) => `
    <tr>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;">${escapeHtml(row.platform)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.total}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.failed}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${pct(row.failed, row.total)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:12px;color:#6b7280;">${escapeHtml(row.topErrors || "-")}</td>
    </tr>`).join("") || `<tr><td colspan="5" style="padding:8px 10px;color:#6b7280;">近 6 小时暂无记录</td></tr>`;

  const channelRowsHtml = (snapshot.channelMix24h ?? []).map((row) => `
    <tr>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;">${escapeHtml(row.platform)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.totalCompleted}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.ytDlpCompleted}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.apifyCompleted}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.cloudRunCompleted}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${row.podcastGeminiCompleted}</td>
    </tr>`).join("") || `<tr><td colspan="6" style="padding:8px 10px;color:#6b7280;">近 24 小时暂无记录</td></tr>`;

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;max-width:680px;margin:0 auto;padding:20px;color:#111827;background:#f9fafb;">
    <h2 style="margin:0 0 6px;font-size:18px;">ChillScript 线上自动巡检${isTest ? "（测试验证）" : "告警"}</h2>
    <p style="margin:0 0 16px;font-size:12px;color:#6b7280;">巡检时间：${escapeHtml(cstTime)}（北京时间）</p>
    ${isTest ? `<p style="font-size:13px;color:#374151;margin:0 0 14px;line-height:1.6;">这是一封测试邮件，用于确认你的邮箱可以正常收到巡检告警。后续机器人会每小时自动静默检查，<strong>平时不发邮件，仅在触发异常阈值时通知</strong>（同类问题 6 小时内防重复刷屏）。</p>` : ""}
    ${alertsHtml}
    <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:14px;margin-bottom:14px;">
      <div style="font-weight:600;font-size:14px;margin-bottom:8px;">实时运行摘要</div>
      <ul style="margin:0;padding-left:18px;font-size:13px;color:#374151;line-height:1.8;">
        <li>API 健康状态：<strong>${snapshot.health?.ok ? "正常" : escapeHtml(snapshot.health?.error || `HTTP ${snapshot.health?.status}`)}</strong></li>
        <li>导入队列卡死任务（&gt;20 分钟）：<strong>${snapshot.stuckJobs?.count ?? 0} 条</strong></li>
        <li>近 24 小时 Gemini 估算总费用：<strong>${usd(snapshot.aiCost24h?.totalUsd)}</strong> <span style="color:#6b7280;">(${escapeHtml(costBreakdown)})</span></li>
      </ul>
    </div>
    <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:14px;margin-bottom:14px;">
      <div style="font-weight:600;font-size:14px;margin-bottom:8px;">近 6 小时各平台导入成功率</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f3f4f6;color:#374151;">
            <th style="padding:6px 10px;text-align:left;">平台</th>
            <th style="padding:6px 10px;text-align:right;">总数</th>
            <th style="padding:6px 10px;text-align:right;">失败</th>
            <th style="padding:6px 10px;text-align:right;">失败率</th>
            <th style="padding:6px 10px;text-align:left;">主要错误</th>
          </tr>
        </thead>
        <tbody>${failRowsHtml}</tbody>
      </table>
    </div>
    <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:14px;">
      <div style="font-weight:600;font-size:14px;margin-bottom:8px;">近 24 小时成功通道分布</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f3f4f6;color:#374151;">
            <th style="padding:6px 10px;text-align:left;">平台</th>
            <th style="padding:6px 10px;text-align:right;">成功</th>
            <th style="padding:6px 10px;text-align:right;">yt-dlp</th>
            <th style="padding:6px 10px;text-align:right;">Apify</th>
            <th style="padding:6px 10px;text-align:right;">CloudRun</th>
            <th style="padding:6px 10px;text-align:right;">Gemini分片</th>
          </tr>
        </thead>
        <tbody>${channelRowsHtml}</tbody>
      </table>
    </div>
  </div>`;

  return { subject, text, html };
}

async function checkHealth(healthUrl) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(healthUrl, { signal: controller.signal });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.ok === true) {
        return { ok: true, status: res.status };
      }
      if (attempt === 2) {
        return { ok: false, status: res.status, error: `HTTP ${res.status}` };
      }
    } catch (error) {
      if (attempt === 2) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { ok: false, error: "unknown" };
}

async function collectDatabaseSnapshot(db, now, thresholds) {
  const since6h = new Date(now.getTime() - thresholds.windowHoursFailure * 3600_000);
  const since24h = new Date(now.getTime() - thresholds.windowHoursChannel * 3600_000);
  const sinceCost24h = new Date(now.getTime() - thresholds.windowHoursCost * 3600_000);
  const stuckCutoff = new Date(now.getTime() - thresholds.stuckJobMinutes * 60_000);

  const stuckRows = await db.$queryRaw`
    SELECT
      COUNT(*)::int AS cnt,
      COALESCE(MAX(EXTRACT(EPOCH FROM (${now}::timestamp - COALESCE("updatedAt", "createdAt"))) / 60.0), 0)::float8 AS oldest_minutes
    FROM "LinkImportJob"
    WHERE (
      ("status" = 'processing' AND "updatedAt" < ${stuckCutoff})
      OR ("status" = 'queued' AND "attempts" = 0 AND "createdAt" < ${stuckCutoff})
    )
  `;

  const failureRows = await db.$queryRaw`
    WITH jobs AS (
      SELECT
        j."userId",
        j.status,
        j."errorCode",
        CASE
          WHEN n."sourcePlatformID" IS NOT NULL THEN n."sourcePlatformID"
          WHEN j.url ILIKE '%tiktok.com%' THEN 'tiktok'
          WHEN j.url ILIKE '%instagram.com%' THEN 'instagram'
          WHEN j.url ILIKE '%youtube.com%' OR j.url ILIKE '%youtu.be%' THEN 'youtube'
          WHEN j.url ILIKE '%podcasts.apple.com%' OR j.url ILIKE '%spotify.com%' OR j.url ILIKE '%xiaoyuzhoufm.com%' OR j.url ILIKE '%.mp3%' OR j.url ILIKE '%.m4a%' OR j.url ILIKE '%rss%' OR j.url ILIKE '%feed%' THEN 'podcast'
          ELSE 'other'
        END AS platform
      FROM "LinkImportJob" j
      LEFT JOIN "Note" n ON n.id = j."noteId"
      WHERE j."createdAt" >= ${since6h}
        AND j.status IN ('completed', 'failed')
    ),
    err_counts AS (
      SELECT platform, COALESCE("errorCode", 'unknown') AS err, COUNT(*)::int AS c
      FROM jobs
      WHERE status = 'failed' AND COALESCE("errorCode", '') != 'episode_too_long'
      GROUP BY platform, COALESCE("errorCode", 'unknown')
    ),
    top_errs AS (
      SELECT platform, STRING_AGG(err || '×' || c::text, ', ' ORDER BY c DESC) AS top_errors
      FROM err_counts
      GROUP BY platform
    )
    SELECT
      j.platform,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE j.status = 'failed' AND COALESCE(j."errorCode", '') != 'episode_too_long')::int AS failed,
      COUNT(DISTINCT j."userId") FILTER (WHERE j.status = 'failed' AND COALESCE(j."errorCode", '') != 'episode_too_long')::int AS "failedUsers",
      te.top_errors AS "topErrors"
    FROM jobs j
    LEFT JOIN top_errs te ON te.platform = j.platform
    WHERE j.platform IN ('tiktok', 'instagram', 'youtube', 'podcast')
    GROUP BY j.platform, te.top_errors
    ORDER BY total DESC
  `;

  const channelRows = await db.$queryRaw`
    WITH joined AS (
      SELECT
        m.id,
        m.method,
        m.transport,
        CASE
          WHEN n."sourcePlatformID" IS NOT NULL THEN n."sourcePlatformID"
          WHEN j.url ILIKE '%tiktok.com%' THEN 'tiktok'
          WHEN j.url ILIKE '%instagram.com%' THEN 'instagram'
          WHEN j.url ILIKE '%youtube.com%' OR j.url ILIKE '%youtu.be%' THEN 'youtube'
          WHEN j.url ILIKE '%podcasts.apple.com%' OR j.url ILIKE '%spotify.com%' OR j.url ILIKE '%xiaoyuzhoufm.com%' OR j.url ILIKE '%.mp3%' OR j.url ILIKE '%.m4a%' OR j.url ILIKE '%rss%' OR j.url ILIKE '%feed%' THEN 'podcast'
          ELSE 'other'
        END AS platform,
        COALESCE((SELECT COUNT(*)::int FROM "AIUsage" a WHERE a."mediaImportId" = m.id AND a.phase = 'media_transcription'), 0) AS ai_transcribe_calls
      FROM "MediaImportUsage" m
      LEFT JOIN "LinkImportJob" j ON j.id = m."requestId"
      LEFT JOIN "Note" n ON n.id = j."noteId"
      WHERE m."createdAt" >= ${since24h}
        AND m.feature = 'link_import'
        AND m.status = 'completed'
    )
    SELECT
      platform,
      COUNT(*)::int AS "totalCompleted",
      COUNT(*) FILTER (WHERE method != 'image_ocr')::int AS "nonOcrCompleted",
      COUNT(*) FILTER (WHERE transport = 'yt_dlp')::int AS "ytDlpCompleted",
      COUNT(*) FILTER (WHERE platform != 'podcast' AND transport IN ('apify', 'resolver'))::int AS "apifyCompleted",
      COUNT(*) FILTER (WHERE platform != 'podcast' AND method != 'image_ocr' AND transport IN ('apify', 'resolver'))::int AS "apifyNonOcrCompleted",
      COUNT(*) FILTER (WHERE platform = 'podcast' AND transport = 'podcast_rss')::int AS "podcastRssCompleted",
      COUNT(*) FILTER (WHERE platform = 'podcast' AND (transport = 'cloud_run_asr' OR (transport = 'resolver' AND method != 'captions' AND ai_transcribe_calls = 0)))::int AS "cloudRunCompleted",
      COUNT(*) FILTER (WHERE platform = 'podcast' AND (transport = 'gemini_chunks' OR (transport = 'resolver' AND ai_transcribe_calls > 0)))::int AS "podcastGeminiCompleted"
    FROM joined
    WHERE platform IN ('tiktok', 'instagram', 'youtube', 'podcast')
    GROUP BY platform
    ORDER BY "totalCompleted" DESC
  `;

  const costRows = await db.$queryRaw`
    SELECT
      feature,
      COUNT(*)::int AS calls,
      COALESCE(SUM("estimatedCostUSD"), 0)::float8 AS usd
    FROM "AIUsage"
    WHERE "createdAt" >= ${sinceCost24h}
    GROUP BY feature
    ORDER BY usd DESC
  `;

  const expensiveRows = await db.$queryRaw`
    WITH per_import AS (
      SELECT
        m.id,
        m.transport,
        m.method,
        CASE
          WHEN n."sourcePlatformID" IS NOT NULL THEN n."sourcePlatformID"
          WHEN j.url ILIKE '%tiktok.com%' THEN 'tiktok'
          WHEN j.url ILIKE '%instagram.com%' THEN 'instagram'
          WHEN j.url ILIKE '%youtube.com%' OR j.url ILIKE '%youtu.be%' THEN 'youtube'
          WHEN j.url ILIKE '%podcasts.apple.com%' OR j.url ILIKE '%spotify.com%' OR j.url ILIKE '%xiaoyuzhoufm.com%' OR j.url ILIKE '%.mp3%' OR j.url ILIKE '%.m4a%' OR j.url ILIKE '%rss%' OR j.url ILIKE '%feed%' THEN 'podcast'
          ELSE 'other'
        END AS platform,
        COUNT(a.id)::int AS calls,
        COALESCE(SUM(a."outputTokens"), 0)::int AS "outputTokens",
        COALESCE(SUM(a."estimatedCostUSD"), 0)::float8 AS "costUsd"
      FROM "MediaImportUsage" m
      LEFT JOIN "LinkImportJob" j ON j.id = m."requestId"
      LEFT JOIN "Note" n ON n.id = j."noteId"
      INNER JOIN "AIUsage" a ON a."mediaImportId" = m.id
      WHERE m."createdAt" >= ${since6h}
      GROUP BY m.id, m.transport, m.method, platform
    )
    SELECT platform, transport, method, calls, "outputTokens", "costUsd"
    FROM per_import
    WHERE "costUsd" >= ${thresholds.singleImportCostMaxUsd}
    ORDER BY "costUsd" DESC
    LIMIT 5
  `;

  const totalUsd = costRows.reduce((sum, r) => sum + Number(r.usd || 0), 0);

  return {
    stuckJobs: {
      count: Number(stuckRows[0]?.cnt || 0),
      oldestMinutes: Number(stuckRows[0]?.oldest_minutes || 0)
    },
    platformFailures6h: failureRows,
    channelMix24h: channelRows,
    aiCost24h: {
      totalUsd,
      byFeature: costRows
    },
    expensiveImports6h: expensiveRows
  };
}

function loadState(stateFile) {
  try {
    if (existsSync(stateFile)) {
      return JSON.parse(readFileSync(stateFile, "utf8"));
    }
  } catch {
    // Ignore corrupt state file and start fresh.
  }
  return { activeAlerts: {} };
}

function saveState(stateFile, state) {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n", "utf8");
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const testEmail = args.has("--test-email");

  const defaultAppDir = existsSync("/root/chillnote-api/current/package.json")
    ? "/root/chillnote-api/current"
    : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const appDir = process.env.WATCHDOG_APP_DIR?.trim() || defaultAppDir;
  const require = createRequire(join(appDir, "package.json"));
  const dotenv = require("dotenv");

  const envFile = process.env.WATCHDOG_ENV_FILE?.trim()
    || (existsSync("/root/chillnote-api/shared/.env") ? "/root/chillnote-api/shared/.env" : join(appDir, ".env"));
  if (existsSync(envFile)) {
    dotenv.config({ path: envFile });
  }
  const configFile = process.env.WATCHDOG_CONFIG_FILE?.trim()
    || "/root/chillnote-api/shared/watchdog/watchdog.env";
  if (existsSync(configFile)) {
    dotenv.config({ path: configFile, override: true });
  }

  const alertTo = process.env.WATCHDOG_ALERT_EMAIL?.trim() || "";
  const healthUrl = process.env.WATCHDOG_HEALTH_URL?.trim() || "http://127.0.0.1:4000/health";
  const stateFile = process.env.WATCHDOG_STATE_FILE?.trim()
    || "/root/chillnote-api/shared/watchdog/state.json";

  const thresholds = {
    ...DEFAULT_THRESHOLDS,
    dailyGeminiCostMaxUsd: Number(process.env.WATCHDOG_DAILY_COST_MAX_USD || DEFAULT_THRESHOLDS.dailyGeminiCostMaxUsd),
    singleImportCostMaxUsd: Number(process.env.WATCHDOG_SINGLE_IMPORT_COST_MAX_USD || DEFAULT_THRESHOLDS.singleImportCostMaxUsd),
    cooldownMs: Number(process.env.WATCHDOG_COOLDOWN_MINUTES || 360) * 60_000
  };

  const now = new Date();
  const health = await checkHealth(healthUrl);
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();

  let snapshot = { health };
  try {
    const dbSnap = await collectDatabaseSnapshot(db, now, thresholds);
    snapshot = { health, ...dbSnap };
  } catch (error) {
    snapshot = {
      health,
      dbError: error instanceof Error ? error.message : String(error)
    };
  } finally {
    await db.$disconnect().catch(() => {});
  }

  const alerts = evaluateWatchdogMetrics(snapshot, thresholds);
  const priorState = loadState(stateFile);
  const { toNotify, nextState } = filterAlertsWithCooldown(alerts, priorState, now.getTime(), thresholds.cooldownMs);

  const shouldSend = testEmail || toNotify.length > 0;
  const email = shouldSend
    ? formatAlertEmail({
        alerts: testEmail ? alerts : toNotify,
        snapshot,
        isTest: testEmail,
        generatedAt: now
      })
    : null;

  let emailSent = false;
  let messageId = null;

  if (shouldSend && !dryRun) {
    if (!alertTo) {
      throw new Error("WATCHDOG_ALERT_EMAIL is not configured");
    }
    const region = process.env.SES_REGION?.trim() || process.env.AWS_REGION?.trim() || "";
    const fromEmail = process.env.SES_FROM_EMAIL?.trim() || "";
    if (!region || !fromEmail) {
      throw new Error("SES_REGION or SES_FROM_EMAIL is not configured");
    }
    const { SESv2Client, SendEmailCommand } = require("@aws-sdk/client-sesv2");
    const ses = new SESv2Client({ region, maxAttempts: 3 });
    const response = await ses.send(new SendEmailCommand({
      FromEmailAddress: fromEmail,
      Destination: { ToAddresses: [alertTo] },
      ReplyToAddresses: process.env.SES_REPLY_TO_EMAIL?.trim() ? [process.env.SES_REPLY_TO_EMAIL.trim()] : undefined,
      Content: {
        Simple: {
          Subject: { Data: email.subject, Charset: "UTF-8" },
          Body: {
            Text: { Data: email.text, Charset: "UTF-8" },
            Html: { Data: email.html, Charset: "UTF-8" }
          }
        }
      }
    }));
    emailSent = true;
    messageId = response.MessageId ?? null;
  }

  if (!dryRun && !testEmail) {
    saveState(stateFile, nextState);
  }

  console.log(JSON.stringify({
    checkedAt: now.toISOString(),
    dryRun,
    testEmail,
    healthOk: snapshot.health?.ok ?? false,
    stuckJobs: snapshot.stuckJobs?.count ?? 0,
    aiCost24hUsd: Number((snapshot.aiCost24h?.totalUsd ?? 0).toFixed(4)),
    detectedAlerts: alerts.map((a) => ({ key: a.key, severity: a.severity, title: a.title })),
    notifiedAlerts: toNotify.map((a) => a.key),
    emailSent,
    messageId
  }));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runCli().catch((error) => {
    console.error(JSON.stringify({
      event: "media_watchdog_fatal",
      error: error instanceof Error ? error.message : String(error)
    }));
    process.exitCode = 1;
  });
}
