// Vercel serverless handler: GET /api/health
import { runtimeConfig } from '../lib/swapshield.mjs';

export default function handler(req, res) {
  const cfg = runtimeConfig();
  return res.status(200).json({ ok: true, coingecko: cfg.coingeckoPro ? 'pro' : 'public-geckoterminal', rpc: cfg.rpcUrl });
}
