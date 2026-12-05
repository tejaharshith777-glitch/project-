import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import QRCode from 'qrcode';
import { effectiveDataMode } from './config.js';
import { createCoinGeckoClient, UpstreamError } from './coingecko.js';
import { createSolanaRpcClient } from './solanaRpc.js';
import { analyzeMint, REPORT_SCHEMA_VERSION } from './analyze.js';
import { extractMintFromInput, isValidSolanaAddress } from './solanaAddress.js';
import { createRateLimiter } from './rateLimit.js';
import { createSeekerVerifier } from './siws.js';
import { createJupiterRelay } from './jupiter.js';
import { DEMO_TOKENS } from './demoData.js';
import { RISK_MODEL_VERSION } from './riskEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function safeError(err) {
  if (err instanceof UpstreamError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  return { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Unexpected proxy error.' };
}

function getBearer(req) {
  const header = req.headers.authorization || '';
  const token = req.headers['x-seeker-session'];
  if (typeof token === 'string' && token) return token;
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

export function createApp(config, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || globalThis.fetch;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.use(
    cors({
      origin:
        config.corsOrigins === '*'
          ? '*'
          : (origin, cb) => {
              // Native Android MWA / fetch requests may omit Origin entirely.
              if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
              return cb(null, false);
            },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Seeker-Session'],
      maxAge: 600,
    }),
  );

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  const cgClient =
    overrides.cgClient || createCoinGeckoClient(config.coingecko, { fetchImpl, sleepImpl: overrides.sleepImpl });
  const rpcClient =
    overrides.rpcClient ||
    createSolanaRpcClient({
      rpcUrl: config.solanaRpcUrl,
      enabled: config.solanaRpcEnabled,
      timeoutMs: config.solanaRpcTimeoutMs,
      fetchImpl,
    });
  const seekerVerifier =
    overrides.seekerVerifier || createSeekerVerifier(config, { sgtLookup: overrides.sgtLookup });
  const jupiterRelay = overrides.jupiterRelay || createJupiterRelay(config.jupiter, { fetchImpl });
  const apiLimiter = createRateLimiter({ limit: config.rateLimitPerMinute });

  // Health & capabilities (no rate limit so load balancers / judges can poll freely)
  app.get('/api/health', (req, res) => {
    res.json({
      success: true,
      service: 'seekerlens-proxy',
      version: '1.0.0',
      reportSchemaVersion: REPORT_SCHEMA_VERSION,
      riskModelVersion: RISK_MODEL_VERSION,
      mode: effectiveDataMode(config),
      coingeckoConfigured: Boolean(config.coingecko.apiKey),
      coingeckoPlan: config.coingecko.plan,
      solanaRpcEnabled: config.solanaRpcEnabled,
      jupiterProxyEnabled: config.jupiter.proxyEnabled,
      jupiterFallbackBaseUrl: 'https://lite-api.jup.ag/swap/v1',
      cache: cgClient.cacheStats?.() || null,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/demo-tokens', (req, res) => {
    res.json({ success: true, data: DEMO_TOKENS });
  });

  app.get('/api/session', (req, res) => {
    const session = seekerVerifier.verifySession(getBearer(req));
    if (!session) {
      return res.json({ success: true, data: { authenticated: false, tier: 'STANDARD' } });
    }
    return res.json({
      success: true,
      data: {
        authenticated: true,
        address: session.sub,
        tier: session.tier,
        sgtMints: session.sgtMints,
        perks: session.perks,
        expiresAt: new Date(session.exp).toISOString(),
      },
    });
  });

  app.use('/api', apiLimiter);

  async function handleAnalyze(req, res, rawInput, source = 'direct') {
    let parsed;
    try {
      parsed = extractMintFromInput(rawInput);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_SOLANA_INPUT', message: err.message },
      });
    }
    try {
      const report = await analyzeMint(parsed.mint, { config, cgClient, rpcClient });
      report.scan = { input: String(rawInput).slice(0, 300), resolvedMint: parsed.mint, source: parsed.source, kind: parsed.kind };
      return res.json({ success: true, data: report });
    } catch (err) {
      const e = safeError(err);
      if (parsed.kind === 'pool_or_mint' && e.code === 'TOKEN_NOT_INDEXED') {
        e.message =
          'That Dexscreener link points to a DEX pool address, not a token mint indexed under /tokens/{address}. Copy the token CA (mint address) instead.';
      }
      if (e.statusCode >= 500) console.error('[seekerlens] analyze error:', err?.code || err?.message);
      return res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
    }
  }

  // Primary mobile endpoint: full normalized report + risk score
  app.get('/api/token/:address', async (req, res) => {
    const { address } = req.params;
    if (!isValidSolanaAddress(address)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_SOLANA_ADDRESS', message: 'Expected a valid 32-byte base58 Solana mint address.' },
      });
    }
    return handleAnalyze(req, res, address, 'path');
  });

  // Scanner endpoint: accepts raw QR payload (mint, DEX link, Solana Pay URI, seekerlens:// deep link)
  app.post('/api/scan', async (req, res) => {
    const input = req.body?.input ?? req.body?.qr ?? req.body?.url;
    return handleAnalyze(req, res, input, 'scan');
  });

  // Raw CoinGecko passthrough bundle for judges / debugging (key still stays server-side)
  app.get('/api/token/:address/raw', async (req, res) => {
    const { address } = req.params;
    if (!isValidSolanaAddress(address)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_SOLANA_ADDRESS', message: 'Expected a valid 32-byte base58 Solana mint address.' },
      });
    }
    try {
      if (effectiveDataMode(config) !== 'live') {
        return res.status(409).json({
          success: false,
          error: { code: 'NOT_IN_LIVE_MODE', message: 'Raw CoinGecko passthrough requires COINGECKO_API_KEY (live mode).' },
        });
      }
      const bundle = await cgClient.getTokenBundle(address);
      return res.json({ success: true, cached: bundle.cached, data: bundle });
    } catch (err) {
      const e = safeError(err);
      return res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
    }
  });

  // Scannable deep-link QR (point Seeker camera at the web companion to open the token in the Android app)
  app.get('/api/qr', async (req, res) => {
    const mint = typeof req.query.mint === 'string' ? req.query.mint.trim() : '';
    if (!isValidSolanaAddress(mint)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_SOLANA_ADDRESS', message: 'Valid mint query param required.' },
      });
    }
    const deepLink = `seekerlens://scan?mint=${mint}`;
    try {
      const svg = await QRCode.toString(deepLink, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
        color: { dark: '#070B14', light: '#FFFFFF' },
      });
      if (req.query.format === 'json') {
        return res.json({ success: true, data: { deepLink, mint, svg } });
      }
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(svg);
    } catch {
      return res.status(500).json({
        success: false,
        error: { code: 'QR_ERROR', message: 'Could not generate QR code.' },
      });
    }
  });

  // ── Seeker Genesis Token (SGT) verification: SIWS + mainnet Token-2022 group check ──
  app.post('/api/siws/nonce', (req, res) => {
    return res.json({ success: true, data: seekerVerifier.issueChallenge() });
  });

  app.post('/api/seeker/verify', async (req, res) => {
    try {
      const { ok, statusCode, result, error } = await seekerVerifier.verifyChallenge(req.body);
      if (!ok) {
        return res.status(statusCode).json({ success: false, error: { code: 'SEEKER_VERIFY_FAILED', message: error } });
      }
      return res.json({ success: true, data: result });
    } catch (err) {
      console.error('[seekerlens] seeker verify error:', err?.message);
      return res.status(500).json({
        success: false,
        error: { code: 'SEEKER_VERIFY_ERROR', message: 'Seeker verification failed unexpectedly.' },
      });
    }
  });

  // ── Optional server-side Jupiter relay (when JUPITER_API_KEY is configured) ──
  app.get('/api/swap/quote', async (req, res) => {
    try {
      const session = seekerVerifier.verifySession(getBearer(req));
      const quote = await jupiterRelay.getQuote(req.query);
      return res.json({ success: true, tier: session?.tier || 'STANDARD', data: quote });
    } catch (err) {
      const e = safeError(err);
      return res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
    }
  });

  app.post('/api/swap/build', async (req, res) => {
    try {
      const session = seekerVerifier.verifySession(getBearer(req));
      const body = { ...(req.body || {}) };
      if (body.prioritizationFeeLamports === 'auto_vip') {
        body.prioritizationFeeLamports = session?.tier === 'SEEKER_VIP' ? 2_000_000 : 500_000;
      }
      const built = await jupiterRelay.buildSwap(body);
      return res.json({ success: true, tier: session?.tier || 'STANDARD', data: built });
    } catch (err) {
      const e = safeError(err);
      return res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Unknown API route.' } });
  });

  // Web companion / live demo dashboard (optional, zero build step)
  if (config.serveWeb) {
    app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '5m', index: 'index.html' }));
  }

  // JSON error handler (malformed JSON bodies, etc.)
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const isBodyError = err?.type === 'entity.parse.failed' || err instanceof SyntaxError;
    return res.status(isBodyError ? 400 : 500).json({
      success: false,
      error: {
        code: isBodyError ? 'INVALID_JSON' : 'INTERNAL_ERROR',
        message: isBodyError ? 'Request body must be valid JSON.' : 'Unexpected proxy error.',
      },
    });
  });

  return app;
}
