// SwapShield core: pre-swap Solana token security checker.
// Shared by server.mjs (local/Node host) and the Vercel handlers in api/.
//
// Data sources (all live, nothing fabricated):
//   - CoinGecko onchain data: public GeckoTerminal API by default,
//     CoinGecko Pro API when COINGECKO_API_KEY is set.
//   - Solana mainnet RPC: mint/freeze authority, supply, largest accounts.
//   - Jupiter quote API: real sell-route test (token -> wrapped SOL).
// No transaction signing anywhere. Read-only.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// ---------- tiny .env loader (no dependencies) ----------
function loadDotEnv() {
  const path = join(ROOT, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^["']|["']$/g, '');
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}
loadDotEnv();

const PORT = Number(process.env.PORT || 8787);
const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const CG_KEY = process.env.COINGECKO_API_KEY || '';
const WSOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

// ---------- helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function isValidMint(s) {
  if (typeof s !== 'string' || s.length < 32 || s.length > 44) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(s)) return false;
  // decode base58 and require exactly 32 bytes (a Solana public key)
  const bytes = [0];
  for (const ch of s) {
    let carry = BASE58.indexOf(ch);
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  let leadingZeros = 0;
  while (leadingZeros < s.length && s[leadingZeros] === '1') leadingZeros++;
  const numericBytes = (bytes.length === 1 && bytes[0] === 0) ? 0 : bytes.length;
  return numericBytes + leadingZeros === 32;
}

async function fetchJson(url, opts = {}, { timeoutMs = 12000, retries = 0 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* keep null */ }
      if (res.status === 429 && attempt < retries) { await sleep(600 * (attempt + 1)); continue; }
      return { status: res.status, ok: res.ok, body, raw: text.slice(0, 500) };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(600 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 0, ok: false, body: null, error: String(lastErr?.message || lastErr || 'fetch failed') };
}

// ---------- cache (60s per mint, protects public rate limits) ----------
const cache = new Map();
function cacheGet(key, ttlMs = 60000) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  return null;
}
function cacheSet(key, value) { cache.set(key, { at: Date.now(), value }); }

// ---------- CoinGecko onchain (GeckoTerminal public, or Pro with key) ----------
function cgBase() {
  return CG_KEY
    ? 'https://pro-api.coingecko.com/api/v3/onchain'
    : 'https://api.geckoterminal.com/api/v2';
}
function cgHeaders() {
  const h = { accept: 'application/json' };
  if (CG_KEY) h['x-cg-pro-api-key'] = CG_KEY;
  return h;
}

async function fetchCoinGeckoToken(mint, warnings) {
  const base = cgBase();
  const [tokRes, poolsRes] = await Promise.all([
    fetchJson(`${base}/networks/solana/tokens/${mint}`, { headers: cgHeaders() }, { retries: 1 }),
    fetchJson(`${base}/networks/solana/tokens/${mint}/pools?page=1`, { headers: cgHeaders() }, { retries: 1 }),
  ]);

  let token = null;
  if (tokRes.ok && tokRes.body?.data?.attributes) {
    const a = tokRes.body.data.attributes;
    token = {
      name: a.name ?? null,
      symbol: a.symbol ?? null,
      image: a.image_url ?? null,
      decimals: num(a.decimals),
      priceUsd: num(a.price_usd),
      fdvUsd: num(a.fdv_usd),
      marketCapUsd: num(a.market_cap_usd),
      totalReserveUsd: num(a.total_reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      coingeckoCoinId: a.coingecko_coin_id ?? null,
    };
  } else if (tokRes.status === 404) {
    warnings.push('Token not found in CoinGecko onchain data (no indexed pools). Price and liquidity checks are unknown.');
  } else {
    warnings.push(`CoinGecko token lookup failed (HTTP ${tokRes.status || 'network error'}). Price and liquidity checks may be unknown.`);
  }

  let topPool = null;
  let priceChange24hPct = null;
  if (poolsRes.ok && Array.isArray(poolsRes.body?.data) && poolsRes.body.data.length) {
    const totalReserve = token?.totalReserveUsd ?? null;
    const withReserve = poolsRes.body.data
      .map((p) => {
        const tx = p.attributes?.transactions?.h24 || {};
        return {
          p,
          reserve: num(p.attributes?.reserve_in_usd) ?? 0,
          tx24: (num(tx.buys) ?? 0) + (num(tx.sells) ?? 0),
          traders24: num(tx.unique_traders) ?? 0,
          vol24: num(p.attributes?.volume_usd?.h24) ?? 0,
        };
      })
      .filter((x) => x.reserve > 0);
    // Credibility filter. Manipulated wash pools claim billions in reserve
    // (a fake counterpart token priced at fantasy levels) while showing a
    // handful of traders. A pool is credible when its reserve does not
    // exceed the token's total reserve, and a deep pool shows real activity.
    const capOk = (x) => totalReserve === null || x.reserve <= totalReserve * 1.05 + 100000;
    const activityOk = (x) => !(x.reserve > 1000000 && (x.traders24 < 25 || x.reserve > x.vol24 * 50 + 1000000));
    let sane = withReserve.filter((x) => capOk(x) && activityOk(x));
    if (!sane.length) sane = withReserve.filter(capOk);
    if (!sane.length && withReserve.length) {
      sane = withReserve;
      warnings.push('Pool reserves look inconsistent with the token total reserve; using raw pool data with caution.');
    }
    sane.sort((a, b) => b.reserve - a.reserve);
    const poolView = (x) => {
      const pa = x.p.attributes || {};
      const createdAt = pa.pool_created_at ?? null;
      const ageDays = createdAt ? Math.max(0, (Date.now() - Date.parse(createdAt)) / 86400000) : null;
      return {
        address: pa.address ?? null,
        name: pa.name ?? null,
        dex: x.p.relationships?.dex?.data?.id ?? null,
        liquidityUsd: x.reserve,
        createdAt,
        ageDays: ageDays === null ? null : Math.round(ageDays * 10) / 10,
        volume24hUsd: num(pa.volume_usd?.h24),
        url: pa.address ? `https://www.geckoterminal.com/solana/pools/${pa.address}` : null,
        isBase: (x.p.relationships?.base_token?.data?.id || '').endsWith(mint),
        priceChange24hPct: num(pa.price_change_percentage?.h24),
      };
    };
    if (sane.length) {
      const views = sane.map(poolView);
      topPool = { ...views[0], poolsReturned: poolsRes.body.data.length };
      // Market age: oldest pool with meaningful liquidity among the most
      // active pools. A fresh rug has only young pools; an established
      // token has old ones even if a new pool is currently deepest.
      const meaningful = views.filter((v) => v.liquidityUsd >= 10000 && v.ageDays !== null);
      const oldest = meaningful.sort((a, b) => b.ageDays - a.ageDays)[0]
        || views.filter((v) => v.ageDays !== null).sort((a, b) => b.ageDays - a.ageDays)[0]
        || null;
      topPool.marketAgeDays = oldest ? oldest.ageDays : null;
      topPool.oldestPool = oldest ? { name: oldest.name, address: oldest.address, createdAt: oldest.createdAt, url: oldest.url } : null;
      // Pool price_change_percentage tracks the BASE token, so only use it
      // when our token is the base token of that pool.
      const basePool = views.find((v) => v.isBase);
      priceChange24hPct = basePool ? basePool.priceChange24hPct : null;
      if (!basePool) warnings.push('No pool with this token as base token in the most active pools, so the 24h price-move check is unknown.');
    }
  } else if (token) {
    warnings.push('CoinGecko returned no pools for this token. Pool age check is unknown.');
  }

  return { token, topPool, priceChange24hPct };
}

// Fallback 24h change from CoinGecko coin data when no base-token pool is
// available (pool price_change_percentage tracks the base token only).
async function fetchCoinGecko24hChange(coinId) {
  if (!coinId) return null;
  const cached = cacheGet(`cg24h:${coinId}`, 120000);
  if (cached !== null) return cached;
  const base = CG_KEY ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const r = await fetchJson(
    `${base}/simple/price?ids=${encodeURIComponent(coinId)}&vs_currencies=usd&include_24hr_change=true`,
    { headers: cgHeaders() }, { retries: 1 },
  );
  const change = num(r.body?.[coinId]?.usd_24h_change);
  if (change !== null) cacheSet(`cg24h:${coinId}`, change);
  return change;
}

async function fetchSolPriceUsd(warnings) {
  const cached = cacheGet('sol-price', 120000);
  if (cached) return cached;
  const base = cgBase();
  const r = await fetchJson(`${base}/networks/solana/tokens/${WSOL}`, { headers: cgHeaders() }, { retries: 1 });
  let price = num(r.body?.data?.attributes?.price_usd);
  if (!price) {
    // Fallback: derive from a Jupiter quote of 1 SOL -> USDC.
    const q = await fetchJson(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${WSOL}&outputMint=${USDC}&amount=1000000000&slippageBps=50`);
    const out = num(q.body?.outAmount);
    if (out) price = out / 1e6;
  }
  if (!price) warnings.push('Could not fetch the SOL/USD price, so the sell-test deviation could not be computed.');
  else cacheSet('sol-price', price);
  return price;
}

// ---------- Solana RPC ----------
// The public mainnet RPC rate-limits bursts per IP, so calls are serialized
// through a queue with spacing and exponential backoff on HTTP 429.
let rpcQueue = Promise.resolve();
function rpcCall(method, params, backoffs = [0, 1200, 3000, 6000, 10000]) {
  const run = async () => {
    let lastStatus = 0;
    let lastError = null;
    for (const wait of backoffs) {
      if (wait) await sleep(wait);
      const res = await fetchJson(RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      lastStatus = res.status;
      if (res.ok && res.body && !res.body.error) return { ok: true, result: res.body.result };
      if (res.body?.error) {
        lastError = res.body.error;
        const msg = String(res.body.error.message || '');
        // Rate-limit and node-behind errors are transient: keep backing off.
        if (/rate|too many|429|behind|timeout|timed out/i.test(msg)) continue;
        return { ok: false, status: res.status, error: res.body.error };
      }
      if (res.status !== 429 && res.status !== 0) return { ok: false, status: res.status };
    }
    return { ok: false, status: lastStatus, error: lastError };
  };
  const p = rpcQueue.then(run, run);
  rpcQueue = p.then(() => sleep(300), () => sleep(300));
  return p;
}

async function fetchMintOnchain(mint, warnings) {
  const acct = await rpcCall('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
  if (!acct.ok) {
    warnings.push(`Solana RPC request failed (HTTP ${acct.status || 'network error'}). Authority and concentration checks are unknown.`);
    return { found: null, isMint: false, mintAuthority: undefined, freezeAuthority: undefined, decimals: null, supplyUi: null, largest: null };
  }
  const value = acct.result?.value ?? null;
  if (!value) {
    return { found: false, isMint: false, mintAuthority: undefined, freezeAuthority: undefined, decimals: null, supplyUi: null, largest: null };
  }
  const info = value.data?.parsed?.info ?? {};
  const isMint = value.data?.parsed?.type === 'mint';
  if (!isMint) {
    return { found: true, isMint: false, mintAuthority: undefined, freezeAuthority: undefined, decimals: null, supplyUi: null, largest: null };
  }
  const supply = await rpcCall('getTokenSupply', [mint]);
  // Shorter backoff here: the Jupiter audit fallback covers concentration
  // when this heavily rate-limited call cannot get through.
  const largest = await rpcCall('getTokenLargestAccounts', [mint], [0, 1200, 3000]);
  const supplyUi = supply.ok ? num(supply.result?.value?.uiAmount) : null;
  const largestList = largest.ok && Array.isArray(largest.result?.value)
    ? largest.result.value.map((a) => ({ address: a.address, uiAmount: num(a.uiAmount) }))
    : null;
  if (!largestList) {
    const why = largest.error?.message ? ` (${largest.error.message})` : largest.status ? ` (HTTP ${largest.status})` : '';
    warnings.push(`Solana RPC did not return largest accounts${why}. Concentration check is unknown.`);
  }
  if (supplyUi === null) warnings.push('Solana RPC did not return token supply. Concentration check is unknown.');
  return {
    found: true,
    isMint,
    mintAuthority: 'mintAuthority' in info ? info.mintAuthority : undefined,
    freezeAuthority: 'freezeAuthority' in info ? info.freezeAuthority : undefined,
    decimals: num(info.decimals),
    supplyUi,
    largest: largestList,
  };
}

// ---------- Jupiter token audit (concentration fallback + holder count) ----------
// The public Solana RPC heavily rate-limits getTokenLargestAccounts per IP.
// Jupiter's token API publishes an audit with topHoldersPercentage, used as
// a labeled fallback when the RPC call is rate-limited. RPC stays primary.
async function fetchJupiterToken(mint) {
  const cached = cacheGet(`juptoken:${mint}`, 120000);
  if (cached) return cached;
  const r = await fetchJson(`https://lite-api.jup.ag/tokens/v2/search?query=${mint}`, { headers: { accept: 'application/json' } }, { retries: 1 });
  if (!r.ok || !Array.isArray(r.body)) return null;
  const t = r.body.find((x) => x.id === mint);
  if (!t) return null;
  const out = {
    holderCount: num(t.holderCount),
    dev: t.dev ?? null,
    organicScoreLabel: t.organicScoreLabel ?? null,
    audit: t.audit ? {
      topHoldersPercentage: num(t.audit.topHoldersPercentage),
      devBalancePercentage: num(t.audit.devBalancePercentage),
      mintAuthorityDisabled: t.audit.mintAuthorityDisabled ?? null,
      freezeAuthorityDisabled: t.audit.freezeAuthorityDisabled ?? null,
    } : null,
    firstPoolCreatedAt: t.firstPool?.createdAt ?? null,
  };
  cacheSet(`juptoken:${mint}`, out);
  return out;
}

// ---------- Jupiter sell test ----------
async function runSellTest(mint, decimals, marketPriceUsd, solPriceUsd, warnings) {
  const base = {
    attempted: false, routeFound: null, inAmountRaw: null, inAmountUi: null,
    outAmountSol: null, effectivePriceUsd: null, marketPriceUsd,
    deviationPct: null, priceImpactPct: null, routeLabels: [], reason: null,
  };
  if (mint === WSOL) {
    return {
      ...base, attempted: true, routeFound: true, deviationPct: 0, priceImpactPct: 0,
      effectivePriceUsd: marketPriceUsd,
      reason: 'This token is wrapped SOL itself, redeemable 1:1 for native SOL, so the sell test passes by construction.',
    };
  }
  if (!marketPriceUsd || marketPriceUsd <= 0) {
    return { ...base, reason: 'Market price unknown (no CoinGecko price), so the sell test was skipped rather than guessed.' };
  }
  if (decimals === null || decimals === undefined) {
    return { ...base, reason: 'Token decimals unknown, so the sell test amount could not be sized safely.' };
  }
  // Raw amount worth about 10 USD at the market price.
  const tokensFor10Usd = 10 / marketPriceUsd;
  const whole = BigInt(Math.floor(tokensFor10Usd));
  const frac = BigInt(Math.floor((tokensFor10Usd - Math.floor(tokensFor10Usd)) * 10 ** decimals));
  let raw = whole * (10n ** BigInt(decimals)) + frac;
  if (raw < 1n) raw = 1n;

  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${WSOL}&amount=${raw.toString()}&slippageBps=100`;
  const res = await fetchJson(url, {}, { retries: 1 });
  base.attempted = true;
  base.inAmountRaw = raw.toString();
  base.inAmountUi = Number(raw) / 10 ** decimals;

  if (!res.ok || !res.body || res.body.error || !res.body.outAmount) {
    const msg = res.body?.error || res.body?.message || `HTTP ${res.status || 'network error'}`;
    if (res.status === 400 || /no route|not tradable|could not find/i.test(String(msg))) {
      return { ...base, routeFound: false, reason: `Jupiter found no sell route to SOL (${msg}). A token you cannot sell is a classic honeypot signal.` };
    }
    warnings.push(`Jupiter quote request failed (${msg}). Sell checks are unknown.`);
    return { ...base, routeFound: null, reason: `Jupiter quote failed: ${msg}` };
  }

  const outSol = Number(res.body.outAmount) / 1e9;
  base.routeFound = true;
  base.outAmountSol = outSol;
  base.priceImpactPct = num(res.body.priceImpactPct);
  base.routeLabels = (res.body.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean);
  if (solPriceUsd && base.inAmountUi > 0) {
    base.effectivePriceUsd = (outSol * solPriceUsd) / base.inAmountUi;
    base.deviationPct = ((marketPriceUsd - base.effectivePriceUsd) / marketPriceUsd) * 100;
  } else {
    base.reason = 'Route exists, but the SOL/USD price was unavailable, so the deviation could not be computed.';
  }
  return base;
}

// ---------- verdict engine ----------
const SRC = {
  geckoToken: (mint) => ({ label: 'CoinGecko / GeckoTerminal token page', url: `https://www.geckoterminal.com/solana/tokens/${mint}` }),
  solscan: (mint) => ({ label: 'Solscan mint page', url: `https://solscan.io/token/${mint}` }),
  jupiter: (mint) => ({ label: 'Jupiter token page', url: `https://jup.ag/tokens/${mint}` }),
};

function fmtUsdShort(v) {
  if (v === null) return 'unknown';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
}

function buildChecks({ mint, token, topPool, priceChange24hPct, onchain, concentration, sellTest }) {
  const checks = [];
  const add = (id, title, status, figure, detail, source, deduction) =>
    checks.push({ id, title, status, figure, detail, source, deduction });

  // 1. Mint authority
  if (onchain.mintAuthority === undefined) {
    add('mint_authority', 'Mint authority', 'unknown', 'unknown',
      'The mint account could not be read, so mint authority status is unknown.', SRC.solscan(mint), 0);
  } else if (onchain.mintAuthority === null) {
    add('mint_authority', 'Mint authority', 'pass', 'revoked',
      'Mint authority is revoked. Nobody can mint new supply and dilute holders.', SRC.solscan(mint), 0);
  } else {
    add('mint_authority', 'Mint authority', 'warn', `live: ${onchain.mintAuthority}`,
      'Mint authority is still live, so the holder of that key can mint new supply. Regulated issuers keep this key on purpose; for unaudited tokens it is a centralization and dilution risk.', SRC.solscan(mint), 10);
  }

  // 2. Freeze authority
  if (onchain.freezeAuthority === undefined) {
    add('freeze_authority', 'Freeze authority', 'unknown', 'unknown',
      'The mint account could not be read, so freeze authority status is unknown.', SRC.solscan(mint), 0);
  } else if (onchain.freezeAuthority === null) {
    add('freeze_authority', 'Freeze authority', 'pass', 'revoked',
      'Freeze authority is revoked. Nobody can freeze token accounts and block selling.', SRC.solscan(mint), 0);
  } else {
    add('freeze_authority', 'Freeze authority', 'warn', `live: ${onchain.freezeAuthority}`,
      'Freeze authority is still live, so token accounts can be frozen. Regulated issuers keep this key for compliance; for unaudited tokens it can be abused to block sells.', SRC.solscan(mint), 6);
  }

  // 3. Liquidity depth (token total reserve, falling back to deepest pool)
  const liq = token?.totalReserveUsd ?? topPool?.liquidityUsd ?? null;
  const liqLabel = token?.totalReserveUsd !== null && token?.totalReserveUsd !== undefined
    ? 'Total reserve liquidity across indexed pools'
    : 'Deepest pool liquidity (token total reserve not published)';
  if (liq === null) {
    add('liquidity_depth', 'Liquidity depth', 'unknown', 'unknown',
      'CoinGecko has no reserve figure for this token, so liquidity depth is unknown.', SRC.geckoToken(mint), 0);
  } else if (liq >= 250000) {
    add('liquidity_depth', 'Liquidity depth', 'pass', fmtUsdShort(liq),
      `${liqLabel} is ${fmtUsdShort(liq)}, deep enough for normal swap sizes.`, SRC.geckoToken(mint), 0);
  } else if (liq >= 50000) {
    add('liquidity_depth', 'Liquidity depth', 'warn', fmtUsdShort(liq),
      `${liqLabel} is ${fmtUsdShort(liq)}. Workable, but larger swaps will move the price.`, SRC.geckoToken(mint), 8);
  } else if (liq >= 10000) {
    add('liquidity_depth', 'Liquidity depth', 'warn', fmtUsdShort(liq),
      `${liqLabel} is only ${fmtUsdShort(liq)}. Slippage will be heavy and the pool can be drained quickly.`, SRC.geckoToken(mint), 18);
  } else if (liq >= 1000) {
    add('liquidity_depth', 'Liquidity depth', 'fail', fmtUsdShort(liq),
      `${liqLabel} is only ${fmtUsdShort(liq)}. This is rug-pull territory: one seller can empty the pool.`, SRC.geckoToken(mint), 32);
  } else {
    add('liquidity_depth', 'Liquidity depth', 'fail', fmtUsdShort(liq),
      `${liqLabel} is ${fmtUsdShort(liq)}, effectively no market.`, SRC.geckoToken(mint), 45);
  }

  // 4. Market age (oldest pool with meaningful liquidity)
  const age = topPool?.marketAgeDays ?? null;
  const oldestName = topPool?.oldestPool?.name || topPool?.name || 'the oldest active pool';
  const poolSrc = topPool?.oldestPool?.url
    ? { label: 'GeckoTerminal pool page', url: topPool.oldestPool.url }
    : (topPool?.url ? { label: 'GeckoTerminal pool page', url: topPool.url } : SRC.geckoToken(mint));
  if (age === null) {
    add('pool_age', 'Market age (oldest pool)', 'unknown', 'unknown',
      'No indexed pool creation date is available, so market age is unknown.', poolSrc, 0);
  } else if (age >= 90) {
    add('pool_age', 'Market age (oldest pool)', 'pass', `${Math.floor(age)} days`,
      `A real market has existed for ${Math.floor(age)} days (oldest active pool: ${oldestName}).`, poolSrc, 0);
  } else if (age >= 30) {
    add('pool_age', 'Market age (oldest pool)', 'pass', `${Math.floor(age)} days`,
      `The oldest active pool is ${Math.floor(age)} days old, past the highest-risk launch window.`, poolSrc, 3);
  } else if (age >= 7) {
    add('pool_age', 'Market age (oldest pool)', 'warn', `${age.toFixed(1)} days`,
      `The oldest active pool is only ${age.toFixed(1)} days old. New markets carry launch-window rug risk.`, poolSrc, 12);
  } else if (age >= 1) {
    add('pool_age', 'Market age (oldest pool)', 'warn', `${age.toFixed(1)} days`,
      `The oldest active pool is ${age.toFixed(1)} days old. Most rug pulls happen in the first days.`, poolSrc, 22);
  } else {
    add('pool_age', 'Market age (oldest pool)', 'fail', `${(age * 24).toFixed(1)} hours`,
      `Every active pool is under a day old (oldest: ${(age * 24).toFixed(1)} hours). Treat as unproven.`, poolSrc, 32);
  }

  // 5. Largest-accounts concentration
  if (!concentration || concentration.top10Pct === null) {
    add('concentration', 'Largest-accounts concentration', 'unknown', 'unknown',
      'Largest token accounts or total supply could not be read, so concentration is unknown.', SRC.solscan(mint), 0);
  } else {
    const t10 = concentration.top10Pct;
    const viaJupiter = concentration.source === 'jupiter-audit';
    const figure = viaJupiter
      ? `top holders hold ${t10.toFixed(1)}% of supply (Jupiter audit)`
      : `top 10 accounts hold ${t10.toFixed(1)}% of supply`;
    const note = viaJupiter
      ? 'Figure is the Jupiter token audit topHoldersPercentage, used because the Solana RPC largest-accounts call was rate-limited.'
      : 'Largest accounts can include pool vaults and exchange wallets, so this is an upper bound on insider concentration, not a pure holder count.';
    const src = viaJupiter ? SRC.jupiter(mint) : SRC.solscan(mint);
    if (t10 < 25) add('concentration', 'Largest-accounts concentration', 'pass', figure, `Supply is broadly distributed. ${note}`, src, 0);
    else if (t10 < 40) add('concentration', 'Largest-accounts concentration', 'pass', figure, `Moderate concentration. ${note}`, src, 4);
    else if (t10 < 55) add('concentration', 'Largest-accounts concentration', 'warn', figure, `A small set of accounts controls a large share. ${note}`, src, 12);
    else if (t10 < 70) add('concentration', 'Largest-accounts concentration', 'warn', figure, `High concentration: coordinated selling by a few accounts could crash the price. ${note}`, src, 20);
    else add('concentration', 'Largest-accounts concentration', 'fail', figure, `Extreme concentration. ${note}`, src, 30);
  }

  // 6. Sell route exists
  if (sellTest.routeFound === true) {
    add('sell_route', 'Sell route exists', 'pass',
      sellTest.routeLabels.length ? `route via ${sellTest.routeLabels.join(', ')}` : 'route found',
      sellTest.reason || 'Jupiter found a live route to sell this token into SOL. The token is sellable right now.', SRC.jupiter(mint), 0);
  } else if (sellTest.routeFound === false) {
    add('sell_route', 'Sell route exists', 'fail', 'no route',
      sellTest.reason || 'Jupiter found no route to sell this token into SOL.', SRC.jupiter(mint), 40);
  } else {
    add('sell_route', 'Sell route exists', 'unknown', 'not tested',
      sellTest.reason || 'The sell test could not be run.', SRC.jupiter(mint), 0);
  }

  // 7. Sell price deviation
  const dev = sellTest.deviationPct;
  if (dev === null || dev === undefined) {
    add('sell_deviation', 'Sell price vs market', 'unknown', 'unknown',
      sellTest.reason || 'Deviation could not be computed.', SRC.jupiter(mint), 0);
  } else {
    const impact = sellTest.priceImpactPct !== null ? ` Jupiter price impact: ${sellTest.priceImpactPct}%.` : '';
    const figure = `${dev >= 0 ? '-' : '+'}${Math.abs(dev).toFixed(2)}% vs market on a ~$10 sell`;
    if (dev <= 1) add('sell_deviation', 'Sell price vs market', 'pass', figure,
      `Selling about $10 worth returns within 1% of the CoinGecko market price.${impact}`, SRC.jupiter(mint), 0);
    else if (dev <= 3) add('sell_deviation', 'Sell price vs market', 'pass', figure,
      `A ~$10 sell loses ${dev.toFixed(2)}% versus market price, normal for this liquidity.${impact}`, SRC.jupiter(mint), 3);
    else if (dev <= 7) add('sell_deviation', 'Sell price vs market', 'warn', figure,
      `A ~$10 sell already loses ${dev.toFixed(2)}% versus market price. Larger sells will do worse.${impact}`, SRC.jupiter(mint), 10);
    else if (dev <= 15) add('sell_deviation', 'Sell price vs market', 'warn', figure,
      `A ~$10 sell loses ${dev.toFixed(2)}% versus market price. Thin liquidity or a hidden sell tax is likely.${impact}`, SRC.jupiter(mint), 20);
    else add('sell_deviation', 'Sell price vs market', 'fail', figure,
      `A ~$10 sell loses ${dev.toFixed(2)}% versus market price. This looks like a sell tax or a trap pool.${impact}`, SRC.jupiter(mint), 32);
  }

  // 8. 24h volume vs liquidity sanity
  const vol = token?.volume24hUsd ?? topPool?.volume24hUsd ?? null;
  if (vol === null || liq === null || liq <= 0) {
    add('volume_sanity', '24h volume sanity', 'unknown', 'unknown',
      '24h volume or liquidity is unavailable, so trading-activity sanity is unknown.', SRC.geckoToken(mint), 0);
  } else if (vol < 100) {
    add('volume_sanity', '24h volume sanity', 'warn', `${fmtUsdShort(vol)} in 24h`,
      `Almost no trading in the last 24h (${fmtUsdShort(vol)}). The market looks dead or abandoned.`, SRC.geckoToken(mint), 12);
  } else if (vol / liq > 25) {
    add('volume_sanity', '24h volume sanity', 'warn', `volume is ${(vol / liq).toFixed(1)}x liquidity`,
      `24h volume (${fmtUsdShort(vol)}) is ${(vol / liq).toFixed(1)}x the reserve liquidity (${fmtUsdShort(liq)}), a pattern consistent with wash trading.`, SRC.geckoToken(mint), 10);
  } else {
    add('volume_sanity', '24h volume sanity', 'pass', `${fmtUsdShort(vol)} in 24h`,
      `24h volume of ${fmtUsdShort(vol)} against ${fmtUsdShort(liq)} liquidity looks like normal trading.`, SRC.geckoToken(mint), 0);
  }

  // 9. 24h price move
  if (priceChange24hPct === null) {
    add('price_move_24h', '24h price move', 'unknown', 'unknown',
      'No 24h price change is available from the top pool.', poolSrc, 0);
  } else {
    const abs = Math.abs(priceChange24hPct);
    const figure = `${priceChange24hPct >= 0 ? '+' : ''}${priceChange24hPct.toFixed(2)}% in 24h`;
    if (abs <= 25) add('price_move_24h', '24h price move', 'pass', figure,
      'The 24h move is within a normal range for a traded token.', poolSrc, 0);
    else if (abs <= 50) add('price_move_24h', '24h price move', 'warn', figure,
      'A large 24h move. Volatility this size often reverses violently.', poolSrc, 6);
    else add('price_move_24h', '24h price move', 'warn', figure,
      'An extreme 24h move. Pump-and-dump risk is elevated.', poolSrc, 12);
  }

  return checks;
}

function verdictFromChecks(checks) {
  const deduction = checks.reduce((s, c) => s + c.deduction, 0);
  const score = Math.max(0, 100 - deduction);
  const unknownCount = checks.filter((c) => c.status === 'unknown').length;
  const failIds = new Set(checks.filter((c) => c.status === 'fail').map((c) => c.id));
  let verdict;
  if (score >= 75) verdict = 'Safe to swap';
  else if (score >= 50) verdict = 'Caution';
  else verdict = 'High risk';
  // Hard overrides: unsellable or no market means high risk regardless of arithmetic.
  if (failIds.has('sell_route') || failIds.has('liquidity_depth')) verdict = 'High risk';
  if (verdict === 'Safe to swap' && unknownCount >= 3) verdict = 'Caution';
  const confidence = unknownCount === 0 ? 'high' : unknownCount <= 2 ? 'medium' : 'low';
  return { score, verdict, confidence, unknownCount };
}

// ---------- /api/check ----------
async function buildReport(mint) {
  const warnings = [];
  const [cg, onchain, solPriceUsd, jupToken] = await Promise.all([
    fetchCoinGeckoToken(mint, warnings),
    fetchMintOnchain(mint, warnings),
    fetchSolPriceUsd(warnings),
    fetchJupiterToken(mint),
  ]);
  if (onchain.found === false) {
    return { notFound: true, error: 'Mint account not found on Solana mainnet. Check the address and try again.' };
  }
  if (onchain.found === true && !onchain.isMint) {
    return { notFound: true, error: 'That account exists on Solana mainnet but is not an SPL token mint. Paste a token mint address.' };
  }

  const decimals = onchain.decimals ?? cg.token?.decimals ?? null;

  let concentration = null;
  if (onchain.largest && onchain.supplyUi && onchain.supplyUi > 0) {
    const sorted = [...onchain.largest].filter((a) => a.uiAmount !== null)
      .sort((a, b) => b.uiAmount - a.uiAmount);
    const top1 = sorted[0] ? (sorted[0].uiAmount / onchain.supplyUi) * 100 : null;
    const top10sum = sorted.slice(0, 10).reduce((s, a) => s + a.uiAmount, 0);
    concentration = {
      source: 'solana-rpc',
      top1Pct: top1 === null ? null : Math.round(top1 * 100) / 100,
      top10Pct: Math.round((top10sum / onchain.supplyUi) * 10000) / 100,
      largestAccounts: sorted.slice(0, 10).map((a) => ({
        address: a.address,
        uiAmount: a.uiAmount,
        pctOfSupply: Math.round((a.uiAmount / onchain.supplyUi) * 10000) / 100,
      })),
      note: 'Largest accounts can include pool vaults and exchange wallets; treat concentration as an upper bound.',
    };
  } else if (jupToken?.audit?.topHoldersPercentage !== null && jupToken?.audit?.topHoldersPercentage !== undefined) {
    concentration = {
      source: 'jupiter-audit',
      top1Pct: null,
      top10Pct: Math.round(jupToken.audit.topHoldersPercentage * 100) / 100,
      largestAccounts: [],
      note: 'Solana RPC largest-accounts call was rate-limited, so this uses the Jupiter token audit topHoldersPercentage instead.',
    };
    const i = warnings.findIndex((w) => w.includes('Concentration check is unknown'));
    if (i >= 0) warnings.splice(i, 1);
    warnings.push('Concentration uses the Jupiter token audit because the Solana RPC largest-accounts call was rate-limited.');
  }

  const marketPriceUsd = cg.token?.priceUsd ?? null;
  if (cg.priceChange24hPct === null && cg.token?.coingeckoCoinId) {
    cg.priceChange24hPct = await fetchCoinGecko24hChange(cg.token.coingeckoCoinId);
    if (cg.priceChange24hPct !== null) {
      const i = warnings.findIndex((w) => w.includes('24h price-move check is unknown'));
      if (i >= 0) warnings.splice(i, 1);
    }
  }
  const sellTest = await runSellTest(mint, decimals, marketPriceUsd, marketPriceUsd ? solPriceUsd : null, warnings);

  const checks = buildChecks({
    mint, token: cg.token, topPool: cg.topPool,
    priceChange24hPct: cg.priceChange24hPct, onchain, concentration, sellTest,
  });
  const { score, verdict, confidence, unknownCount } = verdictFromChecks(checks);

  return {
    mint,
    checkedAt: new Date().toISOString(),
    dataSources: {
      coingecko: CG_KEY ? 'CoinGecko Pro API (onchain)' : 'CoinGecko public onchain data via GeckoTerminal API',
      solanaRpc: RPC_URL,
      jupiter: 'Jupiter lite quote API',
    },
    token: cg.token ? {
      ...cg.token,
      decimals,
      priceChange24hPct: cg.priceChange24hPct,
      supplyUi: onchain.supplyUi,
      holderCount: jupToken?.holderCount ?? null,
    } : {
      name: null, symbol: null, image: null, decimals,
      priceUsd: null, fdvUsd: null, marketCapUsd: null,
      totalReserveUsd: null, volume24hUsd: null, coingeckoCoinId: null,
      priceChange24hPct: null, supplyUi: onchain.supplyUi,
      holderCount: jupToken?.holderCount ?? null,
    },
    jupiterAudit: jupToken?.audit ?? null,
    topPool: cg.topPool,
    authorities: {
      mintAuthority: onchain.mintAuthority === undefined ? null : onchain.mintAuthority,
      freezeAuthority: onchain.freezeAuthority === undefined ? null : onchain.freezeAuthority,
      readOk: onchain.mintAuthority !== undefined,
    },
    concentration,
    sellTest,
    checks,
    score,
    verdict,
    confidence,
    unknownChecks: unknownCount,
    warnings,
    disclaimer: 'SwapShield checks swap safety (sellability, liquidity, authorities, concentration). It is not financial advice and does not judge whether a token is a good investment.',
  };
}

// ---------- /api/wallet ----------
async function fetchWalletTokens(address, warnings) {
  const programs = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM];
  const tokens = [];
  let anyOk = false;
  for (const programId of programs) {
    const r = await rpcCall('getTokenAccountsByOwner', [address, { programId }, { encoding: 'jsonParsed' }]);
    if (!r.ok) continue;
    anyOk = true;
    const list = r.result?.value;
    if (!Array.isArray(list)) continue;
    for (const acct of list) {
      const info = acct.account?.data?.parsed?.info;
      if (!info) continue;
      const uiAmount = num(info.tokenAmount?.uiAmount);
      if (!uiAmount || uiAmount <= 0) continue;
      tokens.push({
        mint: info.mint,
        uiAmount,
        decimals: num(info.tokenAmount?.decimals),
        tokenAccount: acct.pubkey,
      });
    }
  }
  if (!anyOk) {
    warnings.push('Solana RPC request failed for both token programs.');
    return null;
  }
  tokens.sort((a, b) => b.uiAmount - a.uiAmount);
  return tokens.slice(0, 20);
}


export { buildReport, fetchWalletTokens, isValidMint, cacheGet, cacheSet };
export function runtimeConfig() {
  return { coingeckoPro: Boolean(CG_KEY), rpcUrl: RPC_URL };
}
