// Solana + Mobile Wallet Adapter runtime polyfills for Hermes (must load before any Solana import).
import { install } from 'react-native-quick-crypto';
import { Buffer } from 'buffer';

install();

if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer;
}

// @solana/web3.js v1 checks process.env / process.version in a few code paths.
if (typeof globalThis.process === 'undefined') {
  globalThis.process = { env: { NODE_ENV: __DEV__ ? 'development' : 'production' }, version: 'v20.0.0' };
} else {
  globalThis.process.env = globalThis.process.env || {};
  globalThis.process.version = globalThis.process.version || 'v20.0.0';
}

// MWA SIWS message construction uses TextEncoder/TextDecoder.
if (typeof globalThis.TextEncoder === 'undefined' || typeof globalThis.TextDecoder === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('fast-text-encoding');
}
