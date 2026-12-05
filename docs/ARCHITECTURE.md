# SeekerLens Architecture & Deployment

## System overview

```mermaid
flowchart LR
  subgraph Seeker["Solana Seeker (Android · Expo SDK 58 / RN 0.88)"]
    Cam["QR Camera\n(expo-camera)"] --> App["SeekerLens App\nScanner · Report · SwapSheet"]
    Deep["Deep Links\nseekerlens:// · jup.ag · raydium.io"] --> App
    App <-->|"MWA 2.0/1.x intents\n(chain: solana:mainnet)"| SVW["Seed Vault Wallet /\nPhantom / Solflare"]
  end

  App -->|"REST /api/* (NO API keys)"| Proxy["SeekerLens Proxy\nExpress · Node 22"]
  Proxy -->|"x-cg-pro-api-key\nTTL cache + coalescing + 429 backoff"| CG["CoinGecko Onchain API\n/api/v3/onchain/networks/solana/*"]
  Proxy -->|"getAccountInfo · getMultipleAccounts\ngetTokenAccountsByOwner (SGT)"| RPC["Solana Mainnet RPC"]
  App -->|"Keyless quote/swap when\nJUPITER_API_KEY unset"| Jup["lite-api.jup.ag/swap/v1"]
  Proxy -->|"Optional keyed relay"| JupPro["api.jup.ag/swap/v1"]
  Browser["Web Companion /\nLive Judge Demo"] --> Proxy
```

## 1. Scan → Rug Risk Report

```mermaid
sequenceDiagram
  participant U as Seeker Camera / Paste / Deep Link
  participant M as Mobile App
  participant P as Backend Proxy
  participant C as CoinGecko Onchain API
  participant R as Solana RPC

  U->>M: QR data / DEX URL / base58 mint
  M->>P: POST /api/scan { input }
  P->>P: extractMintFromInput() + 32-byte base58 validation
  P->>P: Per-IP rate limit + LRU TTL cache / in-flight coalescing
  par CoinGecko bundle
    P->>C: GET /tokens/{mint}?include=top_pools
    P->>C: GET /tokens/{mint}/info
    P->>C: GET /tokens/{mint}/pools?page=1
    P->>C: GET /tokens/{mint}/top_holders
  and Solana RPC cross-check
    P->>R: getAccountInfo(mint, jsonParsed)
    P->>R: getMultipleAccounts(top10 holder addresses)
  end
  P->>P: normalizeTokenBundle() → computeRisk()
  P-->>M: { token, market, security, pools, risk, tradeGuardrails }
  M->>M: Record local scan history (AsyncStorage)
```

Error handling rules:
- `429` / `5xx` from CoinGecko retry up to 2 times with exponential backoff + `Retry-After`.
- `401` / `403` fail immediately with `COINGECKO_AUTH_FAILED` (never retried, key never logged).
- `404` on `/info`, `/pools`, or `/top_holders` is tolerated (`missingEndpoints`); `404` on `/tokens/{mint}` returns `TOKEN_NOT_INDEXED`.
- When `COINGECKO_API_KEY` is unset and `DEMO_MODE=auto` (default), four clearly-labelled fixtures (`BONK`, `USDC`, `GECKO`, `MOONX`) work offline. A configured-but-failing live key returns an explicit upstream error unless `ALLOW_DEMO_FALLBACK_ON_ERROR=true`, and even then responses carry `isDemoData: true`.

## 2. Seeker Genesis Token (SGT) verification — server-decided

Following Solana Mobile's official SGT guidance, entitlement is **never** decided client-side:

```mermaid
sequenceDiagram
  participant M as Mobile App
  participant W as Seed Vault Wallet (MWA)
  participant P as Backend Proxy
  participant R as Solana Mainnet RPC

  M->>P: POST /api/siws/nonce
  P-->>M: Server-pinned SIWS payload (chainId: solana:mainnet, domain, uri, 16-byte nonce, 5m TTL)
  M->>W: transact → authorize({ chain: 'solana:mainnet', sign_in_payload })
  W-->>M: accounts[0].address (base58 or base64) + sign_in_result (base64/base64url)
  M->>M: Normalize base64url→base64; decode address → canonical base58
  M->>P: POST /api/seeker/verify { address, nonce, signature[], signedMessage[] }
  P->>P: Atomically consume single-use nonce BEFORE async work
  P->>P: Derive publicKey from address (never from request body) + verifySignIn()
  P->>R: getSeekerGenesisTokens(rpc, address) (@solana-mobile/skr-genesis-token)
  R-->>P: Token-2022 mints where TokenGroupMember.group == SGT_GROUP && MetadataPointer == SGT_GROUP
  P-->>M: HMAC-signed session { tier: SEEKER_VIP | STANDARD, sgtMints[], perks, exp: 30m }
```

- SGT collection group mint: `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` (Token-2022 program `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`).
- Zero-balance Token-2022 accounts are ignored by the official package so past holders cannot retain VIP.
- Physical Seeker required for real SGTs (emulators cannot hold one). For emulator QA, set `SEEKER_DEV_ALLOWLIST=<wallet>` on the backend — SIWS signature verification still runs; the response is explicitly tagged `verificationMethod: 'dev_allowlist'`.

## 3. 1-Tap Protected Swap

1. `evaluateRiskGate(report, perks, acknowledged)` runs before any quote or signing:
   - Hard blocks (`CONFIRMED_HONEYPOT`, `TOKEN_2022_DEFAULT_FROZEN`, `NO_TRADABLE_LIQUIDITY`) → swap UI disabled, no transaction ever built.
   - `HIGH`/`EXTREME` or VIP Strict Authority Guard → explicit user acknowledgement checkbox required.
2. Debounced (450ms), race-safe quote from `https://lite-api.jup.ag/swap/v1/quote` (or `/api/swap/quote` when `JUPITER_API_KEY` is set on the proxy) with `restrictIntermediateTokens=true` and tier-adjusted `slippageBps`.
3. Client blocks submission if quoted `priceImpactPct > 10%`, and warns when order notional exceeds the pool's ~1% constant-product impact buffer.
4. `POST /swap` builds a base64 v0 `VersionedTransaction` with `dynamicComputeUnitLimit: true` and capped `priorityLevelWithMaxLamports` (`veryHigh` + 0.002 SOL cap for Seeker VIP, `medium` + 0.0005 SOL standard).
5. Inside a single `transact()` session: `reauthorize` cached `auth_token` (falling back to `authorize` only on `-1`), `VersionedTransaction.deserialize`, `wallet.signAndSendTransactions({ commitment: 'confirmed', skipPreflight: false, maxRetries: 3 })`. Wallets without `sign_and_send` fall back to `signTransactions` + RPC broadcast + confirmation.
6. User cancellation (`ERROR_ASSOCIATION_CANCELLED`, `-3`, `ERROR_SESSION_CLOSED`) is treated as a normal cancel, not an alarm/error.

---

## Local development

### Backend (port 3001)

```bash
cd backend
cp .env.example .env     # add COINGECKO_API_KEY for live data (optional for demo mode)
npm ci
npm test
npm run dev              # http://localhost:3001 (API + web companion)
```

### Mobile on Solana Seeker (physical device over USB)

> **Expo Go will NOT work.** Mobile Wallet Adapter and `react-native-quick-crypto` are native modules — you must use a development build or release APK.

```bash
cd mobile
cp .env.example .env
# Physical Seeker over USB: forward device localhost:3001 -> host 3001
adb reverse tcp:3001 tcp:3001
# Set in mobile/.env:
#   EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:3001

npm ci
npx expo run:android     # builds & installs the dev client on the connected Seeker
```

First run only: `npx expo run:android` requires Android Studio / SDK + JDK 21 locally (or build the dev client with EAS: `eas build -p android --profile development`). Once the dev client is installed, iterate with `npm start`.

On an Android emulator:
- Set `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001` (default).
- Install an MWA wallet on the emulator first: `npx -y solana-mobile@latest device install fakewallet`.

### Mobile over Wi-Fi / deployed proxy

Set `EXPO_PUBLIC_API_BASE_URL=https://<your-deployed-proxy>` in `mobile/.env` (or EAS build env). Note that Android blocks cleartext `http://` traffic by default on release builds — use **HTTPS** in production.

---

## Deploying the backend

### Option A: Render (one-click blueprint)

A `render.yaml` is included at the repo root:
1. In Render → **New → Blueprint** → select `tejaharshith777-glitch/project-`.
2. Add `COINGECKO_API_KEY` (and optionally `SOLANA_RPC_URL`, `SEEKER_SESSION_SECRET`, `SIWS_DOMAIN`, `SIWS_URI`) in the Render dashboard.
3. Render builds `backend/Dockerfile` and health-checks `/api/health`.

### Option B: Docker anywhere

```bash
docker build -t seekerlens-proxy ./backend
docker run --rm -p 3001:3001 \
  -e COINGECKO_API_KEY=CG-xxx \
  -e SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=xxx \
  -e SEEKER_SESSION_SECRET=$(openssl rand -hex 32) \
  -e SIWS_DOMAIN=seekerlens.app \
  -e SIWS_URI=https://seekerlens.app \
  seekerlens-proxy
```

Set a persistent `SEEKER_SESSION_SECRET` in production so VIP sessions survive restarts. A dedicated RPC (Helius/Triton/QuickNode) is strongly recommended for SGT Token-2022 scans on public traffic.

---

## Building & publishing the Android APK

### GitHub Actions (no local Android SDK needed)

`ci/workflows/android-apk.yml` runs `expo prebuild` + `./gradlew :app:assembleRelease` on JDK 21 / SDK 37 / NDK 27.1.12297006.
First install the workflows into `.github/workflows/` from your own terminal (GitHub requires the `workflow` OAuth scope to push workflow files):
```bash
bash scripts/enable-workflows.sh --push
```
Then:
1. Set repository variable `SEEKERLENS_API_BASE_URL` to your deployed HTTPS proxy.
2. (Recommended) Add secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them, the APK is debug-signed for hackathon testing and named `*-debugsigned.apk`.
3. Run the workflow manually or push a tag:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
   The workflow verifies the APK with `apksigner verify --print-certs`, writes a `.sha256`, and attaches the APK to `https://github.com/tejaharshith777-glitch/project-/releases/tag/v1.0.0`.

### Local build

```bash
cd mobile
EXPO_PUBLIC_API_BASE_URL=https://<your-proxy> npx expo prebuild --platform android
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a)
# APK: mobile/android/app/build/outputs/apk/release/app-release.apk
```

### Solana dApp Store publishing checklist

From Solana Mobile's official publishing guide:
- **APK only** (`assembleRelease` / EAS `buildType: apk`). `.aab` is rejected.
- Register a publisher at `https://publish.solanamobile.com` using a permanent publisher keypair (`solana-keygen new --silent --outfile ~/.config/solana/publisher.json`), complete the listing, and **mint the App NFT** before publishing a version.
- Use a **dedicated release keystore** (different from Google Play) and back it up offline — updates must be signed by the same key forever. Never commit keystores or publisher keypairs.
- `APP_IDENTITY.uri` + APK signing cert are attested by Seed Vault (`ERROR_ATTEST_ORIGIN_ANDROID` = `-100` if a mismatched debug APK claims a production identity).
- Publish with `@solana-mobile/dapp-store-cli@latest` (`DAPP_STORE_API_KEY`).
- Permission hygiene: SeekerLens requests only `CAMERA` + `VIBRATE` and explicitly blocks `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW`.
