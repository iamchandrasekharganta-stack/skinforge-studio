import crypto from 'node:crypto';
import type http from 'node:http';
import net from 'node:net';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface SessionPayload {
  userId: number;
  email: string;
  role: 'customer' | 'owner';
  exp: number;
}

export function signSessionToken(payload: SessionPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.userId !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isSameOriginPost(req: http.IncomingMessage): boolean {
  const host = req.headers.host;
  if (!host) return false;

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const parsed = new URL(referer);
      return parsed.host === host;
    } catch {
      return false;
    }
  }

  // Allow direct non-browser form tests without Origin/Referer only if Sec-Fetch-Site isn't cross-site
  const secFetchSite = req.headers['sec-fetch-site'];
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  return true;
}

export function validateHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isPrivateIpV4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isPrivateHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower || lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  const ipKind = net.isIP(lower);
  if (ipKind === 4) return isPrivateIpV4(lower);
  if (ipKind === 6) {
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateIpV4(lower.slice(7));
    }
  }
  return false;
}

export function validateOutboundUrl(raw: string, requireHttps = true): URL {
  const parsed = new URL(raw);
  if (parsed.username || parsed.password) {
    throw new Error('Outbound URL rejected: credentials in URL are prohibited');
  }
  if (requireHttps && parsed.protocol !== 'https:') {
    throw new Error('Outbound URL rejected: HTTPS required');
  }
  if (!requireHttps && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Outbound URL rejected: unsupported protocol');
  }
  if (isPrivateHostname(parsed.hostname)) {
    throw new Error('Outbound URL rejected: private/loopback network destination blocked');
  }
  return parsed;
}

export async function safeFetchWithRedirectGuard(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number; requireHttps?: boolean } = {},
): Promise<{ status: number; headers: Headers; body: Buffer }> {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRedirects = options.maxRedirects ?? 3;
  const requireHttps = options.requireHttps ?? true;

  let currentUrl = validateOutboundUrl(rawUrl, requireHttps).toString();
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(currentUrl, { redirect: 'manual', signal: controller.signal });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) throw new Error('Redirect without Location header');
        const nextUrl = new URL(loc, currentUrl).toString();
        currentUrl = validateOutboundUrl(nextUrl, requireHttps).toString();
        continue;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      const reader = resp.body?.getReader();
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            throw new Error(`Outbound payload exceeded ${maxBytes} byte cap`);
          }
          chunks.push(Buffer.from(value));
        }
      }
      return { status: resp.status, headers: resp.headers, body: Buffer.concat(chunks) };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Exceeded maximum safe redirects');
}

export type VerifiedMediaKind = 'image' | 'video';

export function sanitizeUploadFilename(originalName: string, ext: string): string {
  const base = originalName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42) || 'asset';
  const rand = crypto.randomBytes(5).toString('hex');
  return `${base}-${rand}.${ext}`;
}

export function detectMagicMediaType(
  buffer: Buffer,
  allowedKinds: VerifiedMediaKind[],
): { ext: string; mime: string; kind: VerifiedMediaKind } | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    if (!allowedKinds.includes('image')) return null;
    return { ext: 'jpg', mime: 'image/jpeg', kind: 'image' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    if (!allowedKinds.includes('image')) return null;
    return { ext: 'png', mime: 'image/png', kind: 'image' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    if (!allowedKinds.includes('image')) return null;
    return { ext: 'webp', mime: 'image/webp', kind: 'image' };
  }

  // MP4: ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    if (!allowedKinds.includes('video')) return null;
    return { ext: 'mp4', mime: 'video/mp4', kind: 'video' };
  }

  // WEBM / Matroska: 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    if (!allowedKinds.includes('video')) return null;
    return { ext: 'webm', mime: 'video/webm', kind: 'video' };
  }

  return null;
}
