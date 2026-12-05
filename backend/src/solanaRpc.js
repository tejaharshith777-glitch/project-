import { toNumber } from './normalize.js';

const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WALLET_OWNED_PROGRAMS = new Set([
  '11111111111111111111111111111111', // System program (plain SOL wallet)
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token account
  TOKEN_2022_PROGRAM,
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', // Associated Token Account program
]);

export function createSolanaRpcClient({ rpcUrl, enabled = true, timeoutMs = 6_000, fetchImpl = globalThis.fetch }) {
  async function call(method, params) {
    if (!enabled || !rpcUrl) return null;
    try {
      const res = await fetchImpl(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.error || !('result' in (json || {}))) return null;
      return json.result;
    } catch {
      // RPC is a best-effort cross-check; CoinGecko info remains the fallback.
      return null;
    }
  }

  function parseToken2022Extensions(extensions) {
    if (!Array.isArray(extensions)) return null;
    const out = {
      permanentDelegate: null,
      transferHook: null,
      transferFeeBps: null,
      defaultAccountState: null,
      names: extensions.map((e) => e?.extension).filter(Boolean),
    };
    for (const item of extensions) {
      const state = item?.state || {};
      switch (item?.extension) {
        case 'permanentDelegate':
          out.permanentDelegate = state?.delegate || 'active';
          break;
        case 'transferHook':
          if (state?.authority || state?.programId) out.transferHook = state?.programId || 'active';
          break;
        case 'transferFeeConfig': {
          const fee = state?.newerTransferFee || state?.olderTransferFee;
          out.transferFeeBps = toNumber(fee?.transferFeeBasisPoints);
          break;
        }
        case 'defaultAccountState':
          out.defaultAccountState = state?.state ?? null;
          break;
        default:
          break;
      }
    }
    return out;
  }

  async function getMintDetails(mint, topHolderAddresses = []) {
    const accountReq = call('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    const holdersReq =
      topHolderAddresses.length > 0
        ? call('getMultipleAccounts', [topHolderAddresses.slice(0, 10), { encoding: 'base64', commitment: 'confirmed' }])
        : Promise.resolve(null);

    const [accountRes, holdersRes] = await Promise.all([accountReq, holdersReq]);
    if (!accountRes) return null;
    const value = accountRes.value;
    if (!value) return { notMint: true };
    const parsed = value?.data?.parsed;
    if (!parsed || parsed?.type !== 'mint') return { notMint: true };
    const info = parsed.info || {};
    const decimals = toNumber(info.decimals) ?? 0;
    const rawSupply = toNumber(info.supply);

    const programOwnedAddresses = [];
    const accounts = holdersRes?.value;
    if (Array.isArray(accounts)) {
      accounts.forEach((acc, i) => {
        if (acc && acc.owner && !WALLET_OWNED_PROGRAMS.has(acc.owner)) {
          programOwnedAddresses.push(topHolderAddresses[i]);
        }
      });
    }

    return {
      notMint: false,
      program: value.owner || null,
      mintAuthority: info.mintAuthority || null,
      freezeAuthority: info.freezeAuthority || null,
      decimals,
      supply: rawSupply !== null ? rawSupply / 10 ** decimals : null,
      isInitialized: Boolean(info.isInitialized),
      extensions: value.owner === TOKEN_2022_PROGRAM ? parseToken2022Extensions(info.extensions) : null,
      programOwnedAddresses,
      slot: accountRes.context?.slot ?? null,
    };
  }

  return { call, getMintDetails };
}
