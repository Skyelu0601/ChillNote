import dns from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent } from "undici";

export class ResponseTooLargeError extends Error {
  readonly code = "RESPONSE_TOO_LARGE";
  readonly maxBytes: number;

  constructor(maxBytes: number, message = `Response exceeded maximum size of ${maxBytes} bytes`) {
    super(message);
    this.name = "ResponseTooLargeError";
    this.maxBytes = maxBytes;
  }
}

export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark 198.18.0.0/15
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

export function extractMappedIPv4FromIPv6(host: string): string | null {
  const dotted = host.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (dotted) return dotted[1];
  const hex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

export function assertSafePublicURL(rawURL: string): URL {
  const url = new URL(rawURL);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Unsupported URL protocol or credentials");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const mappedIPv4 = extractMappedIPv4FromIPv6(host);
  if (
    host === "localhost"
    || host === "0.0.0.0"
    || host === "::"
    || host === "::1"
    || host.endsWith(".local")
    || host.endsWith(".internal")
    || /^\d+$/.test(host)
    || /^0x[0-9a-f]+$/i.test(host)
    || isPrivateIPv4(host)
    || (mappedIPv4 !== null && isPrivateIPv4(mappedIPv4))
    || (host.includes(":") && !mappedIPv4 && !/^[23][0-9a-f]{3}:/i.test(host))
  ) {
    throw new Error("Private or local network URLs are not allowed");
  }
  return url;
}

export function assertSafeYouTubeURL(rawURL: string): URL {
  const url = assertSafePublicURL(rawURL);
  const host = url.hostname.toLowerCase();
  if (
    host !== "youtube.com"
    && !host.endsWith(".youtube.com")
    && host !== "youtu.be"
    && !host.endsWith(".youtu.be")
  ) {
    throw new Error("YouTube channel feed URL must use an official YouTube domain");
  }
  return url;
}

// Validate the exact addresses handed to the socket, without a second DNS lookup.
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    try {
      if (!addresses.length) throw new Error("No public address");
      for (const { address, family } of addresses) {
        assertSafePublicURL(family === 6 ? `https://[${address}]/` : `https://${address}/`);
      }
    } catch (cause) {
      return callback(cause as Error, "");
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

const publicDispatcher = new Agent({ connect: { lookup: publicLookup } });

export async function fetchSafePublicResponse(
  rawURL: string,
  init: {
    headers?: Record<string, string>;
    signal?: AbortSignal;
    maxRedirects?: number;
  } = {}
): Promise<{ response: Response; finalURL: string }> {
  const maxRedirects = init.maxRedirects ?? 5;
  let currentURL = assertSafePublicURL(rawURL).toString();
  const headers = new Headers(init.headers);
  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const request: RequestInit & { dispatcher: Agent } = {
      dispatcher: publicDispatcher,
      method: "GET",
      redirect: "manual",
      headers,
      signal: init.signal
    };
    const response = await globalThis.fetch(currentURL, request);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        return { response, finalURL: currentURL };
      }
      await response.body?.cancel();
      if (redirects === maxRedirects) {
        throw new Error("Too many redirects");
      }
      const nextURL = assertSafePublicURL(new URL(location, currentURL).toString());
      if (nextURL.origin !== new URL(currentURL).origin) {
        headers.delete("cookie");
        headers.delete("authorization");
      }
      currentURL = nextURL.toString();
      continue;
    }
    const finalURL = response.url || currentURL;
    assertSafePublicURL(finalURL);
    return { response, finalURL };
  }
  throw new Error("Too many redirects");
}

export async function readResponseBufferWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new ResponseTooLargeError(maxBytes);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new ResponseTooLargeError(maxBytes);
    }
    return buffer;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ResponseTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks, totalBytes);
}

export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
  options: { stopMarker?: string; throwOnExceed?: boolean } = {}
): Promise<string> {
  const throwOnExceed = options.throwOnExceed ?? true;
  const stopMarker = options.stopMarker;

  if (throwOnExceed) {
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new ResponseTooLargeError(maxBytes);
    }
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > maxBytes) {
      if (throwOnExceed) throw new ResponseTooLargeError(maxBytes);
      return Buffer.from(text, "utf8").subarray(0, maxBytes).toString("utf8");
    }
    return text;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let exceeded = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (totalBytes + value.byteLength > maxBytes) {
        if (throwOnExceed) {
          await reader.cancel().catch(() => {});
          throw new ResponseTooLargeError(maxBytes);
        }
        const remaining = maxBytes - totalBytes;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          totalBytes += remaining;
        }
        exceeded = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      totalBytes += value.byteLength;
      if (stopMarker && Buffer.concat(chunks, totalBytes).toString("utf8").includes(stopMarker)) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    if (!exceeded) {
      try { reader.releaseLock(); } catch { /* ignore */ }
    }
  }
  return Buffer.concat(chunks, totalBytes).toString("utf8");
}

export async function readNodeStreamTextWithLimit(
  body: AsyncIterable<Buffer | Uint8Array | string> | null | undefined,
  maxBytes: number,
  options: { stopMarker?: string; throwOnExceed?: boolean } = {}
): Promise<string> {
  if (!body) return "";
  const throwOnExceed = options.throwOnExceed ?? false;
  const stopMarker = options.stopMarker;
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    for await (const rawChunk of body) {
      const chunk = typeof rawChunk === "string"
        ? Buffer.from(rawChunk, "utf8")
        : Buffer.from(rawChunk);
      if (totalBytes + chunk.byteLength > maxBytes) {
        if (throwOnExceed) {
          throw new ResponseTooLargeError(maxBytes);
        }
        const remaining = maxBytes - totalBytes;
        if (remaining > 0) {
          chunks.push(chunk.subarray(0, remaining));
          totalBytes += remaining;
        }
        break;
      }
      chunks.push(chunk);
      totalBytes += chunk.byteLength;
      if (stopMarker && Buffer.concat(chunks, totalBytes).toString("utf8").includes(stopMarker)) {
        break;
      }
    }
  } finally {
    try { (body as any)?.destroy?.(); } catch { /* ignore */ }
  }

  return Buffer.concat(chunks, totalBytes).toString("utf8");
}
