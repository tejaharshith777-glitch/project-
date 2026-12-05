import { API_BASE_URL } from '../config';
import type {
  DemoTokenInfo,
  HealthInfo,
  SeekerVerifyResult,
  SiwsChallenge,
  TokenReport,
} from '../types';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

type Envelope<T> =
  | { success: true; data: T }
  | { success: false; error?: { code?: string; message?: string } };

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 25_000): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new ApiError('SeekerLens proxy timed out. Check your connection and try again.', 'TIMEOUT');
    }
    throw new ApiError(
      `Cannot reach SeekerLens proxy at ${API_BASE_URL}. On a physical Seeker via USB run \`adb reverse tcp:3001 tcp:3001\` and set EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:3001, or use your deployed HTTPS proxy URL.`,
      'NETWORK_UNREACHABLE',
    );
  }

  let body: Envelope<T> | null = null;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    throw new ApiError(`Proxy returned non-JSON response (HTTP ${response.status}).`, 'BAD_RESPONSE', response.status);
  }

  if (!response.ok || !body || body.success === false) {
    const errShape = body && 'error' in body ? body.error : undefined;
    throw new ApiError(
      errShape?.message || `Proxy error (HTTP ${response.status}).`,
      errShape?.code || 'HTTP_ERROR',
      response.status,
    );
  }
  return body.data;
}

export function fetchHealth(): Promise<HealthInfo> {
  return request<HealthInfo>('/api/health', {}, 8_000);
}

export function fetchDemoTokens(): Promise<DemoTokenInfo[]> {
  return request<DemoTokenInfo[]>('/api/demo-tokens', {}, 8_000);
}

export function scanInput(input: string): Promise<TokenReport> {
  return request<TokenReport>('/api/scan', {
    method: 'POST',
    body: JSON.stringify({ input }),
  });
}

export function fetchTokenReport(mint: string): Promise<TokenReport> {
  return request<TokenReport>(`/api/token/${encodeURIComponent(mint)}`);
}

export function issueSiwsChallenge(): Promise<SiwsChallenge> {
  return request<SiwsChallenge>('/api/siws/nonce', { method: 'POST' }, 10_000);
}

export interface SeekerVerifyPayload {
  address: string;
  nonce: string;
  signature: number[];
  signedMessage: number[];
}

export function verifySeekerOwnership(payload: SeekerVerifyPayload): Promise<SeekerVerifyResult> {
  return request<SeekerVerifyResult>('/api/seeker/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface SessionStatus {
  authenticated: boolean;
  address?: string;
  tier?: 'STANDARD' | 'SEEKER_VIP';
  sgtMints?: string[];
  perks?: SeekerVerifyResult['perks'];
  expiresAt?: string;
}

export function fetchSessionStatus(sessionToken: string): Promise<SessionStatus> {
  return request<SessionStatus>('/api/session', {
    headers: { authorization: `Bearer ${sessionToken}` },
  });
}
