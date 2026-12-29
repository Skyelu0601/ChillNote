import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path?: string[] }> };

function parseAllowedBackendBase(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    const isLocalDev = process.env.NODE_ENV !== "production"
      && parsed.protocol === "http:"
      && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    if (parsed.protocol !== "https:" && !isLocalDev) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return null;
  }
}

function normalizeClientIdentity(rawIp: string): string {
  const cleaned = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const mappedV4 = cleaned.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedV4 && isIP(mappedV4[1]) === 4) return mappedV4[1];
  if (isIP(cleaned) !== 6) return cleaned;

  let expandedSource = cleaned;
  const embeddedV4 = expandedSource.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (embeddedV4 && isIP(embeddedV4[2]) === 4) {
    const octets = embeddedV4[2].split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    expandedSource = `${embeddedV4[1]}${high}:${low}`;
  }

  const halves = expandedSource.split("::");
  if (halves.length > 2) return cleaned;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return cleaned;
  const full = [...left, ...Array(missing).fill("0"), ...right].map((part) => part.padStart(4, "0"));
  return `${full.slice(0, 4).join(":")}::/64`;
}

async function proxy(request: NextRequest, context: Context) {
  const path = (await context.params).path || [];
  if (path[0] !== "jobs" || path.length > 2 || (path[1] && !/^[a-f0-9-]{36}$/.test(path[1])) || (request.method === "GET" && path.length !== 2) || (request.method === "POST" && path.length !== 1)) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const origin = request.headers.get("origin");
  if (request.method === "POST" && origin !== request.nextUrl.origin) return NextResponse.json({ error: "invalid_request" }, { status: 403 });
  const secret = process.env.FREE_TOOLS_SECRET;
  const backendBase = parseAllowedBackendBase(process.env.FREE_TOOLS_BACKEND_URL);
  if (!secret || secret.length < 32 || !backendBase) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  // Vercel overwrites this header. Other hosts must configure a trusted ingress;
  // never accept arbitrary x-forwarded-for for anonymous quota identities.
  const ip = process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : "local-preview";
  if (!ip || (!process.env.VERCEL && process.env.NODE_ENV === "production" && process.env.FREE_TOOLS_ALLOW_LOCAL !== "true")) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const owner = createHmac("sha256", secret).update(normalizeClientIdentity(ip)).digest("hex");
  let body: string | undefined;
  if (request.method === "POST") {
    if (Number(request.headers.get("content-length")) > 8192) return NextResponse.json({ error: "invalid_request" }, { status: 413 });
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = []; let bytes = 0;
    if (reader) {
      try {
        while (true) {
          const part = await reader.read(); if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 8192) { await reader.cancel(); return NextResponse.json({ error: "invalid_request" }, { status: 413 }); }
          chunks.push(part.value);
        }
      } catch { return NextResponse.json({ error: "invalid_request" }, { status: 400 }); }
    }
    body = Buffer.concat(chunks).toString("utf8");
    try { JSON.parse(body); } catch { return NextResponse.json({ error: "invalid_request" }, { status: 400 }); }
  }
  try {
    const response = await fetch(`${backendBase}/free-tools/${path.join("/")}`, {
      method: request.method, body, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "x-free-tools-secret": secret, "x-free-tools-client": owner }
    });
    if (response.status >= 300 && response.status < 400) {
      return NextResponse.json({ error: "unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    const data = await response.json();
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "unavailable" }, { status: 503 }); }
}
export const GET = proxy;
export const POST = proxy;
