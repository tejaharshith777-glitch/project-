import AsyncStorage from '@react-native-async-storage/async-storage';
import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol-web3js';
import { APP_IDENTITY, SOLANA_CHAIN } from '../config';
import { issueSiwsChallenge, verifySeekerOwnership } from './api';
import { base64OrUrlToBytes, decodeMwaAddress } from './bytes';
import { storeWalletAuth } from './wallet';
import type { SeekerVerifyResult, WalletAccountInfo } from '../types';

const SESSION_STORAGE_KEY = '@seekerlens/seeker_session_v1';

export interface StoredSeekerSession extends SeekerVerifyResult {
  address: string;
}

export async function loadSeekerSession(): Promise<StoredSeekerSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSeekerSession;
    if (!parsed?.sessionToken || !parsed?.expiresAt) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now() + 15_000) {
      await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveSeekerSession(session: StoredSeekerSession | null): Promise<void> {
  try {
    if (!session) await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
    else await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // non-fatal
  }
}

export type SeekerProgressStep =
  | 'issuing_challenge'
  | 'waiting_wallet_signature'
  | 'verifying_onchain_sgt';

/**
 * End-to-end Seeker Genesis Token verification:
 *  1. Fetch server-pinned SIWS challenge (single-use nonce, solana:mainnet, domain, expiry).
 *  2. Authorize + sign in ONE Mobile Wallet Adapter prompt (`sign_in_payload`).
 *  3. Submit (address, nonce, signature, signedMessage) to the proxy, which verifies Ed25519 SIWS
 *     and checks Token-2022 TokenGroupMember + MetadataPointer against the SGT group mint via
 *     `@solana-mobile/skr-genesis-token` on Solana mainnet RPC. Entitlement is NEVER decided client-side.
 */
export async function verifySeekerGenesisToken(params: {
  knownAccount?: WalletAccountInfo | null;
  onProgress?: (step: SeekerProgressStep) => void;
}): Promise<{ session: StoredSeekerSession; account: WalletAccountInfo }> {
  const { knownAccount, onProgress } = params;
  onProgress?.('issuing_challenge');
  const challenge = await issueSiwsChallenge();

  onProgress?.('waiting_wallet_signature');
  const { account, signedMessageB64, signatureB64 } = await transact(async (wallet) => {
    const signInPayload = {
      domain: challenge.domain,
      statement: challenge.statement,
      uri: challenge.uri,
      version: challenge.version,
      chainId: challenge.chainId,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
      expirationTime: challenge.expirationTime,
      ...(knownAccount?.address ? { address: knownAccount.address } : {}),
    };

    // Single MWA prompt: authorize (optionally with cached auth_token) + sign_in_payload together.
    // MWA 3.x falls back to sign_messages automatically for wallets without native solana:signInWithSolana.
    let auth;
    if (knownAccount?.authToken) {
      try {
        auth = await wallet.authorize({
          identity: APP_IDENTITY,
          chain: SOLANA_CHAIN,
          auth_token: knownAccount.authToken,
          sign_in_payload: signInPayload,
        });
      } catch (err) {
        const code = (err as { code?: string | number })?.code;
        if (code !== -1 && code !== '-1' && code !== 'ERROR_AUTHORIZATION_FAILED') throw err;
        // Cached token expired/revoked -> interactive authorize once.
        auth = await wallet.authorize({
          identity: APP_IDENTITY,
          chain: SOLANA_CHAIN,
          sign_in_payload: signInPayload,
        });
      }
    } else {
      auth = await wallet.authorize({
        identity: APP_IDENTITY,
        chain: SOLANA_CHAIN,
        sign_in_payload: signInPayload,
      });
    }

    const acct = auth.accounts?.[0];
    if (!acct) throw new Error('Wallet authorized zero accounts.');
    const resolvedAccount: WalletAccountInfo = {
      address: decodeMwaAddress(acct.address),
      label: acct.label || undefined,
      authToken: auth.auth_token,
    };
    await storeWalletAuth(resolvedAccount);

    const si = auth.sign_in_result;
    if (!si?.signature || !si?.signed_message) {
      throw new Error('Wallet did not return a Sign-In with Solana signature. Update Seed Vault / your wallet app.');
    }
    return {
      account: resolvedAccount,
      signedMessageB64: si.signed_message,
      signatureB64: si.signature,
    };
  });

  onProgress?.('verifying_onchain_sgt');
  const signedMessageBytes = base64OrUrlToBytes(signedMessageB64);
  const signatureBytes = base64OrUrlToBytes(signatureB64);

  const result = await verifySeekerOwnership({
    address: account.address,
    nonce: challenge.nonce,
    signature: Array.from(signatureBytes),
    signedMessage: Array.from(signedMessageBytes),
  });

  const session: StoredSeekerSession = { ...result, address: account.address };
  await saveSeekerSession(session);
  return { session, account };
}
