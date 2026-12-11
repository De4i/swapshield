// SwapShield local/Node-host server: static frontend + JSON API.
// Start: node server.mjs   (PORT env, default 8787)
// On Vercel, the same core runs through api/check.js and api/wallet.js.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, fetchWalletTokens, isValidMint, cacheGet, cacheSet, runtimeConfig } from './lib/swapshield.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8787);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api/check') {
      const mint = (url.searchParams.get('mint') || '').trim();
      if (!isValidMint(mint)) {
        return sendJson(res, 400, { error: 'Invalid mint address. Expected a base58 Solana public key (32-44 characters, decoding to 32 bytes).' });
      }
      const cached = cacheGet(`check:${mint}`);
      if (cached) return sendJson(res, 200, cached);
      const report = await buildReport(mint);
      if (report.notFound) return sendJson(res, 404, { error: report.error });
      if (report.authorities?.readOk) cacheSet(`check:${mint}`, report);
      return sendJson(res, 200, report);
    }

    if (url.pathname === '/api/wallet') {
      const address = (url.searchParams.get('address') || '').trim();
      if (!isValidMint(address)) {
        return sendJson(res, 400, { error: 'Invalid wallet address. Expected a base58 Solana public key.' });
      }
      const warnings = [];
      const tokens = await fetchWalletTokens(address, warnings);
      if (tokens === null) return sendJson(res, 502, { error: 'Solana RPC request failed. Try again in a moment.', warnings });
      return sendJson(res, 200, { address, tokens, warnings });
    }

    if (url.pathname === '/api/health') {
      const cfg = runtimeConfig();
      return sendJson(res, 200, { ok: true, coingecko: cfg.coingeckoPro ? 'pro' : 'public-geckoterminal', rpc: cfg.rpcUrl });
    }

    let rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    rel = normalize(rel).replace(/^(\.\.[/\\])+/, '');
    const filePath = join(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
    const data = await readFile(filePath);
    res.writeHead(200, { 'content-type': MIME[extname(filePath)] || 'application/octet-stream' });
    return res.end(data);
  } catch (err) {
    if (err?.code === 'ENOENT') { res.writeHead(404); return res.end('Not found'); }
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
});

server.listen(PORT, () => {
  const cfg = runtimeConfig();
  console.log(`SwapShield listening on http://localhost:${PORT}`);
  console.log(`CoinGecko mode: ${cfg.coingeckoPro ? 'Pro API (key set)' : 'public GeckoTerminal API'}`);
  console.log(`Solana RPC: ${cfg.rpcUrl}`);
});
