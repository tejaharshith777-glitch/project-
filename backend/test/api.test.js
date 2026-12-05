import test from 'node:test';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519.js';
import { getBase58Decoder } from '@solana/kit';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { BONK_MINT, DEMO_RUG_MINT } from '../src/demoData.js';

const b58 = getBase58Decoder();

async function withServer(env, overrides, fn) {
  const config = loadConfig({ SERVE_WEB: 'false', DEMO_MODE: 'auto', RATE_LIMIT_PER_MINUTE: '100', ...env });
  const app = createApp(config, overrides);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /api/health reports mode without leaking secrets', async () => {
  await withServer({ COINGECKO_API_KEY: 'super-secret-key', DEMO_MODE: 'auto' }, {}, async (base) => {
    const res = await fetch(`${base}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data, undefined);
    assert.equal(body.mode, 'live');
    assert.equal(body.coingeckoConfigured, true);
    assert.ok(!JSON.stringify(body).includes('super-secret-key'));
  });
});

test('GET /api/token/:address rejects invalid mints with 400', async () => {
  await withServer({}, {}, async (base) => {
    const res = await fetch(`${base}/api/token/not-a-mint`);
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'INVALID_SOLANA_ADDRESS');
  });
});

test('POST /api/scan resolves Jupiter QR links and returns demo risk report', async () => {
  await withServer({}, {}, async (base) => {
    const res = await fetch(`${base}/api/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: `https://jup.ag/swap/SOL-${BONK_MINT}` }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.token.address, BONK_MINT);
    assert.equal(body.data.isDemoData, true);
    assert.equal(body.data.scan.source, 'jup.ag');
    assert.equal(body.data.risk.verdict, 'LOW');
    assert.ok(body.data.coingecko.endpoints.some((e) => e.endsWith('/info')));
    assert.ok(body.data.coingecko.endpoints.some((e) => e.endsWith('/pools?page=1')));
  });
});

test('demo mode blocks swaps for synthetic honeypot and 404s unknown mints with clear guidance', async () => {
  await withServer({}, {}, async (base) => {
    const rug = await fetch(`${base}/api/token/${DEMO_RUG_MINT}`).then((r) => r.json());
    assert.equal(rug.data.risk.tradeGuardrails.swapAllowed, false);
    assert.equal(rug.data.risk.riskScore, 100);

    const missing = await fetch(`${base}/api/token/11111111111111111111111111111111`);
    const missingBody = await missing.json();
    assert.equal(missing.status, 404);
    assert.equal(missingBody.error.code, 'DEMO_FIXTURE_NOT_FOUND');
  });
});

test('GET /api/qr returns scannable seekerlens:// deep-link SVG and validates mint', async () => {
  await withServer({}, {}, async (base) => {
    const bad = await fetch(`${base}/api/qr?mint=nope`);
    assert.equal(bad.status, 400);

    const res = await fetch(`${base}/api/qr?mint=${BONK_MINT}&format=json`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.deepLink, `seekerlens://scan?mint=${BONK_MINT}`);
    assert.match(body.data.svg, /^<svg /);

    const svgRes = await fetch(`${base}/api/qr?mint=${BONK_MINT}`);
    assert.equal(svgRes.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
  });
});

test('raw CoinGecko passthrough is blocked outside live mode', async () => {
  await withServer({}, {}, async (base) => {
    const res = await fetch(`${base}/api/token/${BONK_MINT}/raw`);
    assert.equal(res.status, 409);
  });
});

test('Dexscreener pool link 404 returns actionable mint-vs-pool explanation in live mode', async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 404,
    headers: { get: () => null },
    json: async () => ({ error: 'not found' }),
  });
  await withServer({ COINGECKO_API_KEY: 'k', SOLANA_RPC_ENABLED: 'false' }, { fetchImpl }, async (base) => {
    const res = await fetch(`${base}/api/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: `https://dexscreener.com/solana/${BONK_MINT}` }),
    });
    const body = await res.json();
    assert.equal(res.status, 404);
    assert.match(body.error.message, /pool address/i);
  });
});

test('SIWS + SGT verification: valid signature grants SEEKER_VIP, single-use nonce blocks replay, tampered signature rejected', async () => {
  const privKey = ed25519.utils.randomSecretKey();
  const pubKey = ed25519.getPublicKey(privKey);
  const wallet = b58.decode(pubKey);
  const fakeSgtMint = '7mHuSNnTjZGCdRoDMWzkUXKN2UUfTbRqAGvjq3g49ex';

  await withServer(
    { SOLANA_RPC_ENABLED: 'false' },
    { sgtLookup: async (addr) => ({ mints: addr === wallet ? [fakeSgtMint] : [], memberNumbers: ['42'] }) },
    async (base) => {
      const challengeRes = await fetch(`${base}/api/siws/nonce`, { method: 'POST' }).then((r) => r.json());
      assert.equal(challengeRes.success, true);
      const issued = challengeRes.data;
      assert.equal(issued.chainId, 'solana:mainnet');

      const messageBytes = createSignInMessage({ ...issued, address: wallet });
      const sig = ed25519.sign(messageBytes, privKey);
      const payload = {
        address: wallet,
        nonce: issued.nonce,
        signature: Array.from(sig),
        signedMessage: Array.from(messageBytes),
      };

      const verifyRes = await fetch(`${base}/api/seeker/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const verifyBody = await verifyRes.json();
      assert.equal(verifyRes.status, 200, JSON.stringify(verifyBody));
      assert.equal(verifyBody.data.walletVerified, true);
      assert.equal(verifyBody.data.isSeekerGenesisHolder, true);
      assert.equal(verifyBody.data.tier, 'SEEKER_VIP');
      assert.deepEqual(verifyBody.data.sgtMints, [fakeSgtMint]);
      assert.equal(verifyBody.data.perks.defaultSlippageBps, 50);
      assert.equal(verifyBody.data.perks.strictAuthorityGuard, true);

      // Replay of the consumed nonce must fail even with a valid signature.
      const replay = await fetch(`${base}/api/seeker/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(replay.status, 400);
      const replayBody = await replay.json();
      assert.match(replayBody.error.message, /expired or already used/i);

      // Session token authenticates subsequent requests.
      const sessionRes = await fetch(`${base}/api/session`, {
        headers: { authorization: `Bearer ${verifyBody.data.sessionToken}` },
      }).then((r) => r.json());
      assert.equal(sessionRes.data.authenticated, true);
      assert.equal(sessionRes.data.tier, 'SEEKER_VIP');
      assert.equal(sessionRes.data.address, wallet);

      // Fresh challenge signed by a DIFFERENT key claiming the same wallet must fail.
      const challenge2 = (await fetch(`${base}/api/siws/nonce`, { method: 'POST' }).then((r) => r.json())).data;
      const msg2 = createSignInMessage({ ...challenge2, address: wallet });
      const attackerPriv = ed25519.utils.randomSecretKey();
      const badSig = ed25519.sign(msg2, attackerPriv);
      const forged = await fetch(`${base}/api/seeker/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          address: wallet,
          nonce: challenge2.nonce,
          signature: Array.from(badSig),
          signedMessage: Array.from(msg2),
        }),
      });
      assert.equal(forged.status, 401);
    },
  );
});

test('per-IP rate limiter returns 429 once limit exceeded', async () => {
  await withServer({ RATE_LIMIT_PER_MINUTE: '5' }, {}, async (base) => {
    let lastStatus = 200;
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`${base}/api/token/${BONK_MINT}`);
      lastStatus = res.status;
    }
    assert.equal(lastStatus, 429);
    // /api/health is exempt for uptime probes
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
  });
});
