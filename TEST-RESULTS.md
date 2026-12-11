# SwapShield test results

Generated from live API responses on 2026-12-11 (Asia/Jakarta). Server: `node server.mjs` on port 8787, Node v24.22.1, CoinGecko public onchain data via GeckoTerminal API (no Pro key configured during tests), Solana RPC https://api.mainnet-beta.solana.com, Jupiter lite quote API. Raw JSON responses were saved during the run and the figures below are copied from them.

## Summary

| Case | Mint | HTTP | Time | Score | Verdict |
|---|---|---|---|---|---|
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 200 | 11865 ms | 84 | Safe to swap |
| wSOL | `So11111111111111111111111111111111111111112` | 200 | 8607 ms | 100 | Safe to swap |
| BONK | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` | 200 | 10152 ms | 96 | Safe to swap |
| INVALID | `not-a-real-mint!!!` | 400 | 5 ms | - | error |
| NOTMINT | `SysvarRent111111111111111111111111111111111` | 404 | 2275 ms | - | error |
| NONEXISTENT | `kgERWXbLfq6MHcWLd86a5dpmSvM86QhQrQjL2gGPbnD` | 404 | 1062 ms | - | error |
| FRESH | `4MjXvdx4X2fi7oAcyhTj1PZuxx53mwZtJLByJ1uxpump` | 200 | 7841 ms | 33 | High risk |

## USDC: USD Coin (USDC)

- Mint: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`
- Checked at: 2026-12-11T04:26:01.077Z
- **Score: 84/100, verdict: Safe to swap** (confidence high, 0 unknown checks)
- Price: 0.999047 USD; market cap $69,571,910,252.83; FDV $8,415,379,612.04; total reserve liquidity $288,526,820.31; 24h volume $521,037,998.96; 24h change -0.01%; holders 5248202
- Top pool: SOL / USDC on orca, liquidity $14,233,407.58, market age (oldest active pool) 224.2 days (oldest: SOL / USDC, created 2026-05-01T00:00:06Z)
- Mint authority: BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG; freeze authority: 7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar
- Concentration: top-10 share 24.57% via jupiter-audit
- Sell test: routeFound=true, in=10.009539 tokens, out=0.17192022 SOL, effective price 0.997408 USD, deviation 0.164%, price impact 0.000012304531851199%, route: Whirlpool

| Check | Status | Figure | Deduction |
|---|---|---|---|
| Mint authority | warn | live: BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG | -10 |
| Freeze authority | warn | live: 7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar | -6 |
| Liquidity depth | pass | $288.53M | -0 |
| Market age (oldest pool) | pass | 224 days | -0 |
| Largest-accounts concentration | pass | top holders hold 24.6% of supply (Jupiter audit) | -0 |
| Sell route exists | pass | route via Whirlpool | -0 |
| Sell price vs market | pass | -0.16% vs market on a ~$10 sell | -0 |
| 24h volume sanity | pass | $521.04M in 24h | -0 |
| 24h price move | pass | -0.01% in 24h | -0 |

Warnings: Concentration uses the Jupiter token audit because the Solana RPC largest-accounts call was rate-limited.

## wSOL: Wrapped SOL (SOL)

- Mint: `So11111111111111111111111111111111111111112`
- Checked at: 2026-12-11T04:26:15.689Z
- **Score: 100/100, verdict: Safe to swap** (confidence high, 0 unknown checks)
- Price: 58.0711 USD; market cap $817,222,734.13; FDV $815,258,783.56; total reserve liquidity $15,664,746,971.86; 24h volume $2,078,974,302.36; 24h change -4.43%; holders 3820662
- Top pool: SOL / USDC on orca, liquidity $14,226,311.35, market age (oldest active pool) 224.2 days (oldest: SOL / USDC, created 2026-05-01T00:00:06Z)
- Mint authority: revoked; freeze authority: revoked
- Concentration: top-10 share 0.58% via jupiter-audit
- Sell test: routeFound=true, in=null tokens, out=null SOL, effective price 58.0711 USD, deviation 0.000%, price impact 0%, route: -; note: This token is wrapped SOL itself, redeemable 1:1 for native SOL, so the sell test passes by construction.

| Check | Status | Figure | Deduction |
|---|---|---|---|
| Mint authority | pass | revoked | -0 |
| Freeze authority | pass | revoked | -0 |
| Liquidity depth | pass | $15.66B | -0 |
| Market age (oldest pool) | pass | 224 days | -0 |
| Largest-accounts concentration | pass | top holders hold 0.6% of supply (Jupiter audit) | -0 |
| Sell route exists | pass | route found | -0 |
| Sell price vs market | pass | -0.00% vs market on a ~$10 sell | -0 |
| 24h volume sanity | pass | $2.08B in 24h | -0 |
| 24h price move | pass | -4.43% in 24h | -0 |

Warnings: Concentration uses the Jupiter token audit because the Solana RPC largest-accounts call was rate-limited.

## BONK: Bonk (Bonk)

- Mint: `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`
- Checked at: 2026-12-11T04:26:31.842Z
- **Score: 96/100, verdict: Safe to swap** (confidence high, 0 unknown checks)
- Price: 0.00000187242 USD; market cap $164,762,455.77; FDV $164,762,455.76; total reserve liquidity $1,304,485.85; 24h volume $417,006.58; 24h change -1.96%; holders 1021649
- Top pool: Bonk / USDC on meteora, liquidity $189,549.04, market age (oldest active pool) 1435.8 days (oldest: Bonk / USDC, created 2023-01-05T08:16:55Z)
- Mint authority: revoked; freeze authority: revoked
- Concentration: top-10 share 30.26% via jupiter-audit
- Sell test: routeFound=true, in=5340673.8517 tokens, out=0.17200852 SOL, effective price 0.00000187031 USD, deviation 0.113%, price impact 0%, route: Scorch, BisonFi

| Check | Status | Figure | Deduction |
|---|---|---|---|
| Mint authority | pass | revoked | -0 |
| Freeze authority | pass | revoked | -0 |
| Liquidity depth | pass | $1.30M | -0 |
| Market age (oldest pool) | pass | 1435 days | -0 |
| Largest-accounts concentration | pass | top holders hold 30.3% of supply (Jupiter audit) | -4 |
| Sell route exists | pass | route via Scorch, BisonFi | -0 |
| Sell price vs market | pass | -0.11% vs market on a ~$10 sell | -0 |
| 24h volume sanity | pass | $417.0K in 24h | -0 |
| 24h price move | pass | -1.96% in 24h | -0 |

Warnings: Concentration uses the Jupiter token audit because the Solana RPC largest-accounts call was rate-limited.

## FRESH: Pete Hegseth (PETEHEGSETH)

- Mint: `4MjXvdx4X2fi7oAcyhTj1PZuxx53mwZtJLByJ1uxpump`
- Checked at: 2026-12-11T04:26:49.028Z
- **Score: 33/100, verdict: High risk** (confidence high, 0 unknown checks)
- Price: 0.00000164229 USD; market cap null; FDV $1,642.29; total reserve liquidity null; 24h volume null; 24h change -13.88%; holders 1
- Top pool: PETEHEGSETH / SOL on pump-fun, liquidity $1,811.37, market age (oldest active pool) 0 days (oldest: PETEHEGSETH / SOL, created 2026-12-11T04:25:22Z)
- Mint authority: revoked; freeze authority: revoked
- Concentration: top-10 share 20.9% via jupiter-audit
- Sell test: routeFound=true, in=6089064.725381 tokens, out=0.167167426 SOL, effective price 0.00000159427 USD, deviation 2.924%, price impact 0.02538197896261714%, route: Pump.fun

| Check | Status | Figure | Deduction |
|---|---|---|---|
| Mint authority | pass | revoked | -0 |
| Freeze authority | pass | revoked | -0 |
| Liquidity depth | fail | $1.8K | -32 |
| Market age (oldest pool) | fail | 0.0 hours | -32 |
| Largest-accounts concentration | pass | top holders hold 20.9% of supply (Jupiter audit) | -0 |
| Sell route exists | pass | route via Pump.fun | -0 |
| Sell price vs market | pass | -2.92% vs market on a ~$10 sell | -3 |
| 24h volume sanity | pass | $846.26 in 24h | -0 |
| 24h price move | pass | -13.88% in 24h | -0 |

Warnings: Concentration uses the Jupiter token audit because the Solana RPC largest-accounts call was rate-limited.

## Edge cases

- **INVALID** (`not-a-real-mint!!!`): HTTP 400 in 5 ms, error: "Invalid mint address. Expected a base58 Solana public key (32-44 characters, decoding to 32 bytes)."
- **NOTMINT** (`SysvarRent111111111111111111111111111111111`): HTTP 404 in 2275 ms, error: "That account exists on Solana mainnet but is not an SPL token mint. Paste a token mint address."
- **NONEXISTENT** (`kgERWXbLfq6MHcWLd86a5dpmSvM86QhQrQjL2gGPbnD`): HTTP 404 in 1062 ms, error: "Mint account not found on Solana mainnet. Check the address and try again."

## Wallet endpoint

- Invalid address `bad!!`: HTTP 400, error "Invalid wallet address. Expected a base58 Solana public key."
- Address `BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG` (USDC mint authority account, used as a public test wallet): HTTP 200, 8 token accounts with a balance returned (top 20 by ui amount, zero balances filtered). First entries:

| Mint | UI amount | Decimals |
|---|---|---|
| `A49NCfXSLbzRoAxHbLYsVaBrQh3Mz1tp5zoZdySKA7H5` | 5379947103 | 5 |
| `CA4ppFfrVWPsBPY1BezLhY7vnY1qtjhfNPoqb56fLGtw` | 250000000 | 6 |
| `MaxEArHihenC7dXcNtuD18h2WbkWhw9GnBAxUQNaqRA` | 50000000 | 9 |
| `E4w6KCf4mkm37GWZvzQRA4QBgQMwv9s9b2QnLSnS8wM8` | 35000000 | 9 |
| `JA1SyycEdeuVxNfJyXnhP63E37MFbmUTBd2uDgavZE9L` | 30000000 | 6 |

## Endpoint behavior notes

- CoinGecko/GeckoTerminal token and pools endpoints: HTTP 200 in all runs. Pool selection applies a credibility filter (reserve capped against token total reserve, deep pools must show real trader activity); without it, manipulated wash pools claiming billions in reserve (for example GRAM/USDC at $9.8B claimed reserve with 8 unique traders) would be picked as the top pool.
- Solana RPC getAccountInfo and getTokenSupply: HTTP 200 after serialized spacing. getTokenLargestAccounts: repeatedly HTTP 429 ("Too many requests for a specific RPC call") from this test environment's egress IP, even with backoff up to 10s and across alternate public RPCs (PublicNode 403, OnFinality 429, Alchemy demo 429, Ankr 403, dRPC paid-plan error). The app therefore falls back to the Jupiter token audit topHoldersPercentage for concentration and labels the source in the report; the RPC path remains primary and works with a private RPC via SOLANA_RPC_URL or an unthrottled IP. Partial reports are not cached, so a rate-limited check can be retried immediately.
- Jupiter quote API: HTTP 200 for USDC, BONK, and the fresh pump.fun token; wrapped SOL uses the documented 1:1 redemption special case. Jupiter tokens v2 search: HTTP 200, provides holderCount and audit data.
- CoinGecko simple/price fallback supplied the USDC 24h change (-0.01%) because no USDC-base pool appears in the most active pools (pool price_change_percentage tracks the base token only).
- Fresh memecoin case: the token was picked live from GeckoTerminal new_pools at test time (a pump.fun token created minutes earlier, deepest pool about $1.8K). It scored 33, High risk, driven by failed liquidity depth and market-age checks. An earlier build scored it 85 Caution because token-level reserve/volume were null; the liquidity, market-age, and volume checks now fall back to pool-level figures.
- Response times: 8-12s per uncached check from this environment (public API latency plus RPC spacing/backoff); 60s per-mint cache for complete reports.

## Verification rerun after Vercel refactor (2026-12-11 11:47 WIB)

The engine was split into `lib/swapshield.mjs` with thin `api/check.js`, `api/wallet.js`, and `api/health.js` Vercel handlers, and everything was re-verified live:

- Local server (`node server.mjs`): `/api/health` 200, UI 200 (18,360 bytes), invalid mint 400, invalid wallet 400.
- USDC: 84/100 Safe to swap, price $1.0015, liquidity $288.3M, sell deviation -0.07%, 9 checks, high confidence.
- BONK: 96/100 Safe to swap, price $0.00000187, liquidity $1.30M, sell deviation +0.10%, 9 checks, high confidence.
- Wrapped SOL: 100/100 Safe to swap, price $58.07, liquidity $15.66B, sell deviation 0%, 9 checks, high confidence.
- Vercel handlers exercised directly with mock req/res: health 200, BONK check 200 (96, Safe to swap, 9 checks), invalid mint 400, wallet lookup 200 with 8 token accounts.
