export class UpstreamError extends Error {
  constructor(message, { statusCode = 502, code = 'UPSTREAM_ERROR', retryAfterMs = null, cause = null } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    if (cause) this.cause = cause;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseRetryAfter(header) {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(10_000, Math.max(0, seconds * 1000));
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.min(10_000, Math.max(0, date - Date.now()));
  return null;
}

/**
 * Small bounded TTL cache with in-flight request coalescing.
 * Prevents cache stampedes when multiple Seeker devices scan the same trending mint simultaneously
 * and keeps memory bounded on long-lived public deployments.
 */
export class TtlCache {
  constructor({ ttlMs = 45_000, maxEntries = 250, now = () => Date.now() } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
    this.inflight = new Map();
  }

  get(key) {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.value;
  }

  set(key, value) {
    if (this.ttlMs <= 0) return;
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
  }

  async wrap(key, factory) {
    const cached = this.get(key);
    if (cached !== undefined) return { value: cached, cached: true };
    if (this.inflight.has(key)) {
      const value = await this.inflight.get(key);
      return { value, cached: true };
    }
    const promise = (async () => {
      try {
        const value = await factory();
        this.set(key, value);
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    const value = await promise;
    return { value, cached: false };
  }

  stats() {
    return { size: this.entries.size, inflight: this.inflight.size, ttlMs: this.ttlMs };
  }
}

/**
 * Resilient CoinGecko Onchain API client.
 * Uses native fetch (Node >= 20.18), never logs or serializes the API key, retries 429/5xx with
 * exponential backoff + Retry-After support, and treats 404 on optional sub-resources as non-fatal.
 */
export function createCoinGeckoClient(config, { fetchImpl = globalThis.fetch, sleepImpl = sleep } = {}) {
  const cache = new TtlCache({ ttlMs: config.cacheTtlMs });

  async function request(path, { allowNotFound = false } = {}) {
    if (!config.apiKey) {
      throw new UpstreamError('CoinGecko API key is not configured on the proxy.', {
        statusCode: 503,
        code: 'COINGECKO_NOT_CONFIGURED',
      });
    }
    const url = `${config.baseUrl}${path}`;
    let lastError = null;

    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      if (attempt > 0) {
        const backoff = Math.min(4_000, 500 * 2 ** (attempt - 1));
        await sleepImpl(lastError?.retryAfterMs ?? backoff + Math.floor(Math.random() * 150));
      }
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            [config.apiKeyHeader]: config.apiKey,
            'user-agent': 'SeekerLens-Proxy/1.0',
          },
          signal: AbortSignal.timeout(config.timeoutMs),
        });
      } catch (err) {
        lastError = new UpstreamError(
          err?.name === 'TimeoutError' || err?.name === 'AbortError'
            ? 'CoinGecko API request timed out.'
            : 'Could not reach CoinGecko API.',
          { statusCode: 504, code: 'COINGECKO_NETWORK_ERROR', cause: err },
        );
        continue;
      }

      if (response.status === 404) {
        if (allowNotFound) return null;
        throw new UpstreamError(
          'CoinGecko has no indexed onchain data for this Solana mint yet (no tracked DEX pools, or not a token mint).',
          { statusCode: 404, code: 'TOKEN_NOT_INDEXED' },
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new UpstreamError(
          'CoinGecko rejected the proxy API key (check plan onchain access and Pro vs Demo key header).',
          { statusCode: 502, code: 'COINGECKO_AUTH_FAILED' },
        );
      }

      if (response.status === 429 || response.status >= 500) {
        lastError = new UpstreamError(
          response.status === 429
            ? 'CoinGecko rate limit reached. Please retry in a few seconds.'
            : `CoinGecko upstream error (HTTP ${response.status}).`,
          {
            statusCode: response.status === 429 ? 429 : 502,
            code: response.status === 429 ? 'COINGECKO_RATE_LIMITED' : 'COINGECKO_UPSTREAM_ERROR',
            retryAfterMs: parseRetryAfter(response.headers?.get?.('retry-after')),
          },
        );
        continue;
      }

      if (!response.ok) {
        throw new UpstreamError(`Unexpected CoinGecko response (HTTP ${response.status}).`, {
          statusCode: 502,
          code: 'COINGECKO_UNEXPECTED_STATUS',
        });
      }

      try {
        return await response.json();
      } catch (err) {
        lastError = new UpstreamError('CoinGecko returned malformed JSON.', {
          statusCode: 502,
          code: 'COINGECKO_BAD_JSON',
          cause: err,
        });
      }
    }
    throw lastError || new UpstreamError('CoinGecko request failed.', { statusCode: 502 });
  }

  async function getTokenBundle(mint) {
    const key = `bundle:${mint}`;
    const { value, cached } = await cache.wrap(key, async () => {
      const base = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
      // Token lookup must succeed; info/pools/top_holders are best-effort so brand-new tokens
      // missing indexer metadata still get scored from whatever CoinGecko has.
      const tokenJson = await request(`${base}?include=top_pools`, { allowNotFound: false });
      const [infoJson, poolsJson, holdersJson] = await Promise.all([
        request(`${base}/info`, { allowNotFound: true }).catch(() => null),
        request(`${base}/pools?page=1`, { allowNotFound: true }).catch(() => null),
        request(`${base}/top_holders`, { allowNotFound: true }).catch(() => null),
      ]);
      const missing = [
        !infoJson && 'info',
        !poolsJson && 'pools',
        !holdersJson && 'top_holders',
      ].filter(Boolean);
      return { tokenJson, infoJson, poolsJson, holdersJson, fetchedAt: new Date().toISOString(), missingEndpoints: missing };
    });
    return { ...value, cached };
  }

  return {
    request,
    getTokenBundle,
    cacheStats: () => cache.stats(),
    endpointsFor: (mint) => [
      `/onchain/networks/solana/tokens/${mint}?include=top_pools`,
      `/onchain/networks/solana/tokens/${mint}/info`,
      `/onchain/networks/solana/tokens/${mint}/pools?page=1`,
      `/onchain/networks/solana/tokens/${mint}/top_holders`,
    ],
  };
}
