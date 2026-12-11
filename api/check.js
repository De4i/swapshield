// Vercel serverless handler: GET /api/check?mint=<solana mint>
import { buildReport, isValidMint, cacheGet, cacheSet } from '../lib/swapshield.mjs';

export default async function handler(req, res) {
  const mint = String(req.query?.mint || '').trim();
  if (!isValidMint(mint)) {
    return res.status(400).json({ error: 'Invalid mint address. Expected a base58 Solana public key (32-44 characters, decoding to 32 bytes).' });
  }
  const cached = cacheGet(`check:${mint}`);
  if (cached) return res.status(200).json(cached);
  const report = await buildReport(mint);
  if (report.notFound) return res.status(404).json({ error: report.error });
  if (report.authorities?.readOk) cacheSet(`check:${mint}`, report);
  return res.status(200).json(report);
}
