const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((c, i) => [c, i]));
export const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/**
 * Strictly decode a base58 string and require an exact 32-byte Ed25519 curve point / PDA key.
 * Rejects 64-byte transaction signatures, truncated strings, and non-base58 characters (0, O, I, l).
 */
export function decodeBase58PublicKey(input) {
  if (typeof input !== 'string' || !BASE58_REGEX.test(input)) return null;
  const bytes = [0];
  for (const ch of input) {
    const val = BASE58_MAP.get(ch);
    if (val === undefined) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < input.length - 1 && input[i] === '1'; i++) bytes.push(0);
  const out = Uint8Array.from(bytes.reverse());
  return out.length === 32 ? out : null;
}

export function isValidSolanaAddress(input) {
  return decodeBase58PublicKey(input) !== null;
}

function normalizeAlias(candidate) {
  if (!candidate) return null;
  const c = candidate.trim();
  if (/^(sol|wsol)$/i.test(c)) return WSOL_MINT;
  if (/^usdc$/i.test(c)) return USDC_MINT;
  return isValidSolanaAddress(c) ? c : null;
}

function tryDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extracts a Solana token mint from:
 *  - raw base58 mint address
 *  - Solana Pay URI: solana:<address>?...
 *  - SeekerLens deep links: seekerlens://scan?mint=<address>
 *  - Jupiter: jup.ag/swap/SOL-<mint>, jup.ag/swap/<mint>-SOL, jup.ag/tokens/<mint>
 *  - Raydium / Orca: ?inputMint=...&outputMint=...
 *  - pump.fun/coin/<mint>, solscan.io/token/<mint>, birdeye.so/token/<mint>, geckoterminal.com/solana/tokens/<mint>
 *  - dexscreener.com/solana/<pool> (flagged as likely pool so the caller can return a helpful error)
 *
 * Returns { mint, kind, source } or throws an Error with a user-safe message.
 */
export function extractMintFromInput(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error('Empty scan. Point the camera at a Solana mint QR code or paste a token address.');
  }
  const raw = tryDecodeURIComponent(rawInput.trim());

  if (isValidSolanaAddress(raw)) {
    return { mint: raw, kind: 'mint', source: 'raw_address' };
  }

  // Solana Pay / SMS URI: solana:<pubkey>?...
  const solanaUri = /^solana:([^?\s]+)/i.exec(raw);
  if (solanaUri) {
    const mint = normalizeAlias(solanaUri[1]);
    if (mint) return { mint, kind: 'mint', source: 'solana_pay_uri' };
  }

  let url = null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^solana:/i.test(raw)) {
    try {
      url = new URL(raw);
    } catch {
      // fall through to regex parsing below
    }
  } else if (/^(www\.)?[a-z0-9.-]+\.[a-z]{2,}\//i.test(raw)) {
    try {
      url = new URL(`https://${raw}`);
    } catch {
      // ignore
    }
  }

  if (url) {
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const segments = url.pathname.split('/').filter(Boolean).map(tryDecodeURIComponent);
    const params = url.searchParams;

    // Explicit query params take priority on swap UIs. Prefer the non-quote asset (not SOL/USDC)
    // regardless of swap direction so selling BONK->USDC still scans BONK.
    const isQuoteAsset = (m) => m === WSOL_MINT || m === USDC_MINT;
    const outputMint = normalizeAlias(params.get('outputMint') || params.get('output'));
    const inputMint = normalizeAlias(params.get('inputMint') || params.get('input'));
    const explicit = normalizeAlias(
      params.get('mint') || params.get('token') || params.get('tokenAddress') || params.get('address'),
    );
    if (explicit && !isQuoteAsset(explicit)) return { mint: explicit, kind: 'mint', source: host || url.protocol };
    if (outputMint && !isQuoteAsset(outputMint)) return { mint: outputMint, kind: 'mint', source: host };
    if (inputMint && !isQuoteAsset(inputMint)) return { mint: inputMint, kind: 'mint', source: host };
    if (explicit) return { mint: explicit, kind: 'mint', source: host || url.protocol };
    if (outputMint) return { mint: outputMint, kind: 'mint', source: host };
    if (inputMint) return { mint: inputMint, kind: 'mint', source: host };

    if (host === 'jup.ag' || host.endsWith('.jup.ag')) {
      if (segments[0] === 'swap' && segments[1]) {
        const [left, right] = segments[1].split('-');
        const l = normalizeAlias(left);
        const r = normalizeAlias(right);
        if (r && r !== WSOL_MINT && r !== USDC_MINT) return { mint: r, kind: 'mint', source: 'jup.ag' };
        if (l && l !== WSOL_MINT && l !== USDC_MINT) return { mint: l, kind: 'mint', source: 'jup.ag' };
        if (r) return { mint: r, kind: 'mint', source: 'jup.ag' };
        if (l) return { mint: l, kind: 'mint', source: 'jup.ag' };
      }
    }

    const tokenSegmentIndex = segments.findIndex((s) =>
      ['token', 'tokens', 'coin'].includes(s.toLowerCase()),
    );
    if (tokenSegmentIndex >= 0 && segments[tokenSegmentIndex + 1]) {
      const candidate = normalizeAlias(segments[tokenSegmentIndex + 1]);
      if (candidate) return { mint: candidate, kind: 'mint', source: host };
    }

    if (host === 'pump.fun' && segments[0]) {
      const candidate = normalizeAlias(segments[0]);
      if (candidate) return { mint: candidate, kind: 'mint', source: 'pump.fun' };
    }

    if (host === 'dexscreener.com' && segments[0] === 'solana' && isValidSolanaAddress(segments[1])) {
      return { mint: segments[1], kind: 'pool_or_mint', source: 'dexscreener.com' };
    }

    // Last resort: any valid base58 path segment on a known Solana explorer/tracker.
    const knownHosts = ['solscan.io', 'solana.fm', 'birdeye.so', 'geckoterminal.com', 'gmgn.ai', 'photon-sol.tinyastro.io'];
    if (knownHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      for (const seg of segments) {
        const candidate = normalizeAlias(seg);
        if (candidate) return { mint: candidate, kind: 'mint', source: host };
      }
    }
  }

  throw new Error(
    'Unrecognized Solana token input. Scan a token mint QR, a Jupiter/Raydium swap link, or paste a 32–44 character base58 mint address.',
  );
}
