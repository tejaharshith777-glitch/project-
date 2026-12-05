import { normalizeTokenBundle } from './normalize.js';
import { computeRisk } from './riskEngine.js';
import { getDemoBundle } from './demoData.js';
import { effectiveDataMode } from './config.js';
import { UpstreamError } from './coingecko.js';

export const REPORT_SCHEMA_VERSION = 1;

/**
 * Runs the full SeekerLens pipeline for a validated Solana mint:
 * CoinGecko Onchain (token+top_pools, info, pools, top_holders) + Solana RPC mint cross-check
 * -> normalized metrics -> explainable rug risk report.
 */
export async function analyzeMint(mint, { config, cgClient, rpcClient }) {
  const mode = effectiveDataMode(config);
  let dataSource = 'coingecko';
  let notes = [];
  let bundle = null;
  let usedDemoFallback = false;

  if (mode === 'unconfigured') {
    throw new UpstreamError(
      'Proxy has no COINGECKO_API_KEY configured and DEMO_MODE=false. Set COINGECKO_API_KEY in backend/.env.',
      { statusCode: 503, code: 'COINGECKO_NOT_CONFIGURED' },
    );
  }

  if (mode === 'demo') {
    bundle = getDemoBundle(mint);
    if (!bundle) {
      throw new UpstreamError(
        'Proxy is running in offline DEMO mode without a CoinGecko API key. Try BONK, USDC, or one of the demo chips, or set COINGECKO_API_KEY for any Solana mint.',
        { statusCode: 404, code: 'DEMO_FIXTURE_NOT_FOUND' },
      );
    }
    dataSource = 'demo';
    notes.push('Offline demo fixture — clearly-labelled sample CoinGecko Onchain payload. Set COINGECKO_API_KEY on the proxy for live mainnet data.');
  } else {
    try {
      bundle = await cgClient.getTokenBundle(mint);
    } catch (err) {
      if (config.allowDemoFallbackOnError && err?.code !== 'TOKEN_NOT_INDEXED') {
        const demo = getDemoBundle(mint);
        if (demo) {
          bundle = demo;
          usedDemoFallback = true;
          dataSource = 'demo_fallback';
          notes.push(`Live CoinGecko request failed (${err.code || 'UPSTREAM_ERROR'}); showing clearly-labelled demo fixture instead.`);
        }
      }
      if (!bundle) throw err;
    }
  }

  if (bundle.missingEndpoints?.length) {
    notes.push(`CoinGecko did not return: ${bundle.missingEndpoints.join(', ')} (common on very new tokens). Missing fields are marked unknown, not safe.`);
  }

  // Cross-check mint/freeze authorities directly against Solana mainnet RPC (skipped for synthetic demo fixtures
  // and skipped in live mode if RPC is unreachable).
  let rpcMint = null;
  if (dataSource === 'coingecko' && rpcClient) {
    const holderAddrs = (bundle.holdersJson?.data?.attributes?.holders || [])
      .slice(0, 10)
      .map((h) => h?.address)
      .filter(Boolean);
    rpcMint = await rpcClient.getMintDetails(mint, holderAddrs);
    if (!rpcMint) {
      notes.push('Solana RPC cross-check unavailable; authority flags fall back to CoinGecko /info.');
    } else if (rpcMint.notMint) {
      notes.push('Address resolved on CoinGecko but is not an initialized SPL mint account on mainnet RPC.');
    }
  }

  const metrics = normalizeTokenBundle({
    address: mint,
    tokenJson: bundle.tokenJson,
    infoJson: bundle.infoJson,
    poolsJson: bundle.poolsJson,
    holdersJson: bundle.holdersJson,
    rpcMint,
  });
  const risk = computeRisk(metrics);

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    scannedAt: new Date().toISOString(),
    cached: Boolean(bundle.cached),
    dataSource,
    isDemoData: dataSource !== 'coingecko',
    usedDemoFallback,
    notes,
    attribution: 'Onchain market, pool, and holder data provided by CoinGecko API (GeckoTerminal).',
    coingecko: {
      plan: config.coingecko.plan,
      endpoints: cgClient.endpointsFor(mint),
      missingEndpoints: bundle.missingEndpoints || [],
    },
    solanaVerification: rpcMint && !rpcMint.notMint
      ? {
          verified: true,
          source: 'solana_rpc',
          tokenProgram: rpcMint.program,
          decimals: rpcMint.decimals,
          supply: rpcMint.supply,
          slot: rpcMint.slot,
        }
      : { verified: false, source: metrics.authoritySource },
    token: {
      address: metrics.address,
      name: metrics.name,
      symbol: metrics.symbol,
      imageUrl: metrics.imageUrl,
      decimals: metrics.decimals,
      coingeckoCoinId: metrics.coingeckoCoinId,
      description: metrics.description,
      websites: metrics.websites,
      twitterHandle: metrics.twitterHandle,
      referenceAsset: metrics.referenceAsset,
    },
    market: {
      priceUsd: metrics.priceUsd,
      fdvUsd: metrics.fdvUsd,
      marketCapUsd: metrics.marketCapUsd,
      liquidityUsd: metrics.liquidityUsd,
      volume24hUsd: metrics.volume24hUsd,
      priceChange24hPct: metrics.priceChange24hPct,
      priceChange1hPct: metrics.priceChange1hPct,
      buys24h: metrics.buys24h,
      sells24h: metrics.sells24h,
      sellRatio: metrics.sellRatio,
    },
    security: {
      isHoneypot: metrics.isHoneypot,
      mintAuthority: metrics.mintAuthority,
      freezeAuthority: metrics.freezeAuthority,
      mintAuthorityAddress: metrics.mintAuthorityAddress,
      freezeAuthorityAddress: metrics.freezeAuthorityAddress,
      authoritySource: metrics.authoritySource,
      tokenProgram: metrics.tokenProgram,
      token2022: metrics.token2022,
      gtScore: metrics.gtScore,
      gtScoreDetails: metrics.gtScoreDetails,
      holdersCount: metrics.holdersCount,
      top10Pct: metrics.top10Pct,
      top10RawPct: metrics.top10RawPct,
      top10Basis: metrics.top10Basis,
      developerHoldingPct: metrics.developerHoldingPct,
      topHolders: metrics.topHolders,
    },
    pools: {
      count: metrics.poolCount,
      mainPoolAgeHours: metrics.mainPoolAgeHours,
      oldestPoolAgeHours: metrics.oldestPoolAgeHours,
      top: metrics.pools,
    },
    risk,
  };
}
