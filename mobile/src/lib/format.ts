export function shortenAddress(address: string | null | undefined, chars = 4): string {
  if (!address) return '—';
  if (address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

export function formatCompact(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(digits)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(digits)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `$${formatCompact(value)}`;
}

/** Sub-cent Solana memecoins (e.g. BONK at $0.00001842) need significant-digit formatting. */
export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '$0.00';
  if (value >= 1) return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toPrecision(3)}`;
}

export function formatPct(value: number | null | undefined, signed = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatAge(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return 'Unknown age';
  if (hours < 1 / 60) return 'Just now';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m ago`;
  if (hours < 24) return `${hours.toFixed(1)}h ago`;
  if (hours < 24 * 30) return `${Math.floor(hours / 24)}d ago`;
  if (hours < 24 * 365) return `${Math.floor(hours / (24 * 30))}mo ago`;
  return `${(hours / (24 * 365)).toFixed(1)}y ago`;
}

export function formatRelativeTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, (Date.now() - t) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${Math.floor(mins)}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

/** Convert a decimal UI string to integer base units safely (no floating point drift). */
export function parseToAtoms(amountText: string, decimals: number): bigint | null {
  const clean = amountText.trim();
  if (!/^\d*(\.\d*)?$/.test(clean) || clean === '' || clean === '.') return null;
  const [whole = '0', frac = ''] = clean.split('.');
  if (frac.length > decimals) return null;
  const padded = (whole || '0') + frac.padEnd(decimals, '0');
  try {
    const atoms = BigInt(padded);
    return atoms > 0n ? atoms : null;
  } catch {
    return null;
  }
}

export function atomsToUi(atoms: string | bigint, decimals: number, maxSig = 6): string {
  const value = typeof atoms === 'bigint' ? atoms : BigInt(atoms || '0');
  const divisor = 10n ** BigInt(decimals);
  const whole = value / divisor;
  const rem = value % divisor;
  if (rem === 0n) return whole.toLocaleString('en-US');
  const fracStr = rem.toString().padStart(decimals, '0');
  const numeric = Number(whole) + Number(fracStr) / 10 ** decimals;
  if (numeric >= 1) return numeric.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return Number(numeric.toPrecision(maxSig)).toString();
}
