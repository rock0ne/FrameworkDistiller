// Outbound fetch for server routes that pull a URL the user typed (official-source import,
// RSS feeds). Redirects are followed by hand so every hop is re-checked, private and
// loopback addresses are refused, and the body is cut off at a byte limit while streaming.
// Review findings: "redirect validation in official-URL ingest" and the /api/feed SSRF gap.
//
// Host resolution is injected so this file has no Node-only imports (the Android build runs
// server.ts inside the WebView, where DNS lookups are not available).

export type ResolveHost = (hostname: string) => Promise<string[]>;

export class OutboundFetchError extends Error {
  constructor(
    message: string,
    public readonly code: 'bad_url' | 'blocked_host' | 'not_allowed' | 'too_many_redirects' | 'too_large' | 'timeout' | 'network'
  ) {
    super(message);
    this.name = 'OutboundFetchError';
  }
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function isPrivateV4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return false;
  return V4_BLOCKS.some(([base, bits]) => {
    const b = ipv4ToInt(base)!;
    const size = 2 ** (32 - bits);
    return n >= b && n < b + size;
  });
}

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses (v4 and v6). */
export function isPrivateAddress(ip: string): boolean {
  const addr = ip.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (ipv4ToInt(addr) !== null) return isPrivateV4(addr);
  if (!addr.includes(':')) return false;
  // IPv4-mapped / -compatible IPv6 (::ffff:10.0.0.1, ::ffff:a00:1)
  const mapped = addr.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  const hexMapped = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isPrivateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  if (addr === '::' || addr === '::1') return true;
  const first = parseInt(addr.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|intranet|home\.arpa|lan)$/i;

/** Throws unless the URL is http(s) on a host that resolves only to public addresses. */
export async function assertPublicUrl(url: URL, resolveHost?: ResolveHost): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new OutboundFetchError('Only http and https addresses can be fetched.', 'bad_url');
  }
  if (url.username || url.password) {
    throw new OutboundFetchError('Addresses with a user name or password are not allowed.', 'bad_url');
  }
  // A trailing DNS dot ("localhost.", "router.local.") names the same host, so it is
  // removed before the checks (review of 1.0.2).
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (!host || BLOCKED_NAMES.test(host) || !host.includes('.') && !host.includes(':')) {
    throw new OutboundFetchError('That address points at this device or a local network.', 'blocked_host');
  }
  if (isPrivateAddress(host)) {
    throw new OutboundFetchError('That address points at this device or a local network.', 'blocked_host');
  }
  if (resolveHost && ipv4ToInt(host) === null && !host.includes(':')) {
    let addrs: string[] = [];
    try {
      addrs = await resolveHost(host);
    } catch {
      throw new OutboundFetchError(`Could not find the server ${host}.`, 'network');
    }
    if (addrs.some(isPrivateAddress)) {
      throw new OutboundFetchError('That address points at this device or a local network.', 'blocked_host');
    }
  }
}

export interface SafeFetchOptions {
  /** Extra per-hop rule, e.g. the official-source host allowlist. Applied to every hop. */
  allowUrl?: (url: URL) => boolean;
  notAllowedMessage?: string;
  resolveHost?: ResolveHost;
  maxRedirects?: number;
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResult {
  status: number;
  ok: boolean;
  finalUrl: string;
  contentType: string;
  body: Uint8Array;
  redirects: string[];
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') || '0');
  if (declared > maxBytes) {
    throw new OutboundFetchError(`The file is larger than ${Math.round(maxBytes / 1048576)} MB.`, 'too_large');
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new OutboundFetchError(`The file is larger than ${Math.round(maxBytes / 1048576)} MB.`, 'too_large');
    }
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new OutboundFetchError(`The file is larger than ${Math.round(maxBytes / 1048576)} MB.`, 'too_large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function safeOutboundFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const {
    allowUrl,
    notAllowedMessage = 'That address is not on the allowed list.',
    resolveHost,
    maxRedirects = 5,
    timeoutMs = 20000,
    maxBytes = 5 * 1024 * 1024,
    headers = {},
    fetchImpl = fetch,
  } = opts;

  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    throw new OutboundFetchError('Enter a full web address starting with https://', 'bad_url');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const redirects: string[] = [];
  try {
    for (let hop = 0; ; hop++) {
      await assertPublicUrl(current, resolveHost);
      if (allowUrl && !allowUrl(current)) {
        throw new OutboundFetchError(notAllowedMessage, 'not_allowed');
      }
      let res: Response;
      try {
        res = await fetchImpl(current.href, { signal: controller.signal, redirect: 'manual', headers });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new OutboundFetchError('The server took too long to respond.', 'timeout');
        }
        throw new OutboundFetchError('Could not reach that address.', 'network');
      }
      if (res.type === 'opaqueredirect') {
        // Browsers (the Android WebView build) hide redirect targets, so they cannot be checked.
        throw new OutboundFetchError('That address redirects elsewhere. Paste the final document address instead.', 'not_allowed');
      }
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        if (hop >= maxRedirects) {
          throw new OutboundFetchError('Too many redirects.', 'too_many_redirects');
        }
        await res.body?.cancel().catch(() => undefined);
        current = new URL(location, current);
        redirects.push(current.href);
        continue;
      }
      const body = await readCapped(res, maxBytes);
      return {
        status: res.status,
        ok: res.ok,
        finalUrl: current.href,
        contentType: res.headers.get('content-type') || '',
        body,
        redirects,
      };
    }
  } catch (err) {
    if (err instanceof OutboundFetchError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new OutboundFetchError('The server took too long to respond.', 'timeout');
    }
    throw new OutboundFetchError('Could not reach that address.', 'network');
  } finally {
    clearTimeout(timer);
  }
}
