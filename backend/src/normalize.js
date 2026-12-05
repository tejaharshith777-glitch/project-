import { isValidSolanaAddress, USDC_MINT, WSOL_MINT } from './solanaAddress.js';

// Regulated stablecoin issuers / canonical wrapped assets where active mint/freeze authority is an
// expected property of the asset model (issuance, redemption, compliance), not a meme-coin rug vector.
export const REFERENCE_ASSETS = Object.freeze({
  [WSOL_MINT]: { symbol: 'wSOL', kind: 'wrapped_native', note: 'Wrapped SOL mint/freeze authorities are permanently revoked; deep liquidity spans many venues.' },
  [USDC_MINT]: { symbol: 'USDC', kind: 'regulated_stablecoin', note: 'Circle retains mint and freeze authority for regulated issuance, redemption, and compliance.' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', kind: 'regulated_stablecoin', note: 'Tether retains mint and freeze authority for regulated issuance and compliance.' },
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': { symbol: 'PYUSD', kind: 'regulated_stablecoin', note: 'Paxos-issued PayPal USD uses Token-2022 with issuer-controlled authorities.' },
  HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr: { symbol: 'EURC', kind: 'regulated_stablecoin', note: 'Circle-issued EURC retains issuer mint/freeze authorities.' },
  USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB: { symbol: 'USD1', kind: 'regulated_stablecoin', note: 'Stablecoin with issuer-controlled mint/freeze authorities.' },
});

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

/**
 * CoinGecko / GeckoTerminal has returned "yes" | "no" | "unknown" | boolean | address | null across versions.
 * Normalize all of those to "active" | "revoked" | "unknown".
 */
export function normalizeAuthorityFlag(value) {
  if (value === null || value === undefined || value === '') return 'unknown';
  if (typeof value === 'boolean') return value ? 'active' : 'revoked';
  const s = String(value).trim().toLowerCase();
  if (['no', 'false', 'revoked', 'none', 'null', 'disabled'].includes(s)) return 'revoked';
  if (['yes', 'true', 'active', 'enabled'].includes(s)) return 'active';
  if (['unknown', 'n/a', 'na'].includes(s)) return 'unknown';
  if (isValidSolanaAddress(String(value).trim())) return 'active';
  return 'unknown';
}

export function normalizeHoneypot(value) {
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (['yes', 'true', '1'].includes(s)) return true;
    if (['no', 'false', '0'].includes(s)) return false;
  }
  return null; // "unknown" / missing must NEVER be treated as false
}

function extractIncludedDexNames(json) {
  const map = new Map();
  const included = Array.isArray(json?.included) ? json.included : [];
  for (const item of included) {
    if (item?.type === 'dex' && item?.id) {
      map.set(item.id, item?.attributes?.name || item.id);
    }
  }
  return map;
}

function prettyDex(id) {
  if (!id) return 'Unknown DEX';
  return id
    .split(/[-_]/)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function hoursSince(iso, nowMs) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (nowMs - t) / 3_600_000);
}

/**
 * Converts raw CoinGecko Onchain payloads (+ optional Solana RPC mint account) into a clean,
 * version-tolerant metrics object consumed by the pure risk engine.
 */
export function normalizeTokenBundle({ address, tokenJson, infoJson, poolsJson, holdersJson, rpcMint, now = Date.now() }) {
  const tokenAttrs = tokenJson?.data?.attributes || {};
  const infoAttrs = infoJson?.data?.attributes || {};
  const includedDexNames = new Map([
    ...extractIncludedDexNames(tokenJson),
    ...extractIncludedDexNames(poolsJson),
  ]);

  let poolsRaw = Array.isArray(poolsJson?.data) ? poolsJson.data : [];
  if (poolsRaw.length === 0 && Array.isArray(tokenJson?.included)) {
    poolsRaw = tokenJson.included.filter((x) => x?.type === 'pool');
  }

  const pools = poolsRaw.map((p) => {
    const a = p?.attributes || {};
    const rel = p?.relationships || {};
    const baseId = rel?.base_token?.data?.id || '';
    const quoteId = rel?.quote_token?.data?.id || '';
    const baseAddress = baseId.startsWith('solana_') ? baseId.slice(7) : baseId;
    const quoteAddress = quoteId.startsWith('solana_') ? quoteId.slice(7) : quoteId;
    const isBase = baseAddress === address;
    const isQuote = quoteAddress === address;
    const dexId = rel?.dex?.data?.id || null;
    const h24 = a?.transactions?.h24 || {};
    const h1 = a?.transactions?.h1 || {};
    const rawBuys = toNumber(h24.buys) ?? 0;
    const rawSells = toNumber(h24.sells) ?? 0;
    // Pool buy/sell counts are quoted relative to the BASE token. If the scanned token is the quote
    // side, invert buys/sells so sell pressure is relative to the scanned token.
    const buys = isQuote && !isBase ? rawSells : rawBuys;
    const sells = isQuote && !isBase ? rawBuys : rawSells;

    return {
      address: a?.address || null,
      name: a?.name || null,
      dexId,
      dexName: includedDexNames.get(dexId) || (dexId ? prettyDex(dexId) : 'Unknown DEX'),
      isScannedTokenBase: isBase,
      isScannedTokenQuote: isQuote,
      liquidityUsd: toNumber(a?.reserve_in_usd),
      volume24hUsd: toNumber(a?.volume_usd?.h24),
      priceChange24hPct: toNumber(a?.price_change_percentage?.h24),
      priceChange1hPct: toNumber(a?.price_change_percentage?.h1),
      buys24h: buys,
      sells24h: sells,
      buyers24h: toNumber(h24.buyers),
      sellers24h: toNumber(h24.sellers),
      txns1h: (toNumber(h1.buys) ?? 0) + (toNumber(h1.sells) ?? 0),
      poolCreatedAt: a?.pool_created_at || null,
      ageHours: hoursSince(a?.pool_created_at, now),
      fdvUsd: toNumber(a?.fdv_usd),
      marketCapUsd: toNumber(a?.market_cap_usd),
      priceUsd: toNumber(isQuote && !isBase ? a?.quote_token_price_usd : a?.base_token_price_usd),
    };
  });

  pools.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  const mainPool = pools[0] || null;

  const sumPoolLiquidity = pools.reduce((acc, p) => acc + (p.liquidityUsd ?? 0), 0);
  const sumPoolVolume = pools.reduce((acc, p) => acc + (p.volume24hUsd ?? 0), 0);
  const buys24h = pools.reduce((acc, p) => acc + p.buys24h, 0);
  const sells24h = pools.reduce((acc, p) => acc + p.sells24h, 0);

  let liquidityUsd = toNumber(tokenAttrs?.total_reserve_in_usd);
  if (liquidityUsd === null && pools.length > 0) liquidityUsd = sumPoolLiquidity;

  let volume24hUsd = toNumber(tokenAttrs?.volume_usd?.h24);
  if (volume24hUsd === null && pools.length > 0) volume24hUsd = sumPoolVolume;

  let fdvUsd = toNumber(tokenAttrs?.fdv_usd);
  if (fdvUsd === null) fdvUsd = mainPool?.fdvUsd ?? null;

  let marketCapUsd = toNumber(tokenAttrs?.market_cap_usd);
  if (marketCapUsd === null) marketCapUsd = mainPool?.marketCapUsd ?? null;

  let priceUsd = toNumber(tokenAttrs?.price_usd);
  if (priceUsd === null) priceUsd = mainPool?.priceUsd ?? null;

  // Supply from RPC can fill FDV on fresh bonding-curve tokens when CoinGecko has no FDV yet.
  if (fdvUsd === null && priceUsd !== null && rpcMint?.supply !== null && rpcMint?.supply !== undefined) {
    fdvUsd = priceUsd * rpcMint.supply;
    if (marketCapUsd === null) marketCapUsd = fdvUsd;
  }

  // Holders & concentration
  const holdersObj = infoAttrs?.holders || {};
  const holdersCount = toNumber(holdersObj?.count);
  const dist = holdersObj?.distribution_percentage || {};
  const top10RawPct = toNumber(dist?.top_10);
  const holderList = Array.isArray(holdersJson?.data?.attributes?.holders)
    ? holdersJson.data.attributes.holders
    : [];

  const NON_RUG_LABELS = /(lp|liquidity|pool|raydium|orca|meteora|pumpswap|pump\.fun|bonding|vault|burn|dead|treasury|locker|streamflow|cex|binance|coinbase|kraken|bybit|okx|upbit)/i;
  const topHolders = holderList.slice(0, 20).map((h) => {
    const label = typeof h?.label === 'string' ? h.label : h?.label?.name || null;
    const addr = h?.address || null;
    const isProgramOwned = rpcMint?.programOwnedAddresses?.includes?.(addr) ?? false;
    const excluded = Boolean((label && NON_RUG_LABELS.test(label)) || isProgramOwned);
    return {
      address: addr,
      percentage: toNumber(h?.percentage),
      label,
      excludedFromConcentration: excluded,
    };
  });

  let top10Pct = top10RawPct;
  let top10Basis = top10RawPct !== null ? 'coingecko_distribution_bucket_includes_lp' : null;
  const top10Listed = topHolders.slice(0, 10).filter((h) => h.percentage !== null);
  if (top10Listed.length >= 5 && top10Listed.some((h) => h.excludedFromConcentration)) {
    const adjusted = top10Listed
      .filter((h) => !h.excludedFromConcentration)
      .reduce((acc, h) => acc + h.percentage, 0);
    // Only refine when the full top-10 list is present so partial lists cannot understate concentration.
    if (top10Listed.length === 10) {
      top10Pct = Math.round(adjusted * 100) / 100;
      top10Basis = 'top_10_excluding_labelled_lp_and_program_accounts';
    }
  }

  const oldestPoolCreatedAt = pools
    .map((p) => p.poolCreatedAt)
    .filter(Boolean)
    .sort()[0] || null;

  // Authority cross-check: direct Solana RPC mint account is source of truth when available;
  // CoinGecko /info is the fallback.
  let mintAuthority = normalizeAuthorityFlag(infoAttrs?.mint_authority);
  let freezeAuthority = normalizeAuthorityFlag(infoAttrs?.freeze_authority);
  let authoritySource = infoJson ? 'coingecko_info' : 'unavailable';
  if (rpcMint && !rpcMint.notMint && !rpcMint.error) {
    if (rpcMint.mintAuthority !== undefined) {
      mintAuthority = rpcMint.mintAuthority ? 'active' : 'revoked';
      freezeAuthority = rpcMint.freezeAuthority ? 'active' : 'revoked';
      authoritySource = 'solana_rpc_verified';
    }
  }

  const reference = REFERENCE_ASSETS[address] || null;

  const gtScore = toNumber(infoAttrs?.gt_score);
  const gtDetails = infoAttrs?.gt_score_details || null;
  const websites = Array.isArray(infoAttrs?.websites) ? infoAttrs.websites.filter(Boolean) : [];
  const socials = [
    infoAttrs?.twitter_handle,
    infoAttrs?.telegram_handle,
    infoAttrs?.discord_url,
  ].filter(Boolean);

  const totalTxns24h = buys24h + sells24h;
  const sellRatio = totalTxns24h > 0 ? sells24h / totalTxns24h : null;

  return {
    address,
    name: tokenAttrs?.name || infoAttrs?.name || null,
    symbol: tokenAttrs?.symbol || infoAttrs?.symbol || reference?.symbol || null,
    imageUrl: tokenAttrs?.image_url || infoAttrs?.image_url || null,
    coingeckoCoinId: tokenAttrs?.coingecko_coin_id || null,
    decimals: rpcMint?.decimals ?? toNumber(tokenAttrs?.decimals),
    tokenProgram: rpcMint?.program || null,
    description: infoAttrs?.description || null,
    websites,
    twitterHandle: infoAttrs?.twitter_handle || null,
    telegramHandle: infoAttrs?.telegram_handle || null,
    hasSocialsOrWebsite: websites.length + socials.length > 0,
    referenceAsset: reference,

    priceUsd,
    fdvUsd,
    marketCapUsd,
    liquidityUsd,
    volume24hUsd,
    priceChange24hPct: mainPool?.priceChange24hPct ?? null,
    priceChange1hPct: mainPool?.priceChange1hPct ?? null,

    isHoneypot: normalizeHoneypot(infoAttrs?.is_honeypot),
    mintAuthority,
    freezeAuthority,
    mintAuthorityAddress: rpcMint?.mintAuthority || null,
    freezeAuthorityAddress: rpcMint?.freezeAuthority || null,
    authoritySource,
    token2022: rpcMint?.extensions || null,
    supply: rpcMint?.supply ?? toNumber(infoAttrs?.total_supply) ?? toNumber(tokenAttrs?.total_supply),

    holdersCount,
    top10Pct,
    top10RawPct,
    top10Basis,
    topHolders: topHolders.slice(0, 10),
    developerHoldingPct: toNumber(infoAttrs?.developer_holding_percentage),

    gtScore,
    gtScoreDetails: gtDetails
      ? {
          pool: toNumber(gtDetails.pool),
          transaction: toNumber(gtDetails.transaction),
          creation: toNumber(gtDetails.creation),
          info: toNumber(gtDetails.info),
          holders: toNumber(gtDetails.holders),
        }
      : null,

    pools: pools.slice(0, 5),
    poolCount: pools.length,
    mainPool,
    mainPoolAgeHours: mainPool?.ageHours ?? null,
    oldestPoolCreatedAt,
    oldestPoolAgeHours: hoursSince(oldestPoolCreatedAt, now),
    buys24h,
    sells24h,
    totalTxns24h,
    sellRatio,
  };
}
