import Constants from 'expo-constants';
import { Platform } from 'react-native';

type ExtraConfig = {
  apiBaseUrl?: string;
  solanaRpcUrl?: string;
};

const extra = ((Constants.expoConfig?.extra || {}) as ExtraConfig) ?? {};

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Resolution order:
 *  1. EXPO_PUBLIC_API_BASE_URL (set in mobile/.env or EAS build env)
 *  2. app.json -> expo.extra.apiBaseUrl
 *  3. Android emulator loopback alias (10.0.2.2:3001)
 */
export const API_BASE_URL = stripTrailingSlash(
  process.env.EXPO_PUBLIC_API_BASE_URL || extra.apiBaseUrl || 'http://10.0.2.2:3001',
);

export const SOLANA_RPC_URL =
  process.env.EXPO_PUBLIC_SOLANA_RPC_URL || extra.solanaRpcUrl || 'https://api.mainnet-beta.solana.com';

export const SOLANA_CHAIN = 'solana:mainnet' as const;
export const JUPITER_LITE_BASE_URL = 'https://lite-api.jup.ag/swap/v1';

/**
 * MWA displays this identity inside Seed Vault / Phantom / Solflare authorization prompts.
 * `uri` must match SIWS_DOMAIN / SIWS_URI on the backend in production.
 */
export const APP_IDENTITY = {
  name: 'SeekerLens',
  uri: 'https://seekerlens.app',
  icon: 'favicon.ico',
} as const;

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SGT_GROUP_MINT = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';

export const INPUT_ASSETS = [
  { mint: WSOL_MINT, symbol: 'SOL', name: 'Solana', decimals: 9, presets: ['0.05', '0.1', '0.25', '0.5'] },
  { mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin', decimals: 6, presets: ['10', '25', '50', '100'] },
] as const;

export const IS_ANDROID = Platform.OS === 'android';
