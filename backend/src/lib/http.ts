/**
 * Outbound HTTP.
 * - fetchTrusted: for fixed, known hosts (t.me, api.hh.ru).
 * - fetchUntrusted: for URLs that come from users. Blocks private, loopback and link-local
 *   addresses (SSRF protection), re-checks every redirect, and caps size and time.
 */
import dns from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { config } from "../config.js";

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

const DEFAULT_UA = `Mozilla/5.0 (compatible; ${config.APP_NAME}/0.1)`;

type FetchOptions = { timeoutMs?: number; maxBytes?: number; headers?: Record<string, string>; method?: "GET" | "POST"; body?: string };

type AnyResponse = { status: number; headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null };

async function readLimited(res: AnyResponse, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(`Response too large (${declared} bytes)`, res.status);
  if (!res.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(`Response exceeded ${maxBytes} bytes`, res.status);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function fetchTrusted(url: string, opts: FetchOptions = {}): Promise<{ status: number; body: Buffer; contentType: string }> {
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    body: opts.body,
    headers: { "user-agent": DEFAULT_UA, ...opts.headers },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    redirect: "follow",
  });
  const body = await readLimited(res, opts.maxBytes ?? 5 * 1024 * 1024);
  return { status: res.status, body, contentType: res.headers.get("content-type") ?? "" };
}

// ── SSRF protection ─────────────────────────────────────────────────────────

const BLOCKED_V4: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const BLOCKED_V6: Array<[string, number]> = [
  ["::", 96], // unspecified, loopback and deprecated IPv4-compatible addresses
  ["64:ff9b::", 96], // NAT64 (embeds an IPv4 address)
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
];

// net.BlockList understands IPv4-mapped IPv6 in every notation (::ffff:7f00:1 as well as ::ffff:127.0.0.1),
// which matters because the URL parser rewrites [::ffff:127.0.0.1] to the hex form.
const blockedAddresses = new BlockList();
for (const [base, bits] of BLOCKED_V4) blockedAddresses.addSubnet(base, bits, "ipv4");
for (const [base, bits] of BLOCKED_V6) blockedAddresses.addSubnet(base, bits, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const version = isIP(ip);
  if (!version) return false;
  return !blockedAddresses.check(ip, version === 6 ? "ipv6" : "ipv4");
}

/**
 * DNS lookup used for every connection to an untrusted URL. Validating here (not only before the request)
 * closes the DNS-rebinding gap where a host resolves to a public address first and a private one later.
 */
function safeLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
) {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || !list.every((a) => isPublicAddress(a.address))) {
      return callback(Object.assign(new Error(`Blocked private address for ${hostname}`), { code: "EBLOCKED" }), []);
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

const untrustedAgent = new Agent({ connect: { lookup: safeLookup, timeout: 10_000 } });

function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError("Invalid URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new HttpError("Only http and https links are allowed");
  if (url.username || url.password) throw new HttpError("Links with credentials are not allowed");
  if (url.port && !["80", "443", ""].includes(url.port)) throw new HttpError("Non-standard ports are not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new HttpError("Links to private networks are not allowed");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new HttpError("Links to private networks are not allowed");
  return url;
}

export async function fetchUntrusted(
  raw: string,
  opts: FetchOptions & { maxRedirects?: number } = {},
): Promise<{ status: number; body: Buffer; contentType: string; finalUrl: string }> {
  let current = raw;
  for (let hop = 0; hop <= (opts.maxRedirects ?? 3); hop++) {
    const url = assertPublicUrl(current);
    let res;
    try {
      res = await undiciFetch(url, {
        headers: { "user-agent": DEFAULT_UA, accept: "text/html,application/xhtml+xml,text/plain;q=0.9", ...opts.headers },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
        redirect: "manual",
        dispatcher: untrustedAgent,
      });
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      throw new HttpError(code === "EBLOCKED" ? "Links to private networks are not allowed" : "Could not reach the link");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new HttpError("Redirect without location", res.status);
      current = new URL(location, url).toString();
      continue;
    }
    const body = await readLimited(res, opts.maxBytes ?? 2 * 1024 * 1024);
    return { status: res.status, body, contentType: res.headers.get("content-type") ?? "", finalUrl: url.toString() };
  }
  throw new HttpError("Too many redirects");
}
