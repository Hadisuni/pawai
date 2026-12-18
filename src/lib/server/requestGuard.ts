import { NextResponse } from 'next/server';

// Shared front-door checks for the public POST routes (intake, contact,
// waitlist, auth/*). Three layers, cheapest first:
//
//  1. Same-origin: a browser always sends Origin (or Sec-Fetch-Site) on a
//     cross-site POST. Rejecting those stops another site from submitting
//     these forms from a visitor's browser (login CSRF, form spam through
//     someone else's page). Requests with neither header are not browsers
//     and are left to the rate limit below.
//  2. JSON content type on JSON routes: closes the `<form enctype="text/plain">`
//     trick that reaches req.json() without a CORS preflight.
//  3. Best-effort rate limit per client IP and per target key. This is an
//     in-memory window per serverless instance, so it slows a script down
//     but is NOT a global guarantee. The real limit belongs in front of the
//     app (Vercel Firewall rate-limit rule, or an external store); this
//     layer is the floor, not the ceiling.

export function sameOriginViolation(req: Request): boolean {
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!host) return true;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export function isJsonRequest(req: Request): boolean {
  const type = req.headers.get('content-type') ?? '';
  return type.toLowerCase().split(';')[0].trim() === 'application/json';
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim() || 'unknown';
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

/** True when `key` has used up `limit` hits in the current `windowMs`. */
export function rateLimited(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    if (buckets.size > MAX_BUCKETS) buckets.clear();
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/** Test hook: forget every window. */
export function resetRateLimits(): void {
  buckets.clear();
}

/**
 * Runs checks 1-3 for a JSON POST route. Returns a ready error response to
 * send back, or null when the request may continue.
 */
export function guardJsonPost(
  req: Request,
  route: string,
  { perIpLimit = 10, windowMs = 10 * 60 * 1000 }: { perIpLimit?: number; windowMs?: number } = {},
): NextResponse | null {
  if (sameOriginViolation(req)) {
    return NextResponse.json({ error: 'Cross-site requests are not allowed' }, { status: 403 });
  }
  if (!isJsonRequest(req)) {
    return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
  }
  if (rateLimited(`${route}:ip:${clientIp(req)}`, perIpLimit, windowMs)) {
    return NextResponse.json({ error: 'Too many requests. Please try again in a few minutes.' }, { status: 429 });
  }
  return null;
}

/** Optional string field: undefined when absent, null when present but not a string. */
export function optionalString(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'string' ? value : null;
}
