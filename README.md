<div align="center">
  <img src="docs/icon.png" width="112" height="112" alt="SeekerLens logo" />

  # 🦎 SeekerLens — Solana Mobile Onchain Lens

  **Point your Seeker camera at any Solana mint QR or DEX link → get an explainable CoinGecko Onchain rug-risk score → execute a guardrailed 1-tap swap through Mobile Wallet Adapter.**

  Built for the **Solana Mobile Track** in the **CoinGecko Long Tail Hackathon**.

  **Expo SDK 58 · RN 0.88.1 · Node 22 · 34/34 backend tests · 0 TS/ESLint warnings · Hermes verified**
</div>

---

## 📦 Submission Links

- **GitHub Repository**: https://github.com/tejaharshith777-glitch/project-
- **Installable APK**: [Download APK Release (v1.0.0)](https://github.com/tejaharshith777-glitch/project-/releases/tag/v1.0.0) · [APK build guide →](docs/ARCHITECTURE.md#building--publishing-the-android-apk)
- **Track**: Solana Mobile Track — CoinGecko Long Tail Hackathon
- **Docs**: [Risk Model & Rubric](docs/RISK_MODEL.md) · [Architecture, SIWS/SGT & Deployment](docs/ARCHITECTURE.md)

> **Try it without an Android device:** the backend serves an interactive **Seeker-framed Web Companion** at `/` (`npm start` in `backend/` → `http://localhost:3001`). It calls the exact same `/api/scan` endpoints as the APK and renders a camera-scannable QR (`seekerlens://scan?mint=…`) so you can point your Seeker at your laptop screen to open the token natively.

---

## ✨ What SeekerLens Does

1. **Scan anything Solana** — QR codes containing raw mints, Solana Pay URIs (`solana:<mint>`), Jupiter (`jup.ag/swap/SOL-<mint>`), Raydium (`?inputMint=…&outputMint=…`), pump.fun, Solscan, Birdeye, GeckoTerminal, or `seekerlens://` deep links. Also handles Android App Links for Jupiter/Raydium and paste-from-clipboard.
2. **Compute a transparent 0–100 rug-risk score** — 12 explainable checks across sellability, creator authorities, Token-2022 traps, holder concentration, DEX liquidity, deepest-pool age, liquidity/FDV, 24h buy/sell flow, wash-volume heuristics, GT Score, and data coverage. Every check shows its exact points, plain-English explanation, and data source.
3. **Cross-check authorities directly on-chain** — Solana RPC `getAccountInfo` (`jsonParsed`) verifies `mintAuthority` / `freezeAuthority`, supply/decimals, and Token-2022 extensions (`defaultAccountState`, `permanentDelegate`, `transferHook`, `transferFeeConfig`); `getMultipleAccounts` identifies program-owned top-holder vaults.
4. **Verify real Seeker ownership (VIP tier)** — single-prompt **Sign-In with Solana (SIWS)** over Mobile Wallet Adapter + server-side Token-2022 Seeker Genesis Token group verification via `@solana-mobile/skr-genesis-token`. Unlocks tighter slippage caps, Strict Authority Guard, and boosted priority-fee landing.
5. **1-Tap Protected Swap** — live Jupiter Swap v1 quotes (`SOL` or `USDC` → scanned token), risk-gated signing via **Mobile Wallet Adapter (`signAndSendTransactions`)** with Seed Vault Wallet / Phantom / Solflare, and a Solscan receipt.

---

## 🦎 CoinGecko API Integration

All CoinGecko Onchain calls go through the isolated proxy in [`/backend`](backend/src/coingecko.js) — **no API key ever touches the APK or browser**:

| CoinGecko Onchain endpoint (`/api/v3`) | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Onchain price, FDV, market cap, `total_reserve_in_usd`, 24h `volume_usd.h24`, embedded top pools |
| `GET /onchain/networks/solana/tokens/{address}/info` | `mint_authority` & `freeze_authority` flags, `is_honeypot`, `holders.count` & `distribution_percentage.top_10`, `developer_holding_percentage`, `gt_score` + breakdown, socials |
| `GET /onchain/networks/solana/tokens/{address}/pools?page=1` | Per-pool reserves, DEX, `pool_created_at` (pool age), 1h/24h price change, buys/sells/buyers/sellers |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top-holder percentages & labels to exclude LP / bonding-curve / program vaults from concentration |

> **Accuracy note:** CoinGecko does not have a standalone `/tokens/{address}/top_pools` route — top pools come from `?include=top_pools` on `/tokens/{address}` or `/tokens/{address}/pools`.

Proxy reliability & key support:
- Supports **Pro** (`https://pro-api.coingecko.com/api/v3` + `x-cg-pro-api-key`) and **Demo** (`https://api.coingecko.com/api/v3` + `x-cg-demo-api-key` via `COINGECKO_PLAN=demo`).
- **45s bounded LRU TTL cache + in-flight request coalescing** (8 simultaneous scans of one mint = 1 upstream bundle).
- **Retries `429`/`5xx`** with exponential backoff + `Retry-After`; never retries `401`/`403`/`404`; 10s upstream timeout.
- **Labelled offline demo fixtures** when no key is set (`DEMO_MODE=auto`): `BONK` (LOW), `USDC` (issuer reference asset), `GECKO` (synthetic fresh launch, HIGH), `MOONX` (synthetic honeypot, EXTREME / swap-blocked). Demo data is always badged — live keys never silently fall back to fake data unless `ALLOW_DEMO_FALLBACK_ON_ERROR=true`.

### Honest risk-engine details judges care about

- **Missing data is never a pass:** `"unknown"` honeypot status or missing `/info` stays `unknown` and adds an uncertainty penalty when signal coverage `< 80%`.
- **Regulated stablecoins ≠ meme-coin rugs:** `USDC`, `USDT`, `PYUSD`, `EURC`, `USD1`, `wSOL` are classified as issuer/reference assets rather than flagged as rugs for expected issuer authorities.
- **Quote-side buy/sell inversion:** pool transaction counts are inverted when the scanned token is the quote side.
- **Deepest-pool age:** scored on the largest-liquidity pool, so an old $20 dust pool cannot mask a brand-new rug pool.
- Full rubric: [`docs/RISK_MODEL.md`](docs/RISK_MODEL.md).

---

## 📱 Solana Mobile Integration

- **Native Android via React Native / Expo SDK 58** (`react-native 0.88.1`, New Architecture + Hermes, `react-native-quick-crypto` polyfills matching Solana Mobile's official template).
- **Mobile Wallet Adapter 2.0 / 1.x** (`@solana-mobile/mobile-wallet-adapter-protocol-web3js@^3.0.2`):
  - Authorizes with `chain: 'solana:mainnet'` (auto-translated to `cluster: 'mainnet-beta'` for legacy wallets).
  - Handles both MWA 2.0 **base58** and legacy **base64** account addresses.
  - Persists `auth_token` in `AsyncStorage` for silent `reauthorize` on 1-tap swaps; only re-prompts when the token is rejected (`-1`).
  - Normalizes MWA's base64**url** SIWS fallback messages before server verification.
  - Treats user cancellation (`ERROR_ASSOCIATION_CANCELLED`, `-3`, `ERROR_SESSION_CLOSED`) as normal dismissal, and surfaces `ERROR_WALLET_NOT_FOUND` / `ERROR_ATTEST_ORIGIN_ANDROID` with actionable guidance.
- **Seeker Genesis Token (SGT) verification — server-decided**:
  - `POST /api/siws/nonce` issues the entire server-pinned SIWS payload (`chainId: 'solana:mainnet'`, `domain`, `uri`, 16-byte single-use nonce, 5-minute TTL).
  - `POST /api/seeker/verify` consumes the nonce **atomically before async work**, derives the verifying key strictly from `address` (never a client-supplied public key), verifies Ed25519 via `@solana/wallet-standard-util` `verifySignIn`, then checks Token-2022 `TokenGroupMember` + `MetadataPointer` against SGT group `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` using `@solana-mobile/skr-genesis-token`.
  - Returns an HMAC-signed 30-minute VIP session (`SEEKER_VIP` vs `STANDARD`). Entitlement is never trusted from the client.
- **Seeker VIP execution perks**: 0.50% default slippage / 2.00% hard cap, Strict Authority Guard override gate, and Jupiter `veryHigh` priority fees capped at 0.002 SOL (vs `medium` / 0.0005 SOL standard).
- **Seeker-native UX & permission hygiene**: portrait edge-to-edge dark UI, haptic scan/sign feedback, torch toggle, bottom-sheet swap flow, `seekerlens://` + Jupiter/Raydium intent filters, only `CAMERA` + `VIBRATE` permissions (`RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW` explicitly blocked).

---

## 🚀 Quickstart

### 1. Run the backend proxy + Web Companion (~1 minute)

```bash
cd backend
cp .env.example .env       # optional: add COINGECKO_API_KEY for live mainnet data
npm ci
npm test                   # 34 unit + integration tests (Node test runner)
npm start                  # http://localhost:3001
```

Open **http://localhost:3001** to use the Web Companion, or hit the API directly:

```bash
# Health / mode
curl http://localhost:3001/api/health

# Scan a Jupiter link or raw mint
curl -X POST http://localhost:3001/api/scan \
  -H 'content-type: application/json' \
  -d '{"input":"https://jup.ag/swap/SOL-DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"}'

# Full report by mint
curl http://localhost:3001/api/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
```

### 2. Run on Solana Seeker (or Android emulator)

> ⚠️ **Expo Go cannot run MWA.** Use `expo run:android` (dev build) or install the release APK.

```bash
cd mobile
cp .env.example .env
npm ci

# Physical Seeker over USB (proxy running on your computer):
adb reverse tcp:3001 tcp:3001
# mobile/.env: EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:3001

# Emulator instead: EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001 (default)
# + install MWA fakewallet: npx -y solana-mobile@latest device install fakewallet

npx expo run:android
```

For a physical Seeker using your deployed proxy, set `EXPO_PUBLIC_API_BASE_URL=https://<your-proxy>` — no `adb reverse` needed. Full setup (Wi-Fi, EAS dev client, SGT dev allowlist for emulators): [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 🔒 Security

- **Zero secrets in the APK or web bundle**: CoinGecko keys, Helius/RPC keys, optional Jupiter portal keys, SIWS session HMAC secret, and dev allowlists live only in server-side environment variables (`backend/.env`, gitignored).
- **Strict input validation**: 32-byte base58 public-key decoding on every mint; request body capped at 256 KB; per-IP rate limiting (60 req/min default); CORS allowlist support; `nosniff` + `no-referrer` headers.
- **Non-custodial execution**: SeekerLens never holds keys. Transactions are simulated/built by Jupiter with `skipPreflight: false` and signed inside Seed Vault / your MWA wallet.
- **Hard risk gates**: confirmed honeypots, Token-2022 default-frozen mints, and zero-liquidity tokens cannot be swapped even if the user tries to acknowledge risk; quotes with `> 10%` price impact are blocked.
- **Keyless release APK**: EAS/GitHub Actions signing keystores are supplied via CI secrets at build time and never committed.

---

## 🧪 Verification & CI

| Check | Command | Status locally |
| --- | --- | --- |
| Backend unit + HTTP + SIWS/SGT tests (34 tests) | `cd backend && npm test` | ✅ 34/34 passing |
| Mobile strict TypeScript (`strict: true`, TS 6) | `cd mobile && npx tsc --noEmit` | ✅ 0 errors |
| Mobile ESLint (Expo + React Compiler rules) | `cd mobile && npx expo lint --max-warnings 0` | ✅ 0 warnings |
| Native Android project generation | `cd mobile && npx expo prebuild -p android --no-install` | ✅ clean, 0 warnings |
| Android production Hermes bundle (1,140 modules) | `cd mobile && npx expo export -p android` | ✅ bundles cleanly |

GitHub Actions (staged in [`ci/workflows/`](ci/workflows) — enable with one command):
- [`ci/workflows/ci.yml`](ci/workflows/ci.yml) — backend tests + secret-leak grep + web smoke test; mobile typecheck + zero-warning lint + Android Hermes bundle.
- [`ci/workflows/android-apk.yml`](ci/workflows/android-apk.yml) — JDK 21 / SDK 37 / NDK 27.1.12297006 `assembleRelease` (**APK only**, never `.aab`), `apksigner verify --print-certs`, SHA-256 checksum, automatic GitHub Release upload on `v*` tags (e.g. `v1.0.0`).

> **Enable GitHub Actions in one step:** sandbox OAuth tokens without GitHub's `workflow` scope cannot push `.github/workflows/*`. From your own terminal (using `gh auth login` or SSH), run:
> ```bash
> bash scripts/enable-workflows.sh --push
> ```
> This copies `ci/workflows/*.yml` → `.github/workflows/`, commits, and pushes.

### Proxy API surface

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | Mode (`live` / `demo` / `unconfigured`), plan, cache stats, Jupiter relay status (no secrets) |
| `GET /api/demo-tokens` | Scenario chips for demo & testing |
| `POST /api/scan` | `{ input }` — any QR payload, DEX link, Solana Pay URI, or mint → full SeekerLens report |
| `GET /api/token/:address` | Full normalized SeekerLens report + `risk` + `tradeGuardrails` |
| `GET /api/token/:address/raw` | Raw CoinGecko bundle passthrough (live mode only; key stays server-side) |
| `GET /api/qr?mint=:address` | Scannable SVG QR encoding `seekerlens://scan?mint=:address` (`&format=json` for deep link + SVG) |
| `POST /api/siws/nonce` | Issue single-use server-pinned SIWS challenge |
| `POST /api/seeker/verify` | Verify SIWS signature + on-chain SGT → HMAC session token + VIP perks |
| `GET /api/session` | Validate `Authorization: Bearer <sessionToken>` |
| `GET /api/swap/quote` · `POST /api/swap/build` | Optional server-side Jupiter Swap v1 relay (enabled when `JUPITER_API_KEY` is set) |

---

## 🗂 Project Structure

```text
.
├── ci/workflows/              # Ready-to-enable GitHub Actions (`bash scripts/enable-workflows.sh`)
│   ├── ci.yml                 # Backend tests + mobile typecheck/lint/Hermes bundle
│   └── android-apk.yml        # Reproducible APK build + GitHub Release publisher
├── scripts/
│   └── enable-workflows.sh    # Copies ci/workflows → .github/workflows (+ optional --push)
├── backend/                   # Node 22 + Express isolated proxy (no secrets in client)
│   ├── src/
│   │   ├── coingecko.js       # CoinGecko Onchain client: cache, coalescing, 429 backoff
│   │   ├── normalize.js       # Defensive CoinGecko + RPC normalization
│   │   ├── riskEngine.js      # Pure, explainable 0–100 rug-risk model v1.0.0
│   │   ├── solanaRpc.js       # Mint authority + Token-2022 + program-vault cross-check
│   │   ├── siws.js            # Single-use SIWS + @solana-mobile/skr-genesis-token + HMAC sessions
│   │   ├── solanaAddress.js   # 32-byte base58 validation & DEX/QR/deep-link mint extraction
│   │   ├── demoData.js        # Clearly-labelled offline fixtures (BONK/USDC/GECKO/MOONX)
│   │   └── app.js             # Routes, rate limit, CORS, static Web Companion
│   ├── public/                # Zero-build Seeker-framed Web Companion
│   ├── test/                  # 34 node:test unit + integration tests
│   └── Dockerfile             # Non-root production container + healthcheck
├── mobile/                    # Expo SDK 58 · React Native 0.88.1 · Android (Seeker)
│   ├── App.tsx                # Navigation, deep links, scan orchestration
│   ├── polyfill.js            # quick-crypto + Buffer + process + TextEncoder for Hermes
│   ├── app.json / eas.json    # Seeker package, QR/deep-link intents, APK-only profiles
│   └── src/
│       ├── lib/               # MWA wallet, SIWS/SGT, Jupiter risk-gated swap, API, history
│       ├── hooks/             # useSeekerWallet (auth + VIP session lifecycle)
│       ├── components/        # RiskGauge (SVG), CheckCard, PoolCard, SeekerVipCard, SwapSheet
│       └── screens/           # ScannerScreen, ReportScreen, HistoryScreen, SettingsScreen
├── docs/
│   ├── RISK_MODEL.md          # Complete scoring rubric & limitations
│   └── ARCHITECTURE.md        # Mermaid flows, local setup, deploy & dApp Store publishing
└── render.yaml                # One-click Render Blueprint for the backend proxy
```

---

## ⚠️ Disclaimer

SeekerLens provides transparent heuristic risk signals from CoinGecko Onchain API (GeckoTerminal) and Solana RPC. A low score is **not** a guarantee of safety: off-chain multisigs, unlabelled insider wallets, LP locker state not exposed by the API, and smart-contract bugs can still cause loss. Always do your own research. Not financial advice.

Onchain market, pool, and holder data provided by **CoinGecko API**. Swap aggregation by **Jupiter**. Built for **Solana Seeker** with **Mobile Wallet Adapter**.
