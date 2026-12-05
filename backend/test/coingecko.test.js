import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { createCoinGeckoClient, TtlCache, UpstreamError } from '../src/coingecko.js';
import { BONK_MINT } from '../src/demoData.js';

const TOKEN_OK = { data: { id: `solana_${BONK_MINT}`, type: 'token', attributes: { symbol: 'BONK' } } };

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  };
}

function makeClient(fetchImpl, env = {}) {
  const config = loadConfig({ COINGECKO_API_KEY: 'cg-secret-test-key', CG_MAX_RETRIES: '2', ...env });
  return createCoinGeckoClient(config.coingecko, { fetchImpl, sleepImpl: async () => {} });
}

test('sends Pro API key header server-side without exposing it in errors', async () => {
  let seenHeaders = null;
  let seenUrl = null;
  const cg = makeClient(async (url, init) => {
    seenUrl = url;
    seenHeaders = init.headers;
    if (url.includes('?include=top_pools')) return jsonResponse(TOKEN_OK);
    return jsonResponse(null, 404);
  });
  const bundle = await cg.getTokenBundle(BONK_MINT);
  assert.equal(bundle.tokenJson.data.attributes.symbol, 'BONK');
  assert.equal(seenHeaders['x-cg-pro-api-key'], 'cg-secret-test-key');
  assert.ok(!seenUrl.includes('cg-secret-test-key'));
  assert.deepEqual(bundle.missingEndpoints.sort(), ['info', 'pools', 'top_holders']);
});

test('demo plan uses x-cg-demo-api-key and public base URL', async () => {
  let seenHeaders = null;
  let seenUrl = null;
  const cg = makeClient(
    async (url, init) => {
      seenUrl = url;
      seenHeaders = init.headers;
      if (url.includes('?include=top_pools')) return jsonResponse(TOKEN_OK);
      return jsonResponse(null, 404);
    },
    { COINGECKO_PLAN: 'demo' },
  );
  await cg.getTokenBundle(BONK_MINT);
  assert.ok(seenUrl.startsWith('https://api.coingecko.com/api/v3/onchain/networks/solana/'));
  assert.equal(seenHeaders['x-cg-demo-api-key'], 'cg-secret-test-key');
});

test('retries 429 with Retry-After and succeeds without caching failures', async () => {
  let calls = 0;
  const cg = makeClient(async (url) => {
    if (!url.includes('?include=top_pools')) return jsonResponse(null, 404);
    calls += 1;
    if (calls <= 2) return jsonResponse({ error: 'slow down' }, 429, { 'retry-after': '0' });
    return jsonResponse(TOKEN_OK);
  });
  const bundle = await cg.getTokenBundle(BONK_MINT);
  assert.equal(calls, 3);
  assert.equal(bundle.cached, false);
});

test('401/403 auth failures are NOT retried', async () => {
  let calls = 0;
  const cg = makeClient(async () => {
    calls += 1;
    return jsonResponse({ error: 'unauthorized' }, 401);
  });
  await assert.rejects(() => cg.getTokenBundle(BONK_MINT), (err) => {
    assert.ok(err instanceof UpstreamError);
    assert.equal(err.code, 'COINGECKO_AUTH_FAILED');
    assert.ok(!err.message.includes('cg-secret-test-key'));
    return true;
  });
  assert.equal(calls, 1);
});

test('404 on token throws TOKEN_NOT_INDEXED without retries', async () => {
  let calls = 0;
  const cg = makeClient(async () => {
    calls += 1;
    return jsonResponse({ error: 'not found' }, 404);
  });
  await assert.rejects(() => cg.getTokenBundle(BONK_MINT), (err) => err.code === 'TOKEN_NOT_INDEXED' && err.statusCode === 404);
  assert.equal(calls, 1);
});

test('coalesces concurrent scans of the same mint into one upstream flight and caches result', async () => {
  let tokenCalls = 0;
  const cg = makeClient(async (url) => {
    if (url.includes('?include=top_pools')) {
      tokenCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return jsonResponse(TOKEN_OK);
    }
    return jsonResponse({ data: [] });
  });
  const results = await Promise.all(Array.from({ length: 8 }, () => cg.getTokenBundle(BONK_MINT)));
  assert.equal(tokenCalls, 1);
  assert.equal(results.filter((r) => !r.cached).length, 1);
  const again = await cg.getTokenBundle(BONK_MINT);
  assert.equal(again.cached, true);
  assert.equal(tokenCalls, 1);
});

test('TtlCache expires entries and evicts oldest beyond maxEntries', () => {
  let t = 1000;
  const cache = new TtlCache({ ttlMs: 100, maxEntries: 2, now: () => t });
  cache.set('a', 1);
  cache.set('b', 2);
  t += 50;
  assert.equal(cache.get('a'), 1); // refreshes LRU
  cache.set('c', 3); // evicts 'b'
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  t += 101;
  assert.equal(cache.get('a'), undefined);
});
