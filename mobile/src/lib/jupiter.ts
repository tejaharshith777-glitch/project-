import { JUPITER_LITE_BASE_URL, API_BASE_URL } from '../config';
import type { JupiterQuote, JupiterSwapResponse, SeekerPerks, TokenReport } from '../types';

export interface RiskGateDecision {
  allowed: boolean;
  needsAcknowledgement: boolean;
  blockReason: string | null;
  warnings: string[];
  slippageBps: number;
  maxSlippageCapBps: number;
}

/**
 * Applies server-computed trade guardrails + Seeker VIP strict-authority policy before a quote or swap
 * can be signed. Hard blocks (honeypot, default-frozen, zero liquidity) can NEVER be overridden.
 */
export function evaluateRiskGate(
  report: TokenReport | null,
  perks: SeekerPerks | null,
  acknowledgedHighRisk: boolean,
): RiskGateDecision {
  const warnings: string[] = [];
  const isVip = perks?.tier === 'SEEKER_VIP';

  if (!report) {
    return {
      allowed: false,
      needsAcknowledgement: false,
      blockReason: 'Scan a token and wait for its CoinGecko risk report before swapping.',
      warnings,
      slippageBps: perks?.defaultSlippageBps ?? 100,
      maxSlippageCapBps: perks?.maxSlippageCapBps ?? 300,
    };
  }

  const { risk, security } = report;
  const maxSlippageCapBps = Math.min(
    risk.tradeGuardrails.maxSlippageCapBps,
    perks?.maxSlippageCapBps ?? risk.tradeGuardrails.maxSlippageCapBps,
  );
  const slippageBps = Math.min(risk.tradeGuardrails.recommendedSlippageBps, maxSlippageCapBps);

  if (report.isDemoData) {
    warnings.push('Demo/offline risk snapshot — live onchain state may differ. Verify on mainnet before trading size.');
  }

  if (!risk.tradeGuardrails.swapAllowed || risk.hardBlocks.length > 0) {
    const reason = risk.hardBlocks.includes('CONFIRMED_HONEYPOT')
      ? 'Swaps disabled: CoinGecko flags this token as a HONEYPOT (sells may be impossible).'
      : risk.hardBlocks.includes('TOKEN_2022_DEFAULT_FROZEN')
        ? 'Swaps disabled: Token-2022 accounts are frozen by default.'
        : 'Swaps disabled: no tradable DEX liquidity on Solana.';
    return { allowed: false, needsAcknowledgement: false, blockReason: reason, warnings, slippageBps, maxSlippageCapBps };
  }

  if (
    isVip &&
    perks?.strictAuthorityGuard &&
    !risk.isReferenceAsset &&
    (security.mintAuthority === 'active' || security.freezeAuthority === 'active')
  ) {
    if (!acknowledgedHighRisk) {
      return {
        allowed: false,
        needsAcknowledgement: true,
        blockReason: null,
        warnings: [
          'Seeker VIP Strict Guard: creator retains mint/freeze authority. Explicit override required.',
        ],
        slippageBps,
        maxSlippageCapBps,
      };
    }
  }

  const needsAcknowledgement =
    risk.tradeGuardrails.requiresHighRiskConfirm ||
    risk.verdict === 'EXTREME' ||
    (isVip && !risk.isReferenceAsset && (security.mintAuthority === 'active' || security.freezeAuthority === 'active'));

  if (needsAcknowledgement && !acknowledgedHighRisk) {
    return {
      allowed: false,
      needsAcknowledgement: true,
      blockReason: null,
      warnings: [`${risk.verdict} rug risk (${risk.riskScore}/100) — review flags and acknowledge before signing.`],
      slippageBps,
      maxSlippageCapBps,
    };
  }

  if (security.isHoneypot === null) {
    warnings.push('Honeypot simulation is unknown — start with a small test amount.');
  }
  if (risk.tradeGuardrails.maxTradeUsdFor1PctImpact !== null && risk.tradeGuardrails.maxTradeUsdFor1PctImpact < 100) {
    warnings.push(`Very thin pool: ~$${risk.tradeGuardrails.maxTradeUsdFor1PctImpact} moves price ~1%.`);
  }

  return {
    allowed: true,
    needsAcknowledgement: false,
    blockReason: null,
    warnings,
    slippageBps,
    maxSlippageCapBps,
  };
}

async function parseJsonOrThrow(res: Response, fallback: string) {
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message || json?.error || `${fallback} (HTTP ${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : fallback);
  }
  if (json && typeof json === 'object' && 'success' in json) {
    if (!json.success) throw new Error(json.error?.message || fallback);
    return json.data;
  }
  return json;
}

export async function fetchJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  amountAtoms: string;
  slippageBps: number;
  useBackendRelay: boolean;
  sessionToken?: string | null;
}): Promise<JupiterQuote> {
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountAtoms,
    slippageBps: String(params.slippageBps),
    restrictIntermediateTokens: 'true',
  });

  if (params.useBackendRelay) {
    const res = await fetch(`${API_BASE_URL}/api/swap/quote?${qs.toString()}`, {
      headers: params.sessionToken ? { authorization: `Bearer ${params.sessionToken}` } : {},
      signal: AbortSignal.timeout(15_000),
    });
    return (await parseJsonOrThrow(res, 'Jupiter quote failed')) as JupiterQuote;
  }

  const res = await fetch(`${JUPITER_LITE_BASE_URL}/quote?${qs.toString()}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  return (await parseJsonOrThrow(res, 'Jupiter Lite quote failed')) as JupiterQuote;
}

export async function buildJupiterSwap(params: {
  quoteResponse: JupiterQuote;
  userPublicKey: string;
  perks: SeekerPerks | null;
  useBackendRelay: boolean;
  sessionToken?: string | null;
}): Promise<JupiterSwapResponse> {
  const isVip = params.perks?.tier === 'SEEKER_VIP';
  const maxLamports = params.perks?.maxPriorityFeeLamports ?? 500_000;

  if (params.useBackendRelay) {
    const res = await fetch(`${API_BASE_URL}/api/swap/build`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(params.sessionToken ? { authorization: `Bearer ${params.sessionToken}` } : {}),
      },
      body: JSON.stringify({
        quoteResponse: params.quoteResponse,
        userPublicKey: params.userPublicKey,
        prioritizationFeeLamports: 'auto_vip',
      }),
      signal: AbortSignal.timeout(20_000),
    });
    return (await parseJsonOrThrow(res, 'Swap build failed')) as JupiterSwapResponse;
  }

  // Jupiter Swap v1 dynamic priority fees capped by tier: Seeker VIP gets veryHigh + 4x lamport cap.
  const body = {
    quoteResponse: params.quoteResponse,
    userPublicKey: params.userPublicKey,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    dynamicSlippage: false,
    prioritizationFeeLamports: {
      priorityLevelWithMaxLamports: {
        priorityLevel: isVip ? 'veryHigh' : 'medium',
        maxLamports,
        global: false,
      },
    },
  };

  const res = await fetch(`${JUPITER_LITE_BASE_URL}/swap`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const swap = (await parseJsonOrThrow(res, 'Jupiter Lite swap build failed')) as JupiterSwapResponse;
  if (swap.simulationError) {
    throw new Error('Jupiter pre-trade simulation failed for this route. Try a smaller amount.');
  }
  if (!swap.swapTransaction) {
    throw new Error('Jupiter did not return a swap transaction.');
  }
  return swap;
}
