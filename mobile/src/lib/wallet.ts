import AsyncStorage from '@react-native-async-storage/async-storage';
import { transact, type Web3MobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol-web3js';
import type { AuthorizationResult } from '@solana-mobile/mobile-wallet-adapter-protocol';
import { Connection, VersionedTransaction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { APP_IDENTITY, SOLANA_CHAIN, SOLANA_RPC_URL } from '../config';
import { base64OrUrlToBytes, decodeMwaAddress } from './bytes';
import type { WalletAccountInfo } from '../types';

const STORAGE_KEY = '@seekerlens/wallet_auth_v1';

type CodedError = Error & { code?: string | number };

export function isUserCancellation(error: unknown): boolean {
  const err = error as CodedError | null;
  if (!err) return false;
  const code = err.code;
  const msg = String(err.message || '').toLowerCase();
  if (code === 'ERROR_ASSOCIATION_CANCELLED' || code === 'ERROR_SESSION_CLOSED') return true;
  // -3 = ERROR_NOT_SIGNED (user declined signing)
  if (code === -3 || code === '-3') return true;
  if (
    (code === -1 || code === '-1' || code === 'ERROR_AUTHORIZATION_FAILED') &&
    /(cancel|declin|reject|denied|dismiss)/.test(msg)
  ) {
    return true;
  }
  return /(user (cancelled|canceled|rejected|declined)|request rejected)/.test(msg);
}

export function isNoWalletInstalled(error: unknown): boolean {
  const err = error as CodedError | null;
  return err?.code === 'ERROR_WALLET_NOT_FOUND' || /found no installed wallet/i.test(err?.message || '');
}

export function isAttestOriginMismatch(error: unknown): boolean {
  const err = error as CodedError | null;
  return err?.code === -100 || err?.code === '-100' || err?.code === 'ERROR_ATTEST_ORIGIN_ANDROID';
}

export function friendlyWalletError(error: unknown): string {
  if (isNoWalletInstalled(error)) {
    return 'No MWA-compatible wallet found. On Seeker, open Seed Vault Wallet (or install Phantom / Solflare / MWA fakewallet on an emulator).';
  }
  if (isAttestOriginMismatch(error)) {
    return 'Wallet rejected this APK signing certificate for app identity verification. Use the same release keystore registered with your dApp Store App NFT, or a matching debug build.';
  }
  const err = error as CodedError | null;
  return err?.message || 'Wallet interaction failed.';
}

export async function loadStoredWalletAuth(): Promise<WalletAccountInfo | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WalletAccountInfo;
    if (!parsed?.address || !parsed?.authToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function storeWalletAuth(info: WalletAccountInfo | null): Promise<void> {
  try {
    if (!info) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(info));
  } catch {
    // Non-fatal: session still works in memory.
  }
}

function toAccountInfo(auth: AuthorizationResult): WalletAccountInfo {
  const first = auth.accounts?.[0];
  if (!first) throw new Error('Wallet authorized zero accounts.');
  return {
    address: decodeMwaAddress(first.address),
    label: first.label || undefined,
    authToken: auth.auth_token,
  };
}

/**
 * Authorizes inside an open MWA session: silently reauthorizes a cached token when possible,
 * falling back to interactive authorize ONLY when the wallet rejects the cached token (-1).
 * MWA 3.x automatically translates chain:'solana:mainnet' -> cluster:'mainnet-beta' for legacy wallets.
 */
export async function authorizeInSession(
  wallet: Web3MobileWallet,
  cachedAuthToken?: string | null,
): Promise<AuthorizationResult> {
  if (cachedAuthToken) {
    try {
      return await wallet.reauthorize({ auth_token: cachedAuthToken, identity: APP_IDENTITY });
    } catch (err) {
      const code = (err as CodedError)?.code;
      if (code !== -1 && code !== '-1' && code !== 'ERROR_AUTHORIZATION_FAILED') {
        throw err;
      }
      // Expired/revoked cached token -> fall through to interactive authorize below.
    }
  }
  return wallet.authorize({ identity: APP_IDENTITY, chain: SOLANA_CHAIN });
}

export async function connectWalletInteractive(
  cachedAuthToken?: string | null,
): Promise<{ account: WalletAccountInfo; auth: AuthorizationResult }> {
  return transact(async (wallet) => {
    const auth = await authorizeInSession(wallet, cachedAuthToken);
    const account = toAccountInfo(auth);
    await storeWalletAuth(account);
    return { account, auth };
  });
}

export async function disconnectWalletSession(authToken: string | null): Promise<void> {
  try {
    if (authToken) {
      await transact(async (wallet) => {
        await wallet.deauthorize({ auth_token: authToken });
      });
    }
  } catch {
    // Even if no wallet app is currently reachable, local authorization must clear.
  } finally {
    await storeWalletAuth(null);
  }
}

export interface SignAndSendResult {
  signature: string;
  transport: 'wallet_sign_and_send' | 'sign_then_rpc_broadcast';
}

/**
 * Deserializes a Jupiter v0 VersionedTransaction, signs & sends via MWA when the wallet supports
 * `sign_and_send_transactions`, otherwise falls back to `sign_transactions` + RPC broadcast + confirmation.
 */
export async function signAndSendSwapTransaction(params: {
  swapTransactionBase64: string;
  authToken?: string | null;
  lastValidBlockHeight?: number;
  minContextSlot?: number;
  onAuthorized?: (account: WalletAccountInfo) => Promise<void> | void;
}): Promise<SignAndSendResult> {
  const txBytes = base64OrUrlToBytes(params.swapTransactionBase64);
  if (txBytes.length === 0) throw new Error('Empty swap transaction returned by Jupiter.');
  const transaction = VersionedTransaction.deserialize(txBytes);

  return transact(async (wallet) => {
    const auth = await authorizeInSession(wallet, params.authToken);
    const account = toAccountInfo(auth);
    if (account.authToken !== params.authToken) {
      await storeWalletAuth(account);
    }
    await params.onAuthorized?.(account);

    let supportsSignAndSend = true;
    try {
      const caps = await wallet.getCapabilities();
      // MWA 3.x normalizes v1 capabilities to supports_sign_and_send_transactions: true.
      supportsSignAndSend = caps.supports_sign_and_send_transactions !== false;
    } catch {
      supportsSignAndSend = true;
    }

    if (supportsSignAndSend) {
      try {
        const signatures = await wallet.signAndSendTransactions({
          transactions: [transaction],
          commitment: 'confirmed',
          skipPreflight: false,
          maxRetries: 3,
          ...(params.minContextSlot !== undefined ? { minContextSlot: params.minContextSlot } : {}),
        });
        // MWA 3.0.2 returns base58 strings at runtime (typed as web3.js TransactionSignature = string).
        const raw: unknown = signatures[0];
        const sig =
          typeof raw === 'string'
            ? raw
            : raw instanceof Uint8Array
              ? Buffer.from(raw).toString('base64')
              : String(raw ?? '');
        if (!sig) throw new Error('Wallet returned an empty transaction signature.');
        return { signature: sig, transport: 'wallet_sign_and_send' as const };
      } catch (err) {
        // Do not retry/broadcast if the user declined or the wallet actually submitted (-4 handling below).
        const code = (err as CodedError)?.code;
        if (isUserCancellation(err)) throw err;
        if (code === -4 || code === '-4') {
          throw new Error('Wallet could not submit the transaction to Solana (network/RPC congestion). Check your wallet activity before retrying.');
        }
        if (code !== -32601 && !/not (supported|implemented)/i.test((err as Error)?.message || '')) {
          throw err;
        }
      }
    }

    // Fallback path for sign-only wallets
    const [signed] = await wallet.signTransactions({ transactions: [transaction] });
    const connection = new Connection(SOLANA_RPC_URL, 'confirmed');
    const signature = await connection.sendRawTransaction(signed.serialize(), {
      skipPreflight: false,
      maxRetries: 3,
    });
    if (params.lastValidBlockHeight) {
      const latest = await connection.getLatestBlockhash('confirmed');
      await connection.confirmTransaction(
        {
          signature,
          blockhash: latest.blockhash,
          lastValidBlockHeight: params.lastValidBlockHeight,
        },
        'confirmed',
      );
    }
    return { signature, transport: 'sign_then_rpc_broadcast' as const };
  });
}
