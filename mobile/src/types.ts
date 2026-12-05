export type Verdict = 'LOW' | 'MODERATE' | 'HIGH' | 'EXTREME';
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown' | 'info';
export type AuthorityState = 'active' | 'revoked' | 'unknown';
export type DataSource = 'coingecko' | 'demo' | 'demo_fallback';

export interface ReferenceAssetInfo {
  symbol: string;
  kind: 'wrapped_native' | 'regulated_stablecoin' | string;
  note: string;
}

export interface RiskCheck {
  id: string;
  category: string;
  label: string;
  status: CheckStatus;
  severity: 'info' | 'warn' | 'high' | 'critical' | string;
  points: number;
  maxPoints: number;
  summary: string;
  detail: string;
  value: unknown;
  source: string;
}

export interface TradeGuardrails {
  swapAllowed: boolean;
  requiresHighRiskConfirm: boolean;
  recommendedSlippageBps: number;
  maxSlippageCapBps: number;
  maxTradeUsdFor1PctImpact: number | null;
  estimatedImpactNote: string;
}

export interface RiskResult {
  modelVersion: string;
  riskScore: number;
  safetyScore: number;
  verdict: Verdict;
  isReferenceAsset: boolean;
  headline: string;
  topReasons: { id: string; label: string; summary: string; points: number }[];
  hardBlocks: string[];
  coveragePct: number;
  checks: RiskCheck[];
  tradeGuardrails: TradeGuardrails;
}

export interface PoolSummary {
  address: string | null;
  name: string | null;
  dexId: string | null;
  dexName: string;
  isScannedTokenBase: boolean;
  isScannedTokenQuote: boolean;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  priceChange1hPct: number | null;
  buys24h: number;
  sells24h: number;
  poolCreatedAt: string | null;
  ageHours: number | null;
}

export interface HolderSummary {
  address: string | null;
  percentage: number | null;
  label: string | null;
  excludedFromConcentration: boolean;
}

export interface TokenReport {
  schemaVersion: number;
  scannedAt: string;
  cached: boolean;
  dataSource: DataSource;
  isDemoData: boolean;
  usedDemoFallback: boolean;
  notes: string[];
  attribution: string;
  coingecko: {
    plan: 'pro' | 'demo';
    endpoints: string[];
    missingEndpoints: string[];
  };
  solanaVerification: {
    verified: boolean;
    source: string;
    tokenProgram?: string;
    decimals?: number;
    supply?: number;
    slot?: number;
  };
  token: {
    address: string;
    name: string | null;
    symbol: string | null;
    imageUrl: string | null;
    decimals: number | null;
    coingeckoCoinId: string | null;
    description: string | null;
    websites: string[];
    twitterHandle: string | null;
    referenceAsset: ReferenceAssetInfo | null;
  };
  market: {
    priceUsd: number | null;
    fdvUsd: number | null;
    marketCapUsd: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    priceChange24hPct: number | null;
    priceChange1hPct: number | null;
    buys24h: number;
    sells24h: number;
    sellRatio: number | null;
  };
  security: {
    isHoneypot: boolean | null;
    mintAuthority: AuthorityState;
    freezeAuthority: AuthorityState;
    mintAuthorityAddress: string | null;
    freezeAuthorityAddress: string | null;
    authoritySource: string;
    tokenProgram: string | null;
    token2022: {
      permanentDelegate: string | null;
      transferHook: string | null;
      transferFeeBps: number | null;
      defaultAccountState: string | null;
      names: string[];
    } | null;
    gtScore: number | null;
    gtScoreDetails: Record<string, number | null> | null;
    holdersCount: number | null;
    top10Pct: number | null;
    top10RawPct: number | null;
    top10Basis: string | null;
    developerHoldingPct: number | null;
    topHolders: HolderSummary[];
  };
  pools: {
    count: number;
    mainPoolAgeHours: number | null;
    oldestPoolAgeHours: number | null;
    top: PoolSummary[];
  };
  risk: RiskResult;
  scan?: {
    input: string;
    resolvedMint: string;
    source: string;
    kind: 'mint' | 'pool_or_mint';
  };
}

export interface HealthInfo {
  service: string;
  version: string;
  mode: 'live' | 'demo' | 'unconfigured';
  coingeckoConfigured: boolean;
  coingeckoPlan: 'pro' | 'demo';
  solanaRpcEnabled: boolean;
  jupiterProxyEnabled: boolean;
  jupiterFallbackBaseUrl: string;
}

export interface DemoTokenInfo {
  mint: string;
  symbol: string;
  label: string;
  expected: string;
}

export interface SiwsChallenge {
  chainId: string;
  domain: string;
  expirationTime: string;
  issuedAt: string;
  nonce: string;
  statement: string;
  uri: string;
  version: string;
}

export interface SeekerPerks {
  tier: 'STANDARD' | 'SEEKER_VIP';
  defaultSlippageBps: number;
  maxSlippageCapBps: number;
  priorityFeeMode: string;
  maxPriorityFeeLamports: number;
  strictAuthorityGuard: boolean;
  label: string;
}

export interface SeekerVerifyResult {
  walletVerified: boolean;
  isSeekerGenesisHolder: boolean;
  verificationMethod: 'token2022_sgt_group' | 'siws_only' | 'dev_allowlist';
  sgtGroupAddress: string;
  sgtMints: string[];
  sgtMemberNumbers: string[];
  rpcNote: string | null;
  tier: 'STANDARD' | 'SEEKER_VIP';
  perks: SeekerPerks;
  expiresAt: string;
  sessionToken: string;
}

export interface WalletAccountInfo {
  address: string;
  label?: string;
  authToken: string;
}

export interface JupiterQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: { swapInfo?: { label?: string; feeAmount?: string }; percent?: number; bps?: number }[];
  contextSlot?: number;
  timeTaken?: number;
  [key: string]: unknown;
}

export interface JupiterSwapResponse {
  swapTransaction: string;
  lastValidBlockHeight: number;
  prioritizationFeeLamports?: number;
  simulationError?: unknown;
}

export interface ScanHistoryItem {
  mint: string;
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
  riskScore: number;
  verdict: Verdict;
  scannedAt: string;
}

export interface ApiErrorShape {
  code: string;
  message: string;
}
