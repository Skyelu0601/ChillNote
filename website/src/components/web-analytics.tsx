"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { tools } from "@/lib/free-tools-copy";

// Public write-only PostHog ingestion token (matches iOS/Android ProductAnalytics).
// Cookieless, no session replay, no personal data, no submitted media URLs or transcript text.
const POSTHOG_HOST =
  process.env.NEXT_PUBLIC_POSTHOG_HOST?.replace(/\/$/, "") || "https://us.i.posthog.com";
const POSTHOG_TOKEN =
  process.env.NEXT_PUBLIC_POSTHOG_KEY || "phc_pYcofJNTakcLUaB2pC6jAEDyiz53CVkoULFu6SpAeWkM";
const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "";

const SESSION_ID_KEY = "cs_anon_session_v1";
const ATTRIBUTION_KEY = "cs_landing_attr_v1";

type Attribution = {
  landing_page_group: string;
  landing_slug: string;
  traffic_channel: string;
  traffic_source: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
};

const toolSlugSet = new Set(tools.map(t => t.slug));

function classifyPage(pathname: string): { page_group: string; page_slug: string } {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return { page_group: "landing", page_slug: "home" };
  if (clean === "/pricing") return { page_group: "pricing", page_slug: "pricing" };
  if (clean === "/tools") return { page_group: "tools_hub", page_slug: "tools" };
  if (clean === "/transcripts") return { page_group: "transcripts_hub", page_slug: "transcripts" };
  if (clean.startsWith("/transcripts/")) {
    return { page_group: "podcast_transcript", page_slug: clean.slice("/transcripts/".length) };
  }
  const topSlug = clean.slice(1);
  if (toolSlugSet.has(topSlug)) {
    return { page_group: "free_tool", page_slug: topSlug };
  }
  if (clean === "/privacy" || clean === "/terms" || clean === "/delete-account") {
    return { page_group: "legal", page_slug: topSlug };
  }
  return { page_group: "other", page_slug: topSlug || "unknown" };
}

function classifyTraffic(referrer: string, search: string): {
  traffic_channel: string;
  traffic_source: string;
  referring_domain: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
} {
  const params = new URLSearchParams(search);
  const sanitizeParam = (v: string | null) =>
    v ? v.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 64) || undefined : undefined;
  const utm_source = sanitizeParam(params.get("utm_source"));
  const utm_medium = sanitizeParam(params.get("utm_medium"));
  const utm_campaign = sanitizeParam(params.get("utm_campaign"));

  let host = "";
  if (referrer) {
    try {
      const refUrl = new URL(referrer);
      if (refUrl.hostname !== window.location.hostname) {
        host = refUrl.hostname.toLowerCase().replace(/^www\./, "");
      }
    } catch {
      host = "";
    }
  }

  if (utm_source) {
    const channel =
      utm_medium === "organic"
        ? "organic_search"
        : utm_medium === "social" || ["tiktok", "instagram", "youtube", "x", "threads", "reddit"].includes(utm_source)
          ? "social"
          : utm_medium || "campaign";
    return { traffic_channel: channel, traffic_source: utm_source, referring_domain: host || "$direct", utm_source, utm_medium, utm_campaign };
  }

  if (!host) {
    return { traffic_channel: "direct", traffic_source: "direct", referring_domain: "$direct" };
  }

  const searchEngines: [string, string][] = [
    ["google.", "google"],
    ["bing.com", "bing"],
    ["duckduckgo.com", "duckduckgo"],
    ["search.yahoo.", "yahoo"],
    ["baidu.com", "baidu"],
    ["yandex.", "yandex"],
    ["ecosia.org", "ecosia"],
  ];
  for (const [pattern, name] of searchEngines) {
    if (host.includes(pattern)) {
      return { traffic_channel: "organic_search", traffic_source: name, referring_domain: host };
    }
  }

  const aiEngines: [string, string][] = [
    ["chatgpt.com", "chatgpt"],
    ["openai.com", "chatgpt"],
    ["perplexity.ai", "perplexity"],
    ["claude.ai", "claude"],
    ["gemini.google.com", "gemini"],
  ];
  for (const [pattern, name] of aiEngines) {
    if (host.includes(pattern)) {
      return { traffic_channel: "ai_search", traffic_source: name, referring_domain: host };
    }
  }

  const socialHosts: [string, string][] = [
    ["tiktok.com", "tiktok"],
    ["instagram.com", "instagram"],
    ["youtube.com", "youtube"],
    ["youtu.be", "youtube"],
    ["t.co", "x"],
    ["x.com", "x"],
    ["twitter.com", "x"],
    ["threads.net", "threads"],
    ["reddit.com", "reddit"],
    ["linkedin.com", "linkedin"],
  ];
  for (const [pattern, name] of socialHosts) {
    if (host.includes(pattern)) {
      return { traffic_channel: "social", traffic_source: name, referring_domain: host };
    }
  }

  return { traffic_channel: "referral", traffic_source: host.slice(0, 64), referring_domain: host };
}

let fallbackSessionId = "";

function getSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(SESSION_ID_KEY, created);
    return created;
  } catch {
    if (!fallbackSessionId) fallbackSessionId = crypto.randomUUID();
    return fallbackSessionId;
  }
}

function getOrSaveLandingAttribution(pathname: string): Attribution {
  const current = classifyPage(pathname);
  const traffic = classifyTraffic(document.referrer, window.location.search);
  const fresh: Attribution = {
    landing_page_group: current.page_group,
    landing_slug: current.page_slug,
    traffic_channel: traffic.traffic_channel,
    traffic_source: traffic.traffic_source,
    utm_source: traffic.utm_source,
    utm_medium: traffic.utm_medium,
    utm_campaign: traffic.utm_campaign,
  };
  try {
    const stored = window.sessionStorage.getItem(ATTRIBUTION_KEY);
    if (stored) return JSON.parse(stored) as Attribution;
    window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(fresh));
  } catch {
    /* sessionStorage blocked */
  }
  return fresh;
}

function shouldSendLiveEvents(): boolean {
  if (typeof window === "undefined") return false;
  if (navigator.webdriver && process.env.NEXT_PUBLIC_POSTHOG_DEV !== "true") return false;
  const host = window.location.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1";
  if (isLocal && process.env.NEXT_PUBLIC_POSTHOG_DEV !== "true") return false;
  return Boolean(POSTHOG_TOKEN);
}

function sendEvent(event: string, props: Record<string, string | number | boolean | undefined>) {
  const w = window as Window & { gtag?: (...args: unknown[]) => void };
  if (GA_ID && typeof w.gtag === "function" && event !== "$pageview") {
    w.gtag("event", event, props);
  }

  if (!shouldSendLiveEvents()) return;

  const isProd =
    window.location.hostname === "www.chillnoteai.com" ||
    window.location.hostname === "chillnoteai.com";

  const cleanProps: Record<string, string | number | boolean> = {
    $process_person_profile: false,
    $geoip_disable: true,
    platform: "web",
    surface: "website",
    schema_version: 1,
    environment: isProd ? "production" : "development",
  };
  for (const [k, v] of Object.entries(props)) {
    if (v !== undefined && v !== "") cleanProps[k] = v;
  }

  const payload = JSON.stringify({
    api_key: POSTHOG_TOKEN,
    event,
    distinct_id: getSessionId(),
    properties: cleanProps,
  });

  try {
    void fetch(`${POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      mode: "cors",
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

const ALLOWED_DATALAYER_EVENTS = new Set([
  "free_tool_viewed",
  "free_tool_transcript_started",
  "free_tool_transcript_completed",
  "free_tool_sample_loaded",
  "free_tool_result_copied",
  "free_tool_exported",
  "free_tool_download_clicked",
  "free_tool_failed",
]);

export function WebAnalytics() {
  const pathname = usePathname() || "/";

  // Track pageviews with SEO landing & traffic classification
  useEffect(() => {
    const page = classifyPage(pathname);
    const traffic = classifyTraffic(document.referrer, window.location.search);
    const landing = getOrSaveLandingAttribution(pathname);
    const cleanUrl = `${window.location.origin}${pathname}`;

    const baseProps = {
      $current_url: cleanUrl,
      $pathname: pathname,
      $referring_domain: traffic.referring_domain,
      page_group: page.page_group,
      page_slug: page.page_slug,
      traffic_channel: landing.traffic_channel,
      traffic_source: landing.traffic_source,
      landing_page_group: landing.landing_page_group,
      landing_slug: landing.landing_slug,
      utm_source: landing.utm_source,
      utm_medium: landing.utm_medium,
      utm_campaign: landing.utm_campaign,
    };

    sendEvent("$pageview", baseProps);
    sendEvent("website_page_viewed", baseProps);
  }, [pathname]);

  // Bridge window.dataLayer free-tool events + global App Store / Google Play clicks
  useEffect(() => {
    const w = window as Window & {
      dataLayer?: Record<string, unknown>[] & { __csHooked?: boolean };
    };
    const forwardDataLayerItem = (item: unknown) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const eventName = typeof rec.event === "string" ? rec.event : "";
      if (!ALLOWED_DATALAYER_EVENTS.has(eventName)) return;

      const currentPath = window.location.pathname || "/";
      const page = classifyPage(currentPath);
      const landing = getOrSaveLandingAttribution(currentPath);

      sendEvent(eventName, {
        $pathname: currentPath,
        page_group: page.page_group,
        page_slug: page.page_slug,
        tool_slug: typeof rec.tool_slug === "string" ? rec.tool_slug.slice(0, 80) : undefined,
        store_target: typeof rec.platform === "string" ? rec.platform.slice(0, 16) : undefined,
        export_format: typeof rec.format === "string" ? rec.format.slice(0, 16) : undefined,
        failure_reason: typeof rec.reason === "string" ? rec.reason.slice(0, 32) : undefined,
        traffic_channel: landing.traffic_channel,
        traffic_source: landing.traffic_source,
        landing_page_group: landing.landing_page_group,
        landing_slug: landing.landing_slug,
      });
    };

    const dl = (w.dataLayer ||= []);
    // Flush any events pushed before this hook mounted
    for (const existing of dl) forwardDataLayerItem(existing);

    if (!dl.__csHooked) {
      const originalPush = dl.push.bind(dl);
      dl.push = (...items: Record<string, unknown>[]) => {
        for (const item of items) forwardDataLayerItem(item);
        return originalPush(...items);
      };
      dl.__csHooked = true;
    }

    const onDocumentClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!target) return;
      const href = target.getAttribute("href") || "";
      const isIos = href.includes("apps.apple.com/");
      const isAndroid = href.includes("play.google.com/store/apps/");
      if (!isIos && !isAndroid) return;

      const currentPath = window.location.pathname || "/";
      const page = classifyPage(currentPath);
      const landing = getOrSaveLandingAttribution(currentPath);
      let campaign: string | undefined;
      try {
        const parsed = new URL(href);
        campaign = parsed.searchParams.get("ct") || undefined;
      } catch {
        campaign = undefined;
      }

      sendEvent("website_download_clicked", {
        $pathname: currentPath,
        store_target: isIos ? "ios" : "android",
        page_group: page.page_group,
        page_slug: page.page_slug,
        campaign,
        traffic_channel: landing.traffic_channel,
        traffic_source: landing.traffic_source,
        landing_page_group: landing.landing_page_group,
        landing_slug: landing.landing_slug,
      });
    };

    document.addEventListener("click", onDocumentClick, { capture: true });
    return () => document.removeEventListener("click", onDocumentClick, { capture: true });
  }, []);

  if (!GA_ID) return null;

  return (
    <>
      <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} />
      <script
        dangerouslySetInnerHTML={{
          __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID.replace(/[^A-Za-z0-9_-]/g, "")}',{anonymize_ip:true});`,
        }}
      />
    </>
  );
}
