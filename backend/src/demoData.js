import { USDC_MINT, WSOL_MINT } from './solanaAddress.js';

export const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
export const DEMO_FRESH_MINT = '7mHuSNnTjZGCdRoDMWzkUXKN2UUfTbRqAGvjq3g49ex';
export const DEMO_RUG_MINT = '88kJXB5jEYzFWxM8tZxs5pLMnGSxhsh6yL59uMtMqtW';

export const DEMO_TOKENS = Object.freeze([
  { mint: BONK_MINT, symbol: 'BONK', label: 'BONK · Established (Demo)', expected: 'LOW' },
  { mint: USDC_MINT, symbol: 'USDC', label: 'USDC · Stablecoin (Demo)', expected: 'ISSUER' },
  { mint: DEMO_FRESH_MINT, symbol: 'GECKO', label: 'GECKO · Fresh Launch (Synthetic)', expected: 'HIGH' },
  { mint: DEMO_RUG_MINT, symbol: 'MOONX', label: 'MOONX · Honeypot Rug (Synthetic)', expected: 'EXTREME' },
]);

const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString();

function makeBundle({ mint, name, symbol, price, fdv, mcap, reserve, vol24, gtScore, holders, top10, devPct, mintAuth, freezeAuth, honeypot, pools }) {
  return {
    tokenJson: {
      data: {
        id: `solana_${mint}`,
        type: 'token',
        attributes: {
          address: mint,
          name,
          symbol,
          decimals: 6,
          coingecko_coin_id: null,
          price_usd: String(price),
          fdv_usd: String(fdv),
          market_cap_usd: String(mcap),
          total_reserve_in_usd: String(reserve),
          volume_usd: { h24: String(vol24) },
        },
      },
    },
    infoJson: {
      data: {
        id: `solana_${mint}`,
        type: 'token_info',
        attributes: {
          address: mint,
          name,
          symbol,
          gt_score: gtScore,
          is_honeypot: honeypot,
          mint_authority: mintAuth,
          freeze_authority: freezeAuth,
          developer_holding_percentage: devPct,
          holders: { count: holders, distribution_percentage: { top_10: top10 } },
          websites: gtScore > 60 ? [`https://${symbol.toLowerCase()}.example`] : [],
          twitter_handle: gtScore > 60 ? symbol.toLowerCase() : null,
        },
      },
    },
    poolsJson: {
      data: pools.map((p, idx) => ({
        id: `solana_${mint}_pool_${idx}`,
        type: 'pool',
        attributes: {
          address: p.address,
          name: `${symbol} / SOL`,
          reserve_in_usd: String(p.reserve),
          pool_created_at: hoursAgo(p.ageHours),
          base_token_price_usd: String(price),
          fdv_usd: String(fdv),
          market_cap_usd: String(mcap),
          volume_usd: { h24: String(p.vol24) },
          price_change_percentage: { h24: String(p.change24) },
          transactions: { h24: { buys: p.buys, sells: p.sells, buyers: p.buys, sellers: p.sells }, h1: { buys: Math.floor(p.buys / 24), sells: Math.floor(p.sells / 24) } },
        },
        relationships: {
          base_token: { data: { id: `solana_${mint}`, type: 'token' } },
          quote_token: { data: { id: `solana_${WSOL_MINT}`, type: 'token' } },
          dex: { data: { id: p.dex, type: 'dex' } },
        },
      })),
      included: pools.map((p) => ({ id: p.dex, type: 'dex', attributes: { name: p.dexName } })),
    },
    holdersJson: null,
    rpcMint: null,
  };
}

const FIXTURES = {
  [BONK_MINT]: makeBundle({
    mint: BONK_MINT,
    name: 'Bonk (Demo Snapshot)',
    symbol: 'BONK',
    price: 0.00001842,
    fdv: 1_640_000_000,
    mcap: 1_490_000_000,
    reserve: 14_800_000,
    vol24: 22_400_000,
    gtScore: 84.5,
    holders: 962_000,
    top10: 18.4,
    devPct: 0,
    mintAuth: 'no',
    freezeAuth: 'no',
    honeypot: 'no',
    pools: [
      { address: '8QaXeHBrShJTdtN1rWCccBxpSVvKksQ2PCu5nufb2zbk', dex: 'raydium', dexName: 'Raydium CLMM', reserve: 9_400_000, vol24: 14_200_000, change24: 2.4, buys: 4820, sells: 4310, ageHours: 24 * 500 },
      { address: '6NmBNMftD5g7vVvXZF7ZSEa6G8u2vM8xH7dKQ2Z3V1pL', dex: 'orca', dexName: 'Orca', reserve: 5_400_000, vol24: 8_200_000, change24: 2.3, buys: 2100, sells: 1980, ageHours: 24 * 480 },
    ],
  }),
  [USDC_MINT]: makeBundle({
    mint: USDC_MINT,
    name: 'USD Coin (Demo Snapshot)',
    symbol: 'USDC',
    price: 1.0,
    fdv: 9_400_000_000,
    mcap: 9_400_000_000,
    reserve: 185_000_000,
    vol24: 640_000_000,
    gtScore: 96.2,
    holders: 4_800_000,
    top10: 24.0,
    devPct: 0,
    mintAuth: 'yes',
    freezeAuth: 'yes',
    honeypot: 'no',
    pools: [
      { address: '7XawhbbxtsRcQA8KTkHT9f9nc6d69UwqCDh6U5EEbEmX', dex: 'orca', dexName: 'Orca', reserve: 95_000_000, vol24: 310_000_000, change24: 0.01, buys: 18200, sells: 17900, ageHours: 24 * 900 },
      { address: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', dex: 'raydium', dexName: 'Raydium', reserve: 90_000_000, vol24: 330_000_000, change24: -0.02, buys: 15400, sells: 15100, ageHours: 24 * 900 },
    ],
  }),
  [WSOL_MINT]: makeBundle({
    mint: WSOL_MINT,
    name: 'Wrapped SOL (Demo Snapshot)',
    symbol: 'SOL',
    price: 168.4,
    fdv: 98_000_000_000,
    mcap: 82_000_000_000,
    reserve: 420_000_000,
    vol24: 1_800_000_000,
    gtScore: 98.0,
    holders: 3_200_000,
    top10: 21.0,
    devPct: 0,
    mintAuth: 'no',
    freezeAuth: 'no',
    honeypot: 'no',
    pools: [
      { address: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', dex: 'raydium', dexName: 'Raydium', reserve: 420_000_000, vol24: 1_800_000_000, change24: 1.8, buys: 88000, sells: 86000, ageHours: 24 * 1100 },
    ],
  }),
  [DEMO_FRESH_MINT]: makeBundle({
    mint: DEMO_FRESH_MINT,
    name: 'Gecko Dash (Synthetic Demo)',
    symbol: 'GECKO',
    price: 0.0042,
    fdv: 4_200_000,
    mcap: 3_900_000,
    reserve: 38_500,
    vol24: 410_000,
    gtScore: 38.2,
    holders: 640,
    top10: 44.8,
    devPct: 6.5,
    mintAuth: 'no',
    freezeAuth: 'no',
    honeypot: 'unknown',
    pools: [
      { address: '4vBM2f6nR3hYxW8mJc5tQ9uK1sL7pD3gF6aE2wZ8rN4v', dex: 'pumpswap', dexName: 'PumpSwap', reserve: 38_500, vol24: 410_000, change24: -18.6, buys: 920, sells: 1140, ageHours: 5.5 },
    ],
  }),
  [DEMO_RUG_MINT]: makeBundle({
    mint: DEMO_RUG_MINT,
    name: 'MoonX AI (Synthetic Honeypot)',
    symbol: 'MOONX',
    price: 0.019,
    fdv: 19_000_000,
    mcap: 19_000_000,
    reserve: 1_450,
    vol24: 260_000,
    gtScore: 9.4,
    holders: 74,
    top10: 91.2,
    devPct: 34.0,
    mintAuth: 'yes',
    freezeAuth: 'yes',
    honeypot: 'yes',
    pools: [
      { address: '2kR9pW5vX8nM3hJ7cQ4tY6uL1sF9dG2aE5wZ8bN4rK7v', dex: 'raydium-cpmm', dexName: 'Raydium CPMM', reserve: 1_450, vol24: 260_000, change24: -82.4, buys: 410, sells: 3, ageHours: 0.4 },
    ],
  }),
};

export function getDemoBundle(mint) {
  const fixture = FIXTURES[mint] || null;
  if (!fixture) return null;
  // Deep-clone so callers can never mutate shared fixtures.
  return JSON.parse(JSON.stringify({ ...fixture, fetchedAt: new Date().toISOString(), missingEndpoints: ['top_holders'], cached: false }));
}

export function hasDemoFixture(mint) {
  return Object.prototype.hasOwnProperty.call(FIXTURES, mint);
}
