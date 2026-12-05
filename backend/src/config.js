import crypto from 'node:crypto';

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function int(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function loadConfig(env = process.env) {
  const apiKey = (env.COINGECKO_API_KEY || env.COINGECKO_PRO_API_KEY || '').trim();
  const plan = (env.COINGECKO_PLAN || 'pro').trim().toLowerCase() === 'demo' ? 'demo' : 'pro';
  const defaultCgBase =
    plan === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3';

  const heliusKey = (env.HELIUS_API_KEY || '').trim();
  const solanaRpcUrl =
    (env.SOLANA_MAINNET_RPC_URL || env.SOLANA_RPC_URL || '').trim() ||
    (heliusKey
      ? `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(heliusKey)}`
      : 'https://api.mainnet-beta.solana.com');

  const demoModeRaw = (env.DEMO_MODE || 'auto').trim().toLowerCase();
  const demoMode = ['auto', 'true', 'false'].includes(demoModeRaw) ? demoModeRaw : 'auto';

  const corsRaw = (env.CORS_ORIGINS || '*').trim();
  const corsOrigins =
    corsRaw === '*'
      ? '*'
      : corsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  const devAllowlist = (env.SEEKER_DEV_ALLOWLIST || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const jupiterApiKey = (env.JUPITER_API_KEY || '').trim();

  return Object.freeze({
    port: int(env.PORT, 3001, { min: 1, max: 65535 }),
    host: (env.HOST || '0.0.0.0').trim(),
    coingecko: Object.freeze({
      apiKey,
      plan,
      baseUrl: (env.COINGECKO_BASE_URL || defaultCgBase).replace(/\/+$/, ''),
      apiKeyHeader: plan === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key',
      timeoutMs: int(env.CG_TIMEOUT_MS, 10_000, { min: 1000, max: 30_000 }),
      cacheTtlMs: int(env.CACHE_TTL_MS, 45_000, { min: 0, max: 600_000 }),
      maxRetries: int(env.CG_MAX_RETRIES, 2, { min: 0, max: 4 }),
    }),
    demoMode,
    allowDemoFallbackOnError: bool(env.ALLOW_DEMO_FALLBACK_ON_ERROR, false),
    solanaRpcUrl,
    solanaRpcEnabled: bool(env.SOLANA_RPC_ENABLED, true),
    solanaRpcTimeoutMs: int(env.SOLANA_RPC_TIMEOUT_MS, 6_000, { min: 1000, max: 20_000 }),
    corsOrigins,
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 60, { min: 5, max: 100_000 }),
    siws: Object.freeze({
      domain: (env.SIWS_DOMAIN || 'seekerlens.app').trim(),
      uri: (env.SIWS_URI || 'https://seekerlens.app').trim(),
      ttlMs: int(env.SIWS_TTL_MS, 300_000, { min: 30_000, max: 900_000 }),
      sessionSecret: (env.SEEKER_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex'),
      sessionTtlMs: int(env.SEEKER_SESSION_TTL_MS, 30 * 60_000, { min: 60_000, max: 24 * 3600_000 }),
      devAllowlist: Object.freeze(devAllowlist),
    }),
    jupiter: Object.freeze({
      apiKey: jupiterApiKey,
      proxyEnabled: Boolean(jupiterApiKey),
      baseUrl: jupiterApiKey ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1',
      timeoutMs: int(env.JUPITER_TIMEOUT_MS, 12_000, { min: 1000, max: 30_000 }),
    }),
    serveWeb: bool(env.SERVE_WEB, true),
  });
}

export function effectiveDataMode(config) {
  if (config.demoMode === 'true') return 'demo';
  if (config.demoMode === 'false') return config.coingecko.apiKey ? 'live' : 'unconfigured';
  return config.coingecko.apiKey ? 'live' : 'demo';
}
