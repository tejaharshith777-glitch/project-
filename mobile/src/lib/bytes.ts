import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';

/**
 * Decodes standard base64 OR base64url (MWA's signInFallback uses unpadded base64url when a wallet
 * returns an empty signed_message echo) into bytes.
 */
export function base64OrUrlToBytes(input: string): Uint8Array {
  if (typeof input !== 'string' || input.length === 0) return new Uint8Array(0);
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

/**
 * MWA 2.0 wallets return Wallet-Standard base58 addresses; legacy MWA 1.x wallets return base64.
 * Accept either, verify it is exactly 32 bytes, and return canonical base58.
 */
export function decodeMwaAddress(address: string): string {
  if (!address || typeof address !== 'string') throw new Error('Wallet returned an empty address.');
  try {
    // Fast path: already valid 32-byte base58.
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
      return new PublicKey(address).toBase58();
    }
  } catch {
    // fall through to base64 decoding
  }
  const bytes = base64OrUrlToBytes(address);
  if (bytes.length !== 32) {
    throw new Error('Wallet returned an unrecognized account address encoding.');
  }
  return new PublicKey(bytes).toBase58();
}
