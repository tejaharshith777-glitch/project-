import crypto from 'node:crypto';
import { address as toKitAddress, createSolanaRpc, getBase58Encoder } from '@solana/kit';
import { getSeekerGenesisTokens, SGT_GROUP_ADDRESS } from '@solana-mobile/skr-genesis-token';
import { verifySignIn } from '@solana/wallet-standard-util';
import { isValidSolanaAddress } from './solanaAddress.js';

export const STANDARD_PERKS = Object.freeze({
  tier: 'STANDARD',
  defaultSlippageBps: 100,
  maxSlippageCapBps: 300,
  priorityFeeMode: 'auto',
  maxPriorityFeeLamports: 500_000,
  strictAuthorityGuard: false,
  label: 'Standard execution guardrails',
});

export const SEEKER_VIP_PERKS = Object.freeze({
  tier: 'SEEKER_VIP',
  defaultSlippageBps: 50,
  maxSlippageCapBps: 200,
  priorityFeeMode: 'auto',
  maxPriorityFeeLamports: 2_000_000,
  strictAuthorityGuard: true,
  label: 'Seeker VIP: 0.5% slippage guard, authority auto-block, boosted priority-fee cap',
});

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function createSeekerVerifier(config, { fetchImpl = globalThis.fetch, sgtLookup = null } = {}) {
  const nonces = new Map();
  const rpc = config.solanaRpcEnabled ? createSolanaRpc(config.solanaRpcUrl) : null;

  function sweep() {
    const now = Date.now();
    for (const [nonce, record] of nonces) {
      if (record.expiresAtMs <= now) nonces.delete(nonce);
    }
    // Hard bound memory even under nonce-flooding (rate limiter also guards this).
    while (nonces.size > 10_000) {
      nonces.delete(nonces.keys().next().value);
    }
  }

  function issueChallenge() {
    sweep();
    const issuedAt = new Date();
    const expiresAtMs = issuedAt.getTime() + config.siws.ttlMs;
    const nonce = crypto.randomBytes(16).toString('hex');
    const payload = Object.freeze({
      chainId: 'solana:mainnet',
      domain: config.siws.domain,
      expirationTime: new Date(expiresAtMs).toISOString(),
      issuedAt: issuedAt.toISOString(),
      nonce,
      statement: 'Sign in to SeekerLens to verify Seeker Genesis Token ownership. No transaction will be sent.',
      uri: config.siws.uri,
      version: '1',
    });
    nonces.set(nonce, { payload, expiresAtMs });
    return payload;
  }

  function signSession(payload) {
    const body = b64url(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', config.siws.sessionSecret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  function verifySession(token) {
    if (typeof token !== 'string') return null;
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', config.siws.sessionSecret).update(body).digest();
    let actual;
    try {
      actual = Buffer.from(sig, 'base64url');
    } catch {
      return null;
    }
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!parsed?.exp || parsed.exp <= Date.now()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function lookupSgtMints(walletAddress) {
    if (sgtLookup) return sgtLookup(walletAddress);
    if (!rpc) return { mints: [], error: 'RPC_DISABLED' };
    try {
      const tokens = await getSeekerGenesisTokens(rpc, toKitAddress(walletAddress), {
        abortSignal: AbortSignal.timeout(config.solanaRpcTimeoutMs * 2),
      });
      return {
        mints: tokens.map((t) => String(t.mint)),
        memberNumbers: tokens.map((t) => String(t.memberNumber)),
      };
    } catch (err) {
      return { mints: [], error: 'RPC_UNAVAILABLE', detail: err?.message || 'RPC error' };
    }
  }

  /**
   * Verifies SIWS signature against the server-issued challenge, consumes the nonce atomically,
   * checks Token-2022 SGT group membership on mainnet RPC, and returns a signed VIP session token.
   */
  async function verifyChallenge(body) {
    const { address: walletAddress, nonce, signature, signedMessage } = body || {};

    if (typeof walletAddress !== 'string' || !isValidSolanaAddress(walletAddress)) {
      return { ok: false, statusCode: 400, error: 'Invalid Solana wallet address.' };
    }
    if (typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce)) {
      return { ok: false, statusCode: 400, error: 'Malformed nonce.' };
    }
    if (!Array.isArray(signature) || signature.length !== 64 || !signature.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return { ok: false, statusCode: 400, error: 'Malformed 64-byte signature.' };
    }
    if (!Array.isArray(signedMessage) || signedMessage.length === 0 || signedMessage.length > 4096 || !signedMessage.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return { ok: false, statusCode: 400, error: 'Malformed signed message.' };
    }

    const record = nonces.get(nonce);
    // Single-use: delete BEFORE any async work so concurrent replays cannot race the RPC check.
    nonces.delete(nonce);
    if (!record || record.expiresAtMs <= Date.now()) {
      return { ok: false, statusCode: 400, error: 'Challenge expired or already used. Request a new sign-in challenge.' };
    }

    // Derive verifying key strictly from the address — NEVER accept a publicKey from the client.
    const publicKey = getBase58Encoder().encode(walletAddress);
    if (publicKey.length !== 32) {
      return { ok: false, statusCode: 400, error: 'Malformed address.' };
    }

    let signatureValid = false;
    try {
      signatureValid = verifySignIn(
        { ...record.payload, address: walletAddress },
        {
          account: {
            address: toKitAddress(walletAddress),
            publicKey,
            chains: ['solana:mainnet'],
            features: [],
            icon: undefined,
            label: undefined,
          },
          signature: new Uint8Array(signature),
          signedMessage: new Uint8Array(signedMessage),
        },
      );
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      return { ok: false, statusCode: 401, error: 'Sign-In with Solana signature verification failed.' };
    }

    const sgt = await lookupSgtMints(walletAddress);
    const devBypass = config.siws.devAllowlist.includes(walletAddress);
    const isSeekerVip = sgt.mints.length > 0 || devBypass;
    const perks = isSeekerVip ? SEEKER_VIP_PERKS : STANDARD_PERKS;
    const exp = Date.now() + config.siws.sessionTtlMs;

    const sessionPayload = {
      sub: walletAddress,
      tier: perks.tier,
      sgtMints: sgt.mints,
      devBypass,
      perks,
      exp,
    };

    return {
      ok: true,
      statusCode: 200,
      result: {
        walletVerified: true,
        isSeekerGenesisHolder: isSeekerVip,
        verificationMethod: devBypass ? 'dev_allowlist' : sgt.mints.length > 0 ? 'token2022_sgt_group' : 'siws_only',
        sgtGroupAddress: SGT_GROUP_ADDRESS,
        sgtMints: sgt.mints,
        sgtMemberNumbers: sgt.memberNumbers || [],
        rpcNote: sgt.error
          ? 'Mainnet RPC was unreachable during SGT lookup. Wallet ownership was verified; SGT check could not complete.'
          : null,
        tier: perks.tier,
        perks,
        expiresAt: new Date(exp).toISOString(),
        sessionToken: signSession(sessionPayload),
      },
    };
  }

  return { issueChallenge, verifyChallenge, verifySession, _nonceCount: () => nonces.size };
}
