import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTokenBundle } from '../src/normalize.js';
import { computeRisk } from '../src/riskEngine.js';
import { getDemoBundle, BONK_MINT, DEMO_RUG_MINT } from '../src/demoData.js';
import { USDC_MINT, WSOL_MINT } from '../src/solanaAddress.js';

const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const MINT = BONK_MINT;

function baseBundle(overrides = {}) {
  return {
    tokenJson: {
      data: {
        attributes: {
          name: 'Test Token',
          symbol: 'TEST',
          price_usd: '0.01',
          fdv_usd: '1000000',
          market_cap_usd: '1000000',
          total_reserve_in_usd: '150000',
          volume_usd: { h24: '200000' },
        },
      },
    },
    infoJson: {
      data: {
        attributes: {
          gt_score: 72,
          is_honeypot: 'no',
          mint_authority: 'no',
          freeze_authority: 'no',
          developer_holding_percentage: '0',
          websites: ['https://test.example'],
          holders: { count: 5000, distribution_percentage: { top_10: '18.5' } },
        },
      },
    },
    poolsJson: {
      data: [
        {
          attributes: {
            address: 'PoolMain111111111111111111111111111111111111',
            name: 'TEST / SOL',
            reserve_in_usd: '150000',
            pool_created_at: new Date(NOW - 90 * 24 * 3600_000).toISOString(),
            volume_usd: { h24: '200000' },
            price_change_percentage: { h24: '3.2' },
            transactions: { h24: { buys: 600, sells: 500 } },
          },
          relationships: {
            base_token: { data: { id: `solana_${MINT}` } },
            quote_token: { data: { id: `solana_${WSOL_MINT}` } },
            dex: { data: { id: 'raydium' } },
          },
        },
      ],
    },
    holdersJson: null,
    rpcMint: null,
    ...overrides,
  };
}

function scoreBundle(bundle) {
  const metrics = normalizeTokenBundle({ address: MINT, now: NOW, ...bundle });
  return { metrics, risk: computeRisk(metrics) };
}

test('healthy established token scores LOW with full coverage once RPC cross-check is included', () => {
  const { risk } = scoreBundle(baseBundle());
  assert.equal(risk.verdict, 'LOW');
  assert.ok(risk.riskScore <= 10, `expected <=10, got ${risk.riskScore}`);
  assert.ok(risk.coveragePct >= 90); // token program unknown without RPC -> 92%
  assert.equal(risk.checks.find((c) => c.id === 'insufficient_data'), undefined);
  assert.equal(risk.tradeGuardrails.swapAllowed, true);
  assert.equal(risk.tradeGuardrails.recommendedSlippageBps, 50);
  assert.equal(risk.tradeGuardrails.maxTradeUsdFor1PctImpact, 750);

  const withRpc = scoreBundle(
    baseBundle({
      rpcMint: {
        notMint: false,
        program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        mintAuthority: null,
        freezeAuthority: null,
        decimals: 6,
        supply: 100_000_000,
        extensions: null,
      },
    }),
  );
  assert.equal(withRpc.risk.coveragePct, 100);
});

test('confirmed honeypot hard-blocks swaps and forces EXTREME regardless of liquidity', () => {
  const b = baseBundle();
  b.infoJson.data.attributes.is_honeypot = 'yes';
  const { risk } = scoreBundle(b);
  assert.equal(risk.verdict, 'EXTREME');
  assert.equal(risk.riskScore, 100);
  assert.ok(risk.hardBlocks.includes('CONFIRMED_HONEYPOT'));
  assert.equal(risk.tradeGuardrails.swapAllowed, false);
});

test('boolean and address-string authority representations are normalized correctly', () => {
  const b = baseBundle();
  b.infoJson.data.attributes.mint_authority = '7mHuSNnTjZGCdRoDMWzkUXKN2UUfTbRqAGvjq3g49ex';
  b.infoJson.data.attributes.freeze_authority = true;
  const { risk } = scoreBundle(b);
  assert.equal(risk.riskScore, 50); // 22 + 16 = 38 floored to HIGH (50) for high-severity authority failure
  assert.equal(risk.verdict, 'HIGH');
});

test('Solana RPC mint account overrides stale CoinGecko authority flags', () => {
  const b = baseBundle({
    rpcMint: {
      notMint: false,
      program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      mintAuthority: null,
      freezeAuthority: null,
      decimals: 6,
      supply: 100_000_000,
      extensions: null,
    },
  });
  b.infoJson.data.attributes.mint_authority = 'yes';
  const { metrics, risk } = scoreBundle(b);
  assert.equal(metrics.mintAuthority, 'revoked');
  assert.equal(metrics.authoritySource, 'solana_rpc_verified');
  assert.equal(risk.verdict, 'LOW');
});

test('Token-2022 default-frozen and permanent delegate hard-block swaps', () => {
  const { risk } = scoreBundle(
    baseBundle({
      rpcMint: {
        notMint: false,
        program: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
        mintAuthority: null,
        freezeAuthority: null,
        decimals: 6,
        supply: 1_000_000,
        extensions: { defaultAccountState: 'frozen', permanentDelegate: 'SomeDelegate1111111111111111111111111111111', transferHook: null, transferFeeBps: null },
      },
    }),
  );
  assert.ok(risk.hardBlocks.includes('TOKEN_2022_DEFAULT_FROZEN'));
  assert.equal(risk.tradeGuardrails.swapAllowed, false);
  assert.equal(risk.verdict, 'EXTREME');
});

test('missing/unknown fields are never scored as a clean pass', () => {
  const { risk } = scoreBundle({
    address: MINT,
    tokenJson: { data: { attributes: { name: 'Ghost', symbol: 'GHOST' } } },
    infoJson: null,
    poolsJson: null,
    holdersJson: null,
    rpcMint: null,
  });
  assert.equal(risk.coveragePct, 0);
  assert.ok(risk.riskScore >= 18, `expected uncertainty penalty, got ${risk.riskScore}`);
  assert.equal(risk.checks.find((c) => c.id === 'honeypot').status, 'unknown');
});

test('regulated stablecoin issuer authorities are classified as reference, not rug', () => {
  const demo = getDemoBundle(USDC_MINT);
  const metrics = normalizeTokenBundle({ address: USDC_MINT, ...demo });
  assert.equal(metrics.mintAuthority, 'active');
  assert.equal(metrics.freezeAuthority, 'active');
  const risk = computeRisk(metrics);
  assert.equal(risk.isReferenceAsset, true);
  assert.equal(risk.verdict, 'LOW');
  assert.ok(risk.riskScore <= 15);
});

test('quote-side pool transactions invert buys/sells relative to scanned token', () => {
  const b = baseBundle();
  const pool = b.poolsJson.data[0];
  pool.relationships.base_token.data.id = `solana_${USDC_MINT}`;
  pool.relationships.quote_token.data.id = `solana_${MINT}`;
  pool.attributes.transactions.h24 = { buys: 900, sells: 100 }; // 900 USDC->TEST buys = 900 TEST sells
  const { metrics } = scoreBundle(b);
  assert.equal(metrics.buys24h, 100);
  assert.equal(metrics.sells24h, 900);
});

test('labelled LP / program accounts are excluded from top-10 concentration when full top-10 present', () => {
  const b = baseBundle();
  b.infoJson.data.attributes.holders.distribution_percentage.top_10 = '85.0';
  const holders = Array.from({ length: 10 }, (_, i) => ({
    address: `Holder${i}11111111111111111111111111111111111`,
    percentage: i < 2 ? '35.0' : '1.5',
    label: i === 0 ? 'Raydium LP' : null,
  }));
  b.holdersJson = { data: { attributes: { holders } } };
  const { metrics, risk } = scoreBundle(b);
  assert.equal(metrics.top10Basis, 'top_10_excluding_labelled_lp_and_program_accounts');
  assert.equal(metrics.top10Pct, 47); // index 0 (35% LP) excluded; 35% (index 1) + 8 * 1.5% = 47%
  assert.equal(metrics.top10RawPct, 85);
  assert.equal(risk.checks.find((c) => c.id === 'top10_concentration').points, 9); // 40–60% band, not >=80%
});

test('main pool age uses deepest pool rather than an ancient dust pool', () => {
  const b = baseBundle();
  b.poolsJson.data.push({
    attributes: {
      address: 'DustPool1111111111111111111111111111111111111',
      name: 'TEST / SOL',
      reserve_in_usd: '50',
      pool_created_at: new Date(NOW - 400 * 24 * 3600_000).toISOString(),
      transactions: { h24: { buys: 0, sells: 0 } },
    },
    relationships: {
      base_token: { data: { id: `solana_${MINT}` } },
      dex: { data: { id: 'raydium' } },
    },
  });
  b.poolsJson.data[0].attributes.pool_created_at = new Date(NOW - 2 * 3600_000).toISOString();
  const { metrics, risk } = scoreBundle(b);
  assert.ok(metrics.mainPoolAgeHours < 2.1);
  assert.ok(metrics.oldestPoolAgeHours > 400 * 24 - 1);
  assert.equal(risk.checks.find((c) => c.id === 'main_pool_age').points, 10);
});

test('zero liquidity hard-blocks swaps', () => {
  const b = baseBundle();
  b.tokenJson.data.attributes.total_reserve_in_usd = '0';
  b.poolsJson.data[0].attributes.reserve_in_usd = '0';
  const { risk } = scoreBundle(b);
  assert.ok(risk.hardBlocks.includes('NO_TRADABLE_LIQUIDITY'));
  assert.equal(risk.tradeGuardrails.swapAllowed, false);
});

test('synthetic honeypot demo fixture scores EXTREME', () => {
  const demo = getDemoBundle(DEMO_RUG_MINT);
  const metrics = normalizeTokenBundle({ address: DEMO_RUG_MINT, ...demo });
  const risk = computeRisk(metrics);
  assert.equal(risk.verdict, 'EXTREME');
  assert.equal(risk.riskScore, 100);
});
