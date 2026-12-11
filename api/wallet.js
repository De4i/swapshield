// Vercel serverless handler: GET /api/wallet?address=<solana wallet>
import { fetchWalletTokens, isValidMint } from '../lib/swapshield.mjs';

export default async function handler(req, res) {
  const address = String(req.query?.address || '').trim();
  if (!isValidMint(address)) {
    return res.status(400).json({ error: 'Invalid wallet address. Expected a base58 Solana public key.' });
  }
  const warnings = [];
  const tokens = await fetchWalletTokens(address, warnings);
  if (tokens === null) return res.status(502).json({ error: 'Solana RPC request failed. Try again in a moment.', warnings });
  return res.status(200).json({ address, tokens, warnings });
}
