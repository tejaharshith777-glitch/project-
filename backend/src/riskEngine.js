/**
 * SeekerLens Rug Risk Engine (v1.0)
 *
 * Deterministic, explainable 0–100 rug-risk score computed from CoinGecko Onchain (GeckoTerminal)
 * signals cross-checked against Solana RPC mint data.
 *
 * Design rules:
 *  1. Missing / "unknown" data is NEVER treated as a pass. Unknowns are reported explicitly and
 *     low signal coverage adds an uncertainty penalty.
 *  2. Critical hazards (confirmed honeypot, Token-2022 default-frozen accounts, zero liquidity)
 *     hard-block 1-tap swaps and force EXTREME verdict regardless of other scores.
 *  3. Regulated stablecoins / reference assets (USDC, USDT, PYUSD, EURC, wSOL) are classified as
 *     issuer-controlled rather than penalized as meme-coin rugs for expected issuer authorities.
 *  4. Additive points are NOT blindly summed past 100; each check reports its exact contribution.
 */

export const RISK_MODEL_VERSION = '1.0.0';

const WEIGHTS = Object.freeze({
  honeypot: 100,
  honeypotUnknown: 10,
  defaultFrozen: 100,
  permanentDelegate: 25,
  transferHook: 15,
  transferFeeExtreme: 20,
  transferFeeHigh: 8,
  mintAuthority: 22,
  mintAuthorityUnknown: 5,
  freezeAuthority: 16,
  freezeAuthorityUnknown: 4,
  concentration: 22,
  developerHolding: 8,
  liquidity: 30,
  poolAge: 14,
  liquidityToFdv: 8,
  marketMicrostructure: 17, // sell pressure 6 + crash 6 + wash volume 5
  trustMetadata: 7, // GT score 5 + missing socials 2
  insufficientData: 8,
});

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function fmtUsd(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'unknown';
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function fmtAge(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return 'unknown age';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  if (hours < 24 * 30) return `${(hours / 24).toFixed(1)}d`;
  if (hours < 24 * 365) return `${(hours / (24 * 30)).toFixed(1)}mo`;
  return `${(hours / (24 * 365)).toFixed(1)}y`;
}

function statusFromPoints(points, hasUnknown = false) {
  if (hasUnknown) return 'unknown';
  if (points >= 10) return 'fail';
  if (points > 0) return 'warn';
  return 'pass';
}

/**
 * @param {ReturnType<import('./normalize.js').normalizeTokenBundle>} m
 */
export function computeRisk(m) {
  const checks = [];
  const hardBlocks = [];
  const isRef = Boolean(m.referenceAsset);
  let rawPoints = 0;
  let coverageKnown = 0;
  let coverageTotal = 0;

  function track(known, weight = 1) {
    coverageTotal += weight;
    if (known) coverageKnown += weight;
  }

  function addCheck(check) {
    rawPoints += check.points;
    checks.push(check);
  }

  // 1. Honeypot / sellability
  track(m.isHoneypot !== null, 2);
  if (m.isHoneypot === true) {
    hardBlocks.push('CONFIRMED_HONEYPOT');
    addCheck({
      id: 'honeypot',
      category: 'sellability',
      label: 'Honeypot / Sell Simulation',
      status: 'fail',
      severity: 'critical',
      points: WEIGHTS.honeypot,
      maxPoints: WEIGHTS.honeypot,
      summary: 'Honeypot flagged — sells may fail',
      detail: 'CoinGecko/GeckoTerminal flags this token as a honeypot (buyers may be unable to sell). Swaps are hard-blocked.',
      value: true,
      source: 'coingecko_info.is_honeypot',
    });
  } else if (m.isHoneypot === false) {
    addCheck({
      id: 'honeypot',
      category: 'sellability',
      label: 'Honeypot / Sell Simulation',
      status: 'pass',
      severity: 'info',
      points: 0,
      maxPoints: 0,
      summary: 'No honeypot flag detected',
      detail: 'GeckoTerminal sell simulation did not flag a honeypot. This is not a guarantee on brand-new tokens.',
      value: false,
      source: 'coingecko_info.is_honeypot',
    });
  } else {
    addCheck({
      id: 'honeypot',
      category: 'sellability',
      label: 'Honeypot / Sell Simulation',
      status: 'unknown',
      severity: 'warn',
      points: WEIGHTS.honeypotUnknown,
      maxPoints: WEIGHTS.honeypotUnknown,
      summary: 'Sell simulation unknown',
      detail: 'Honeypot status is "unknown" or unavailable (common on very fresh bonding-curve tokens). Test with a tiny size first.',
      value: 'unknown',
      source: 'coingecko_info.is_honeypot',
    });
  }

  // 2. Token-2022 extensions (only evaluated when RPC reports Token-2022 / extension data)
  const ext = m.token2022 || null;
  const isToken2022 = m.tokenProgram === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' || Boolean(ext);
  if (isToken2022) {
    track(true, 1);
    let t22Points = 0;
    const traps = [];
    if (ext?.defaultAccountState === 'frozen' || ext?.defaultAccountState === 2) {
      t22Points += WEIGHTS.defaultFrozen;
      traps.push('new token accounts are FROZEN by default');
      hardBlocks.push('TOKEN_2022_DEFAULT_FROZEN');
    }
    if (ext?.permanentDelegate) {
      t22Points += WEIGHTS.permanentDelegate;
      traps.push('permanent delegate can claw back/burn tokens from any wallet');
    }
    if (ext?.transferHook) {
      t22Points += WEIGHTS.transferHook;
      traps.push('custom transfer hook executes arbitrary program logic on transfer');
    }
    const feeBps = ext?.transferFeeBps ?? null;
    if (feeBps !== null && feeBps > 1000) {
      t22Points += WEIGHTS.transferFeeExtreme;
      traps.push(`transfer fee of ${(feeBps / 100).toFixed(1)}%`);
    } else if (feeBps !== null && feeBps > 300) {
      t22Points += WEIGHTS.transferFeeHigh;
      traps.push(`transfer fee of ${(feeBps / 100).toFixed(1)}%`);
    }
    const cappedT22 = Math.min(WEIGHTS.defaultFrozen, t22Points);
    addCheck({
      id: 'token2022_extensions',
      category: 'authorities',
      label: 'Token-2022 Extensions',
      status: statusFromPoints(cappedT22),
      severity: traps.some((t) => t.includes('FROZEN') || t.includes('permanent delegate')) ? 'critical' : traps.length ? 'warn' : 'info',
      points: cappedT22,
      maxPoints: WEIGHTS.defaultFrozen,
      summary: traps.length ? `Active Token-2022 risk: ${traps[0]}` : 'Token-2022 with no dangerous extensions',
      detail: traps.length
        ? `On-chain mint inspection found: ${traps.join('; ')}.`
        : 'Mint uses Token-2022 without default-frozen accounts, permanent delegate, transfer hooks, or high transfer fees.',
      value: ext,
      source: 'solana_rpc.getAccountInfo',
    });
  } else {
    track(m.tokenProgram !== null && m.tokenProgram !== undefined, 1);
    if (m.tokenProgram) {
      addCheck({
        id: 'token2022_extensions',
        category: 'authorities',
        label: 'Token Program',
        status: 'pass',
        severity: 'info',
        points: 0,
        maxPoints: 0,
        summary: 'Standard SPL Token program',
        detail: 'Uses the standard SPL Token program — no Token-2022 transfer hooks, permanent delegate, or transfer-fee extensions.',
        value: m.tokenProgram,
        source: 'solana_rpc.getAccountInfo',
      });
    }
  }

  // 3. Mint & Freeze authorities
  const authKnown = m.mintAuthority !== 'unknown' && m.freezeAuthority !== 'unknown';
  track(m.mintAuthority !== 'unknown');
  track(m.freezeAuthority !== 'unknown');

  if (isRef && m.referenceAsset.kind === 'regulated_stablecoin') {
    addCheck({
      id: 'mint_authority',
      category: 'authorities',
      label: 'Mint Authority',
      status: 'info',
      severity: 'info',
      points: 0,
      maxPoints: 0,
      summary: `Issuer-controlled (${m.referenceAsset.symbol})`,
      detail: m.referenceAsset.note,
      value: m.mintAuthority,
      source: m.authoritySource,
    });
    addCheck({
      id: 'freeze_authority',
      category: 'authorities',
      label: 'Freeze Authority',
      status: 'info',
      severity: 'info',
      points: 0,
      maxPoints: 0,
      summary: `Issuer-controlled (${m.referenceAsset.symbol})`,
      detail: 'Regulated stablecoin issuers can freeze individual accounts under compliance orders. Counterparty/censorship risk exists, distinct from a liquidity rug.',
      value: m.freezeAuthority,
      source: m.authoritySource,
    });
  } else {
    const mintPts =
      m.mintAuthority === 'active'
        ? WEIGHTS.mintAuthority
        : m.mintAuthority === 'unknown'
          ? WEIGHTS.mintAuthorityUnknown
          : 0;
    addCheck({
      id: 'mint_authority',
      category: 'authorities',
      label: 'Mint Authority',
      status: m.mintAuthority === 'active' ? 'fail' : m.mintAuthority === 'unknown' ? 'unknown' : 'pass',
      severity: m.mintAuthority === 'active' ? 'high' : 'info',
      points: mintPts,
      maxPoints: WEIGHTS.mintAuthority,
      summary:
        m.mintAuthority === 'active'
          ? 'Active — creator can mint unlimited supply'
          : m.mintAuthority === 'revoked'
            ? 'Revoked — supply cannot be inflated'
            : 'Unknown — could not verify mint authority',
      detail:
        m.mintAuthority === 'active'
          ? `Mint authority is held by ${m.mintAuthorityAddress || 'an active key'}. New supply can be printed and dumped into liquidity pools.`
          : m.mintAuthority === 'revoked'
            ? 'Mint authority is null on the SPL mint account; no new tokens can be minted.'
            : 'Neither Solana RPC nor CoinGecko returned a definitive mint authority state.',
      value: m.mintAuthority,
      source: m.authoritySource,
    });

    const freezePts =
      m.freezeAuthority === 'active'
        ? WEIGHTS.freezeAuthority
        : m.freezeAuthority === 'unknown'
          ? WEIGHTS.freezeAuthorityUnknown
          : 0;
    addCheck({
      id: 'freeze_authority',
      category: 'authorities',
      label: 'Freeze Authority',
      status: m.freezeAuthority === 'active' ? 'fail' : m.freezeAuthority === 'unknown' ? 'unknown' : 'pass',
      severity: m.freezeAuthority === 'active' ? 'high' : 'info',
      points: freezePts,
      maxPoints: WEIGHTS.freezeAuthority,
      summary:
        m.freezeAuthority === 'active'
          ? 'Active — holder token accounts can be frozen'
          : m.freezeAuthority === 'revoked'
            ? 'Revoked — wallets cannot be frozen'
            : 'Unknown — could not verify freeze authority',
      detail:
        m.freezeAuthority === 'active'
          ? `Freeze authority is held by ${m.freezeAuthorityAddress || 'an active key'}. The issuer can freeze holder accounts and block selling.`
          : m.freezeAuthority === 'revoked'
            ? 'Freeze authority is null on the SPL mint account.'
            : 'Neither Solana RPC nor CoinGecko returned a definitive freeze authority state.',
      value: m.freezeAuthority,
      source: m.authoritySource,
    });
  }

  // 4. Holder concentration & developer holdings
  track(m.top10Pct !== null);
  const top10 = m.top10Pct;
  const concPts =
    top10 === null
      ? 0
      : top10 >= 80
        ? 22
        : top10 >= 60
          ? 16
          : top10 >= 40
            ? 9
            : top10 >= 25
              ? 4
              : 0;
  const lpAdjusted = m.top10Basis === 'top_10_excluding_labelled_lp_and_program_accounts';
  addCheck({
    id: 'top10_concentration',
    category: 'holders',
    label: 'Top 10 Holder Concentration',
    status: top10 === null ? 'unknown' : statusFromPoints(concPts),
    severity: concPts >= 16 ? 'high' : concPts > 0 ? 'warn' : 'info',
    points: concPts,
    maxPoints: WEIGHTS.concentration,
    summary:
      top10 === null
        ? 'Top-10 holder share unavailable'
        : `Top 10 hold ${top10.toFixed(1)}% of supply${lpAdjusted ? ' (excl. LP)' : ''}`,
    detail:
      top10 === null
        ? 'CoinGecko holder distribution is unavailable for this mint (common before indexer sync on fresh launches).'
        : lpAdjusted
          ? `Excludes labelled LP / bonding-curve / program accounts (raw top-10 bucket: ${m.top10RawPct?.toFixed(1)}%).`
          : 'From CoinGecko holders.distribution_percentage.top_10 (includes any unlabelled LP or program accounts).',
    value: top10,
    source: lpAdjusted ? 'coingecko_top_holders' : 'coingecko_info.holders.distribution_percentage',
  });

  track(m.developerHoldingPct !== null, 0.5);
  const dev = m.developerHoldingPct;
  const devPts = dev === null ? 0 : dev >= 20 ? 8 : dev >= 10 ? 5 : dev >= 5 ? 2 : 0;
  addCheck({
    id: 'developer_holding',
    category: 'holders',
    label: 'Developer Holding',
    status: dev === null ? 'unknown' : statusFromPoints(devPts),
    severity: devPts >= 5 ? 'warn' : 'info',
    points: devPts,
    maxPoints: WEIGHTS.developerHolding,
    summary: dev === null ? 'Developer holding unknown' : `Developer holds ${dev.toFixed(2)}%`,
    detail: 'Percentage of supply attributed to the token deployer/developer by GeckoTerminal.',
    value: dev,
    source: 'coingecko_info.developer_holding_percentage',
  });

  // 5. Liquidity depth
  track(m.liquidityUsd !== null, 2);
  const liq = m.liquidityUsd;
  const liqPts =
    liq === null
      ? 0
      : liq <= 0
        ? 30
        : liq < 2_000
          ? 22
          : liq < 10_000
            ? 16
            : liq < 25_000
              ? 10
              : liq < 50_000
                ? 5
                : liq < 100_000
                  ? 2
                  : 0;
  if (liq !== null && (liq <= 0 || m.poolCount === 0)) {
    hardBlocks.push('NO_TRADABLE_LIQUIDITY');
  }
  addCheck({
    id: 'liquidity_depth',
    category: 'liquidity',
    label: 'DEX Liquidity Depth',
    status: liq === null ? 'unknown' : liq <= 0 || liqPts >= 16 ? 'fail' : liqPts > 0 ? 'warn' : 'pass',
    severity: liqPts >= 16 ? 'high' : liqPts > 0 ? 'warn' : 'info',
    points: liqPts,
    maxPoints: WEIGHTS.liquidity,
    summary: liq === null ? 'Liquidity unknown' : `${fmtUsd(liq)} across ${m.poolCount} pool${m.poolCount === 1 ? '' : 's'}`,
    detail:
      'Total USD reserves reported by CoinGecko across tracked Solana DEX pools. Thin liquidity allows instant LP removal rugs and extreme slippage. LP burn/lock status is not directly exposed by the API.',
    value: liq,
    source: 'coingecko_token.total_reserve_in_usd + pools.reserve_in_usd',
  });

  // 6. Main pool age (uses deepest pool, not an old dust pool)
  track(m.mainPoolAgeHours !== null);
  const age = m.mainPoolAgeHours;
  const agePts =
    age === null ? 0 : age < 1 ? 14 : age < 24 ? 10 : age < 24 * 7 ? 6 : age < 24 * 30 ? 3 : 0;
  addCheck({
    id: 'main_pool_age',
    category: 'liquidity',
    label: 'Main Pool Age',
    status: age === null ? 'unknown' : statusFromPoints(agePts),
    severity: agePts >= 10 ? 'high' : agePts > 0 ? 'warn' : 'info',
    points: agePts,
    maxPoints: WEIGHTS.poolAge,
    summary: age === null ? 'Main pool creation date unknown' : `Deepest pool created ${fmtAge(age)} ago`,
    detail:
      age !== null && m.oldestPoolAgeHours !== null && m.oldestPoolAgeHours - age > 24
        ? `Note: an older minor pool exists (${fmtAge(m.oldestPoolAgeHours)} old), but the main liquidity pool is much newer.`
        : `Age of the highest-liquidity pool (${m.mainPool?.dexName || 'unknown DEX'}). Sub-24h pools carry elevated migration and rug risk.`,
    value: age,
    source: 'coingecko_pools.pool_created_at',
  });

  // 7. Liquidity / FDV ratio (not meaningful for wrapped/stable reference assets)
  const liqFdvRatio =
    m.liquidityUsd !== null && m.fdvUsd !== null && m.fdvUsd > 0 ? m.liquidityUsd / m.fdvUsd : null;
  track(liqFdvRatio !== null || isRef);
  const ratioPts = isRef || liqFdvRatio === null ? 0 : liqFdvRatio < 0.005 ? 8 : liqFdvRatio < 0.02 ? 5 : liqFdvRatio < 0.05 ? 2 : 0;
  addCheck({
    id: 'liquidity_to_fdv',
    category: 'liquidity',
    label: 'Liquidity / FDV Ratio',
    status: isRef ? 'info' : liqFdvRatio === null ? 'unknown' : statusFromPoints(ratioPts),
    severity: ratioPts >= 5 ? 'warn' : 'info',
    points: ratioPts,
    maxPoints: WEIGHTS.liquidityToFdv,
    summary: isRef
      ? 'Not applicable to reference asset'
      : liqFdvRatio === null
        ? 'FDV or liquidity unavailable'
        : `${(liqFdvRatio * 100).toFixed(2)}% of FDV backed by DEX liquidity`,
    detail:
      'Compares DEX reserves against fully diluted valuation. High FDV paired with thin liquidity lets insiders extract value with minimal capital.',
    value: liqFdvRatio,
    source: 'coingecko_token.total_reserve_in_usd / fdv_usd',
  });

  // 8. 24h market microstructure: sell pressure, price crash, wash-volume heuristic
  track(m.totalTxns24h > 0);
  let microPts = 0;
  const microNotes = [];
  if (m.sellRatio !== null && m.totalTxns24h >= 20) {
    if (m.sellRatio >= 0.75) {
      microPts += 6;
      microNotes.push(`heavy sell pressure (${(m.sellRatio * 100).toFixed(0)}% sells across ${m.totalTxns24h} txns)`);
    } else if (m.sellRatio >= 0.62) {
      microPts += 3;
      microNotes.push(`sell-skewed flow (${(m.sellRatio * 100).toFixed(0)}% sells)`);
    }
  }
  if (m.priceChange24hPct !== null) {
    if (m.priceChange24hPct <= -70) {
      microPts += 6;
      microNotes.push(`24h price down ${m.priceChange24hPct.toFixed(1)}% (possible rug/dump already underway)`);
    } else if (m.priceChange24hPct <= -40) {
      microPts += 3;
      microNotes.push(`24h price down ${m.priceChange24hPct.toFixed(1)}%`);
    }
  }
  const volLiqRatio = m.volume24hUsd !== null && m.liquidityUsd ? m.volume24hUsd / m.liquidityUsd : null;
  if (volLiqRatio !== null && volLiqRatio > 40 && (m.holdersCount === null || m.holdersCount < 500)) {
    microPts += 5;
    microNotes.push(`${volLiqRatio.toFixed(0)}x volume/liquidity with few holders (possible wash trading)`);
  }
  addCheck({
    id: 'market_microstructure',
    category: 'activity',
    label: '24h Flow & Price Action',
    status: m.totalTxns24h === 0 && m.priceChange24hPct === null ? 'unknown' : statusFromPoints(microPts),
    severity: microPts >= 6 ? 'high' : microPts > 0 ? 'warn' : 'info',
    points: microPts,
    maxPoints: WEIGHTS.marketMicrostructure,
    summary:
      microNotes.length > 0
        ? microNotes[0]
        : m.totalTxns24h > 0
          ? `${m.buys24h} buys / ${m.sells24h} sells in 24h`
          : 'No 24h trade flow reported',
    detail:
      microNotes.length > 0
        ? `${microNotes.join('; ')}. Buy/sell counts are normalized to the scanned token even when it is the quote side of a pool.`
        : '24h buy/sell balance, main-pool price change, and volume-to-liquidity wash-trading heuristic.',
    value: { buys24h: m.buys24h, sells24h: m.sells24h, priceChange24hPct: m.priceChange24hPct, volLiqRatio },
    source: 'coingecko_pools.transactions.h24 + price_change_percentage.h24 + volume_usd.h24',
  });

  // 9. GeckoTerminal trust score & metadata
  track(m.gtScore !== null);
  let trustPts = 0;
  const trustNotes = [];
  if (m.gtScore !== null) {
    if (m.gtScore < 20) {
      trustPts += 5;
      trustNotes.push(`low GeckoTerminal score (${m.gtScore.toFixed(0)}/100)`);
    } else if (m.gtScore < 40) {
      trustPts += 2;
      trustNotes.push(`modest GeckoTerminal score (${m.gtScore.toFixed(0)}/100)`);
    }
  }
  if (!isRef && !m.hasSocialsOrWebsite && (m.holdersCount === null || m.holdersCount < 1_000)) {
    trustPts += 2;
    trustNotes.push('no linked website or socials');
  }
  addCheck({
    id: 'gt_trust_metadata',
    category: 'trust',
    label: 'GeckoTerminal Score & Metadata',
    status: m.gtScore === null ? 'unknown' : statusFromPoints(trustPts),
    severity: trustPts >= 5 ? 'warn' : 'info',
    points: trustPts,
    maxPoints: WEIGHTS.trustMetadata,
    summary:
      m.gtScore === null
        ? 'GT Score unavailable'
        : `GT Score ${m.gtScore.toFixed(1)}/100${trustNotes.length ? ` — ${trustNotes.join(', ')}` : ''}`,
    detail: 'Contextual GeckoTerminal aggregate score (pool, transactions, creation, info, holders) plus project metadata presence.',
    value: m.gtScore,
    source: 'coingecko_info.gt_score',
  });

  // 10. Signal coverage / missing-data uncertainty penalty
  const coveragePct = coverageTotal > 0 ? Math.round((coverageKnown / coverageTotal) * 100) : 0;
  const uncertaintyPts = coveragePct >= 80 ? 0 : coveragePct >= 60 ? 2 : coveragePct >= 40 ? 5 : WEIGHTS.insufficientData;
  if (uncertaintyPts > 0) {
    addCheck({
      id: 'insufficient_data',
      category: 'coverage',
      label: 'Data Coverage',
      status: 'unknown',
      severity: 'warn',
      points: uncertaintyPts,
      maxPoints: WEIGHTS.insufficientData,
      summary: `Only ${coveragePct}% of risk signals available`,
      detail: 'Fresh launches often lack indexer history. Missing fields are penalized as uncertainty rather than assumed safe.',
      value: coveragePct,
      source: 'seekerlens_coverage',
    });
  }

  let riskScore = clamp(Math.round(Math.min(100, rawPoints)), 0, 100);

  // Reference assets are not meme-coin rugs; cap their rug-risk score while keeping factual anomalies visible.
  if (isRef && hardBlocks.length === 0) {
    riskScore = Math.min(riskScore, 15);
  }

  // Any critical hard block forces EXTREME (>= 85); any non-reference authority/holder/liquidity failure
  // cannot present as LOW risk.
  if (hardBlocks.length > 0) {
    riskScore = Math.max(riskScore, 85);
  } else if (!isRef) {
    const hasHighSeverityFailure = checks.some((c) => c.status === 'fail' && (c.severity === 'high' || c.severity === 'critical'));
    if (hasHighSeverityFailure) riskScore = Math.max(riskScore, 50);
  }

  let verdict = 'LOW';
  if (riskScore >= 75) verdict = 'EXTREME';
  else if (riskScore >= 50) verdict = 'HIGH';
  else if (riskScore >= 25) verdict = 'MODERATE';

  const swapAllowed = hardBlocks.length === 0;
  const requiresHighRiskConfirm = verdict === 'HIGH' || verdict === 'EXTREME';

  const recommendedSlippageBps =
    verdict === 'LOW' ? 50 : verdict === 'MODERATE' ? 100 : verdict === 'HIGH' ? 150 : 300;
  const maxTradeUsdFor1PctImpact =
    m.mainPool?.liquidityUsd && m.mainPool.liquidityUsd > 0
      ? Math.max(0, Math.floor(m.mainPool.liquidityUsd * 0.005))
      : null;

  const topFailures = checks
    .filter((c) => c.status === 'fail' || c.status === 'warn' || c.status === 'unknown')
    .sort((a, b) => b.points - a.points)
    .slice(0, 3);

  let headline;
  if (hardBlocks.includes('CONFIRMED_HONEYPOT')) {
    headline = 'Honeypot detected — do not buy; selling may be impossible.';
  } else if (hardBlocks.includes('TOKEN_2022_DEFAULT_FROZEN')) {
    headline = 'Token-2022 accounts are frozen by default — swaps blocked.';
  } else if (hardBlocks.includes('NO_TRADABLE_LIQUIDITY')) {
    headline = 'No tradable DEX liquidity found for this mint.';
  } else if (isRef) {
    headline = `${m.symbol || 'Reference asset'} — established Solana reference asset (${m.referenceAsset.kind.replace(/_/g, ' ')}).`;
  } else if (verdict === 'LOW') {
    headline = 'No major rug flags detected across available CoinGecko onchain signals.';
  } else if (verdict === 'MODERATE') {
    headline = `Exercise caution: ${topFailures[0]?.summary.toLowerCase() || 'elevated risk signals present'}.`;
  } else {
    headline = `High rug risk: ${topFailures.map((c) => c.summary.toLowerCase()).join('; ')}.`;
  }

  return {
    modelVersion: RISK_MODEL_VERSION,
    riskScore,
    safetyScore: 100 - riskScore,
    verdict,
    isReferenceAsset: isRef,
    headline,
    topReasons: topFailures.map((c) => ({ id: c.id, label: c.label, summary: c.summary, points: c.points })),
    hardBlocks,
    coveragePct,
    checks: checks.sort((a, b) => b.points - a.points),
    tradeGuardrails: {
      swapAllowed,
      requiresHighRiskConfirm,
      recommendedSlippageBps,
      maxSlippageCapBps: 300,
      maxTradeUsdFor1PctImpact,
      estimatedImpactNote:
        maxTradeUsdFor1PctImpact !== null
          ? `A ~${fmtUsd(maxTradeUsdFor1PctImpact)} market buy moves the deepest constant-product pool ~1% (0.5% of total pool reserves). CLMM pools (Meteora DLMM / Orca Whirlpools) may differ.`
          : 'Price impact limit unavailable — main pool reserve unknown.',
    },
  };
}
