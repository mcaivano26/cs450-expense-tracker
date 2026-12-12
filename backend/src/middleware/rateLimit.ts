import type { RequestHandler } from 'express';

/**
 * Sprint 4 security hardening: limits how many login / register attempts one client can make
 * for one email in a time window, so passwords can't be guessed by brute force.
 *
 * - Counts every attempt (good or bad) before the body is validated or the database is touched.
 * - The key is the client IP plus the normalized email. Including the email means users behind one
 *   shared address (for example the Docker web proxy) don't lock each other out.
 * - Over the limit: 429 Too Many Requests with a Retry-After header (seconds).
 * - In memory, fixed window. Fine for one API container; several containers would need a shared store.
 */

export const TOO_MANY_ATTEMPTS = 'Too many attempts. Please wait and try again.';

export interface RateLimitOptions {
  /** Attempts allowed per window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Clock, replaceable in tests. */
  now?: () => number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter({ max, windowMs, now = Date.now }: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();

  return (req, res, next) => {
    const time = now();

    // Drop finished windows now and then so the map can't grow without limit.
    if (buckets.size > 10_000) {
      for (const [key, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(key);
    }

    const body: unknown = req.body;
    const rawEmail = body && typeof body === 'object' ? (body as Record<string, unknown>).email : undefined;
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const key = `${req.ip ?? 'unknown'}|${email}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= time) {
      bucket = { count: 0, resetAt: time + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    if (bucket.count > max) {
      res.set('Retry-After', String(Math.ceil((bucket.resetAt - time) / 1000)));
      res.status(429).json({ error: TOO_MANY_ATTEMPTS });
      return;
    }
    next();
  };
}

/** Reads AUTH_RATE_LIMIT_MAX and AUTH_RATE_LIMIT_WINDOW_MS, with safe defaults (10 attempts per 15 minutes). */
export function authRateLimitFromEnv(env: NodeJS.ProcessEnv = process.env): RateLimitOptions {
  const max = Number.parseInt(env.AUTH_RATE_LIMIT_MAX ?? '', 10);
  const windowMs = Number.parseInt(env.AUTH_RATE_LIMIT_WINDOW_MS ?? '', 10);
  return {
    max: Number.isFinite(max) && max > 0 ? max : 10,
    windowMs: Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 15 * 60 * 1000
  };
}
