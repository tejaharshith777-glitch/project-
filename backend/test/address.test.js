import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeBase58PublicKey,
  extractMintFromInput,
  isValidSolanaAddress,
  USDC_MINT,
  WSOL_MINT,
} from '../src/solanaAddress.js';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const VALID_SIG_64_BYTES =
  '5j7s8K2mN3pQ4rT6vW8xY1zA3bC5dE7fG9hJ2kL4mN6pQ8rS1tU3vW5xY7zA9bC2dE4fG6hJ8kL1mN3pQ5r';

test('validates canonical Solana 32-byte base58 public keys', () => {
  for (const addr of [BONK, USDC_MINT, WSOL_MINT, '11111111111111111111111111111111']) {
    assert.equal(isValidSolanaAddress(addr), true, addr);
    assert.equal(decodeBase58PublicKey(addr).length, 32);
  }
});

test('rejects malformed, non-base58, and wrong-length inputs', () => {
  for (const bad of [
    '',
    'not-an-address',
    '0OIl1111111111111111111111111111111111111111',
    '1'.repeat(31), // decodes to 31 zero bytes, not 32
    '1'.repeat(33), // decodes to 33 zero bytes, not 32
    `${BONK}${BONK}`,
    VALID_SIG_64_BYTES,
    null,
    undefined,
    42,
  ]) {
    assert.equal(isValidSolanaAddress(bad), false, String(bad));
  }
});

test('extracts mint from raw address and Solana Pay URI', () => {
  assert.equal(extractMintFromInput(`  ${BONK}  `).mint, BONK);
  assert.equal(extractMintFromInput(`solana:${BONK}?amount=1`).mint, BONK);
  assert.equal(extractMintFromInput('solana:So11111111111111111111111111111111111111112').mint, WSOL_MINT);
});

test('extracts mint from SeekerLens deep link and DEX swap links', () => {
  assert.equal(extractMintFromInput(`seekerlens://scan?mint=${BONK}`).mint, BONK);
  assert.equal(extractMintFromInput(`https://jup.ag/swap/SOL-${BONK}`).mint, BONK);
  assert.equal(extractMintFromInput(`https://jup.ag/swap/${BONK}-USDC`).mint, BONK);
  assert.equal(extractMintFromInput(`https://jup.ag/tokens/${BONK}`).mint, BONK);
  assert.equal(
    extractMintFromInput(`https://raydium.io/swap/?inputMint=sol&outputMint=${BONK}`).mint,
    BONK,
  );
  assert.equal(
    extractMintFromInput(`https://raydium.io/swap/?inputMint=${BONK}&outputMint=${USDC_MINT}`).mint,
    BONK,
  );
});

test('extracts mint from explorers, pump.fun, Birdeye, GeckoTerminal', () => {
  assert.equal(extractMintFromInput(`https://pump.fun/coin/${BONK}`).mint, BONK);
  assert.equal(extractMintFromInput(`https://pump.fun/${BONK}`).mint, BONK);
  assert.equal(extractMintFromInput(`https://solscan.io/token/${BONK}`).mint, BONK);
  assert.equal(extractMintFromInput(`https://birdeye.so/token/${BONK}?chain=solana`).mint, BONK);
  assert.equal(extractMintFromInput(`https://www.geckoterminal.com/solana/tokens/${BONK}`).mint, BONK);
});

test('tags Dexscreener pool links and throws descriptive error on garbage', () => {
  const pool = extractMintFromInput(`https://dexscreener.com/solana/${BONK}`);
  assert.equal(pool.kind, 'pool_or_mint');
  assert.throws(() => extractMintFromInput('https://example.com/nothing-here'), /Unrecognized Solana token input/);
  assert.throws(() => extractMintFromInput('   '), /Empty scan/);
});
