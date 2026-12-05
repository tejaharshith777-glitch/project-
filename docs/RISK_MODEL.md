# SeekerLens Rug Risk Model (v1.0.0)

SeekerLens computes an explainable **0–100 rug-risk score** (`0` = lowest observed rug risk, `100` = extreme / hard-blocked). Every point comes from a named check in `backend/src/riskEngine.js`; nothing is hidden behind an opaque ML black box.

## Data sources

| Source | Fields consumed |
| --- | --- |
| `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` | `price_usd`, `fdv_usd`, `market_cap_usd`, `total_reserve_in_usd`, `volume_usd.h24`, `coingecko_coin_id`, `image_url`, embedded `top_pools` |
| `GET /onchain/networks/solana/tokens/{mint}/info` | `is_honeypot` (`"yes"` / `"no"` / `"unknown"` / bool), `mint_authority`, `freeze_authority`, `holders.count`, `holders.distribution_percentage.top_10`, `developer_holding_percentage`, `gt_score`, `gt_score_details`, `websites`, `twitter_handle`, `telegram_handle`, `discord_url` |
| `GET /onchain/networks/solana/tokens/{mint}/pools?page=1` | `reserve_in_usd`, `pool_created_at`, `volume_usd.h24`, `price_change_percentage.{h1,h24}`, `transactions.{h1,h24}.{buys,sells}`, `relationships.{base_token,quote_token,dex}` |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Ranked holder percentages and labels (used to exclude labelled LP / bonding-curve / vault accounts from concentration when the full top-10 list is present) |
| Solana JSON-RPC `getAccountInfo` (`jsonParsed`) + `getMultipleAccounts` | Direct SPL / Token-2022 mint authority & freeze authority (source of truth when reachable), supply/decimals, Token-2022 extensions (`defaultAccountState`, `permanentDelegate`, `transferHook`, `transferFeeConfig`), and program-owned top-holder vault detection |

> **Endpoint note:** CoinGecko's Onchain API does **not** expose `/tokens/{address}/top_pools` as a standalone route. Top pools come from `GET /tokens/{address}?include=top_pools` or `GET /tokens/{address}/pools?page=1`.

## Verdict bands

| Risk score | Verdict | Color | Default slippage guard |
| --- | --- | --- | --- |
| `0–24` | **LOW** | Solana green `#14F195` | 0.50% (50 bps) |
| `25–49` | **MODERATE** | Amber `#F5B014` | 1.00% (100 bps) |
| `50–74` | **HIGH** | Orange `#FF7A1A` | 1.50% (150 bps) |
| `75–100` | **EXTREME** | Red `#FF3B5C` | 3.00% (300 bps cap) |

Floors and caps:
- Any **hard block** forces `riskScore ≥ 85` (`EXTREME`) and **permanently disables swaps** in the app (cannot be acknowledged away).
- Any non-reference check with `severity: high|critical` and `status: fail` (e.g. active mint/freeze authority, sub-24h main pool, liquidity < $10K) floors the score at **50 (HIGH)** so a serious red flag can never read "LOW".
- **Reference assets** (`wSOL`, `USDC`, `USDT`, `PYUSD`, `EURC`, `USD1`) are capped at `≤ 15` unless a hard block is present; regulated stablecoin issuer mint/freeze authorities are reported as `info` (issuer centralization / compliance censorship risk), not penalized as meme-coin rug vectors.

## Hard blocks (non-overridable)

| Code | Trigger |
| --- | --- |
| `CONFIRMED_HONEYPOT` | CoinGecko `is_honeypot` is `true` or `"yes"` |
| `TOKEN_2022_DEFAULT_FROZEN` | Token-2022 `defaultAccountState` is `frozen` — new holder accounts cannot transfer without issuer thaw |
| `NO_TRADABLE_LIQUIDITY` | Total DEX reserves are `0` or no tracked pools exist |

## Scoring rubric

| Check | Signal | Points |
| --- | --- | --- |
| **Honeypot / Sell Simulation** | Confirmed honeypot | `+100` + hard block |
| | `"unknown"` / missing | `+10` (never treated as safe) |
| **Token-2022 Extensions** | Default-frozen accounts | `+100` + hard block |
| | Permanent delegate active | `+25` |
| | Transfer hook active | `+15` |
| | Transfer fee `> 10%` / `> 3%` | `+20` / `+8` (Token-2022 subtotal capped at 100) |
| **Mint Authority** | Active | `+22` |
| | Unknown | `+5` |
| **Freeze Authority** | Active | `+16` |
| | Unknown | `+4` |
| **Top-10 Concentration** | `≥ 80%` / `≥ 60%` / `≥ 40%` / `≥ 25%` | `+22` / `+16` / `+9` / `+4` |
| **Developer Holding** | `≥ 20%` / `≥ 10%` / `≥ 5%` | `+8` / `+5` / `+2` |
| **DEX Liquidity Depth** | `$0` / `< $2K` / `< $10K` / `< $25K` / `< $50K` / `< $100K` | `+30` (hard block at `$0`) / `+22` / `+16` / `+10` / `+5` / `+2` |
| **Main Pool Age** | `< 1h` / `< 24h` / `< 7d` / `< 30d` | `+14` / `+10` / `+6` / `+3` |
| **Liquidity / FDV** | `< 0.5%` / `< 2%` / `< 5%` (skipped for reference assets) | `+8` / `+5` / `+2` |
| **24h Flow & Price Action** | Sell share `≥ 75%` / `≥ 62%` (when `≥ 20` txns) | `+6` / `+3` |
| | 24h price change `≤ -70%` / `≤ -40%` | `+6` / `+3` |
| | Volume/liquidity `> 40×` with `< 500` (or unknown) holders | `+5` (wash-volume heuristic) |
| **GT Score & Metadata** | GT score `< 20` / `< 40` | `+5` / `+2` |
| | No website/socials and `< 1,000` holders (non-reference) | `+2` |
| **Data Coverage** | Coverage `< 40%` / `< 60%` / `< 80%` | `+8` / `+5` / `+2` |

Raw points are summed and clamped to `0–100` before applying the floors/caps above.

## Subtle correctness details

1. **Quote-side inversion:** Pool `transactions.h24.buys/sells` are quoted relative to the pool's **base** token. When the scanned token is the **quote** token (e.g. `USDC / BONK`), SeekerLens swaps buys and sells so sell pressure is always relative to the scanned token.
2. **Deepest-pool age vs dust pools:** Pool age is scored on the **highest-liquidity** pool, not `min(pool_created_at)`, so a deployer cannot hide a fresh rug pool behind an ancient $20 dust pool. Older pools are still surfaced as a data note.
3. **LP-aware concentration:** When CoinGecko returns all 10 top holders and any are labelled LP / bonding-curve / vault — or verified via `getMultipleAccounts` as program-owned PDAs — SeekerLens scores concentration excluding them while displaying both raw and adjusted percentages. Partial holder lists never understate concentration.
4. **Missing data ≠ pass:** `"unknown"` honeypot strings, missing `/info`, or unreachable RPCs remain `unknown` and reduce `coveragePct`, adding an uncertainty penalty below 80% coverage.

## Trade guardrails & Seeker VIP tier

- **Constant-product 1% impact estimate:** `maxTradeUsdFor1PctImpact = floor(0.005 × mainPoolLiquidityUsd)` (`reserve_in_usd` counts both sides of the pool; 1% of one side ≈ 0.5% of total reserves). Displayed as an estimate — CLMM/DLMM concentrated pools differ.
- **10% price-impact circuit breaker:** `SwapSheet` disables submission if Jupiter's quoted `priceImpactPct > 10%`.
- **High-risk acknowledgement:** `HIGH` / `EXTREME` (non-hard-blocked) tokens require an explicit checkbox before a swap can be built.
- **Seeker VIP (`SEEKER_VIP`)** — granted **only** by the backend after verifying a single-use SIWS signature *and* Token-2022 SGT group membership via `@solana-mobile/skr-genesis-token`:
  - Default slippage tightened to **0.50%**, hard cap **2.00%** (vs 3.00% standard).
  - **Strict Authority Guard:** non-reference tokens with active mint or freeze authority require explicit override.
  - **Boosted priority fees:** Jupiter `priorityLevelWithMaxLamports` set to `veryHigh` with a `2,000,000` lamport cap (vs `medium` / `500,000` standard).

## Known limitations (stated honestly in-app)

- Heuristics cannot guarantee safety or predict off-chain multisig behavior.
- CoinGecko Onchain does not directly expose Raydium/Orca LP burn/lock percentages for every pool type; liquidity depth + pool age + liquidity/FDV are used instead of claiming LP is burned.
- Brand-new bonding-curve tokens may lack holder distribution and sell simulation until indexers sync.
- Not financial advice.
