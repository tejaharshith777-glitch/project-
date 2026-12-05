/**
 * Lightweight in-memory fixed-window per-client rate limiter with periodic sweep.
 * No external store needed for single-instance hackathon deployments.
 */
export function createRateLimiter({ limit = 60, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  let lastSweep = now();

  return function rateLimit(req, res, next) {
    const t = now();
    if (t - lastSweep > windowMs) {
      for (const [k, v] of buckets) if (v.resetAt <= t) buckets.delete(k);
      lastSweep = t;
    }

    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= t) {
      bucket = { count: 0, resetAt: t + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - bucket.count)));

    if (bucket.count > limit) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - t) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        error: {
          code: 'PROXY_RATE_LIMITED',
          message: `Too many requests from this client. Retry in ${retrySec}s.`,
        },
      });
    }
    return next();
  };
}
