import 'dotenv/config';
import { loadConfig, effectiveDataMode } from './src/config.js';
import { createApp } from './src/app.js';

const config = loadConfig(process.env);
const app = createApp(config);

const server = app.listen(config.port, config.host, () => {
  const mode = effectiveDataMode(config);
  console.log(`🦎 SeekerLens proxy listening on http://${config.host}:${config.port}`);
  console.log(`   Data mode: ${mode.toUpperCase()} (${mode === 'live' ? `CoinGecko ${config.coingecko.plan} plan` : 'labelled demo fixtures — set COINGECKO_API_KEY for live onchain data'})`);
  console.log(`   Solana RPC cross-check: ${config.solanaRpcEnabled ? 'enabled' : 'disabled'}`);
  console.log(`   Jupiter server relay: ${config.jupiter.proxyEnabled ? 'enabled (key server-side)' : 'disabled (client uses keyless lite-api.jup.ag)'}`);
  if (config.serveWeb) {
    console.log(`   Web companion: http://localhost:${config.port}/`);
  }
});

function shutdown(signal) {
  console.log(`\n${signal} received — shutting down SeekerLens proxy.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
