import { isValidSolanaAddress } from './solanaAddress.js';
import { UpstreamError } from './coingecko.js';

/**
 * Optional server-side Jupiter Swap v1 relay.
 * Enabled ONLY when JUPITER_API_KEY is set on the backend, keeping portal.jup.ag keys off-device.
 * Without a key, the mobile app uses Jupiter's keyless lite-api.jup.ag/swap/v1 directly.
 */
export function createJupiterRelay(config, { fetchImpl = globalThis.fetch } = {}) {
  async function forward(path, init = {}) {
    if (!config.proxyEnabled) {
      throw new UpstreamError('Jupiter server relay is disabled (no JUPITER_API_KEY set). Use keyless lite-api from the client.', {
        statusCode: 501,
        code: 'JUPITER_RELAY_DISABLED',
      });
    }
    const res = await fetchImpl(`${config.baseUrl}${path}`, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      throw new UpstreamError(json?.error || `Jupiter swap error (HTTP ${res.status}).`, {
        statusCode: res.status === 429 ? 429 : 502,
        code: 'JUPITER_ERROR',
      });
    }
    return json;
  }

  async function getQuote(query) {
    const { inputMint, outputMint, amount, slippageBps = '100' } = query;
    if (!isValidSolanaAddress(inputMint) || !isValidSolanaAddress(outputMint)) {
      throw new UpstreamError('Invalid inputMint or outputMint.', { statusCode: 400, code: 'INVALID_MINT' });
    }
    if (!/^\d+$/.test(String(amount)) || BigInt(amount) <= 0n) {
      throw new UpstreamError('amount must be a positive integer in base units (lamports / token atoms).', {
        statusCode: 400,
        code: 'INVALID_AMOUNT',
      });
    }
    const slip = Number(slippageBps);
    if (!Number.isInteger(slip) || slip < 1 || slip > 500) {
      throw new UpstreamError('slippageBps must be an integer between 1 and 500.', { statusCode: 400, code: 'INVALID_SLIPPAGE' });
    }
    const qs = new URLSearchParams({
      inputMint,
      outputMint,
      amount: String(amount),
      slippageBps: String(slip),
      restrictIntermediateTokens: 'true',
      onlyDirectRoutes: 'false',
    });
    if (inputMint === outputMint) {
      throw new UpstreamError('inputMint and outputMint must differ.', { statusCode: 400, code: 'SAME_MINT' });
    }
    return forward(`/quote?${qs.toString()}`);
  }

  async function buildSwap(body) {
    const { quoteResponse, userPublicKey, prioritizationFeeLamports = 'auto', dynamicComputeUnitLimit = true } = body || {};
    if (!quoteResponse || typeof quoteResponse !== 'object') {
      throw new UpstreamError('quoteResponse is required.', { statusCode: 400, code: 'INVALID_QUOTE' });
    }
    if (!isValidSolanaAddress(userPublicKey)) {
      throw new UpstreamError('Valid userPublicKey is required.', { statusCode: 400, code: 'INVALID_USER_KEY' });
    }
    const maxPrio =
      prioritizationFeeLamports === 'auto'
        ? 'auto'
        : Math.min(5_000_000, Math.max(0, Number(prioritizationFeeLamports) || 0));

    return forward('/swap', {
      method: 'POST',
      body: JSON.stringify({
        quoteResponse,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: Boolean(dynamicComputeUnitLimit),
        prioritizationFeeLamports: maxPrio,
      }),
    });
  }

  return { getQuote, buildSwap };
}
