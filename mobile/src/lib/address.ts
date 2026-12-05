import { PublicKey } from '@solana/web3.js';
import { USDC_MINT, WSOL_MINT } from '../config';

export function isValidMint(input: string): boolean {
  if (typeof input !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.trim())) return false;
  try {
    // PublicKey constructor enforces exact 32-byte length.
    new PublicKey(input.trim());
    return true;
  } catch {
    return false;
  }
}

function alias(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/^(sol|wsol)$/i.test(v)) return WSOL_MINT;
  if (/^usdc$/i.test(v)) return USDC_MINT;
  return isValidMint(v) ? v : null;
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function parseUrl(raw: string): URL | null {
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return new URL(raw);
    if (/^(www\.)?[a-z0-9.-]+\.[a-z]{2,}\//i.test(raw)) return new URL(`https://${raw}`);
    return null;
  } catch {
    return null;
  }
}

/**
 * Fast client-side mint extraction for instant QR feedback before calling the proxy.
 * Mirrors backend/src/solanaAddress.js.
 */
export function extractMintClient(rawInput: string): { mint: string; kind: 'mint' | 'pool_or_mint' } | null {
  if (!rawInput || !rawInput.trim()) return null;
  const raw = safeDecode(rawInput.trim());
  if (isValidMint(raw)) return { mint: raw, kind: 'mint' };

  const solPay = /^solana:([^?\s]+)/i.exec(raw);
  if (solPay) {
    const m = alias(solPay[1]);
    if (m) return { mint: m, kind: 'mint' };
  }

  const url = parseUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const segs = url.pathname.split('/').filter(Boolean).map(safeDecode);
  const q = url.searchParams;
  const isQuote = (m: string) => m === WSOL_MINT || m === USDC_MINT;

  const explicit = alias(q.get('mint') || q.get('token') || q.get('tokenAddress') || q.get('address'));
  const out = alias(q.get('outputMint') || q.get('output'));
  const inp = alias(q.get('inputMint') || q.get('input'));
  for (const c of [explicit, out, inp]) {
    if (c && !isQuote(c)) return { mint: c, kind: 'mint' };
  }
  for (const c of [explicit, out, inp]) {
    if (c) return { mint: c, kind: 'mint' };
  }

  if ((host === 'jup.ag' || host.endsWith('.jup.ag')) && segs[0] === 'swap' && segs[1]) {
    const [l, r] = segs[1].split('-').map(alias);
    if (r && !isQuote(r)) return { mint: r, kind: 'mint' };
    if (l && !isQuote(l)) return { mint: l, kind: 'mint' };
    if (r) return { mint: r, kind: 'mint' };
    if (l) return { mint: l, kind: 'mint' };
  }

  const idx = segs.findIndex((s) => ['token', 'tokens', 'coin'].includes(s.toLowerCase()));
  if (idx >= 0) {
    const m = alias(segs[idx + 1]);
    if (m) return { mint: m, kind: 'mint' };
  }
  if (host === 'pump.fun' && segs[0]) {
    const m = alias(segs[0]);
    if (m) return { mint: m, kind: 'mint' };
  }
  if (host === 'dexscreener.com' && segs[0] === 'solana' && isValidMint(segs[1])) {
    return { mint: segs[1], kind: 'pool_or_mint' };
  }
  for (const s of segs) {
    const m = alias(s);
    if (m) return { mint: m, kind: 'mint' };
  }
  return null;
}
