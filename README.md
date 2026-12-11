# SwapShield

**Before you swap, check whether you can sell.**

SwapShield is a pre-swap Solana token security checker. Paste a token mint (or connect a wallet read-only and pick a token you hold) and get a transparent safety verdict, built from live data only:

- **CoinGecko onchain data** for price, liquidity, FDV, market cap, volume, and the deepest pool.
- **Solana mainnet RPC** for mint authority, freeze authority, supply, and largest-accounts concentration.
- **A real Jupiter sell test**: SwapShield requests an actual quote to sell about $10 worth of the token into SOL and measures how far the effective sell price sits from the market price. No route means the token cannot be sold right now, the classic honeypot signal.

Every check shows its actual figure and links to its source (GeckoTerminal, Solscan, Jupiter). Missing data is reported as `unknown`, never guessed. There is no transaction signing anywhere in the app.

Built during the Superteam x CoinGecko **Long Tail** hackathon (December 2026), Consumer Apps track.

**Live demo: https://swapshield-nu.vercel.app**

**Demo video (2:09): https://youtu.be/-jgy2EU6LWQ**

## Run it

Requirements: Node.js 18 or newer (uses the built-in HTTP server and global `fetch`). No dependencies, no `npm install`.

```bash
cp .env.example .env   # optional, see below
node server.mjs
```

Then open http://localhost:8787

Configuration (`.env`, see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP server port |
| `COINGECKO_API_KEY` | empty | CoinGecko Pro API key. Without it, the public GeckoTerminal API is used. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Solana RPC endpoint. Use a private RPC for higher rate limits. |

API:

- `GET /api/check?mint=<mint>` returns the full JSON report (token summary, top pool, authorities, concentration, sell test, checks, score, verdict).
- `GET /api/wallet?address=<wallet>` returns the wallet's SPL token balances (read-only, top 20 by amount).
- `GET /api/health` returns server status.

## How CoinGecko API is used

CoinGecko onchain data is the market-data backbone of every check:

- `GET /networks/solana/tokens/{mint}` provides the token name, symbol, image, decimals, `price_usd`, `fdv_usd`, `market_cap_usd`, `total_reserve_in_usd` (the liquidity-depth check), and 24h `volume_usd` (the volume-sanity check).
- `GET /networks/solana/tokens/{mint}/pools` provides the pool list. SwapShield applies a sanity filter first (a pool claiming far more reserve than the token's total reserve is a manipulated wash pool and is excluded), sorts the rest by `reserve_in_usd` to find the deepest pool, uses the oldest pool with at least $10K liquidity for the market-age check, and uses `price_change_percentage.h24` only from a pool where the token is the base token (that field tracks the base token).
- The token `price_usd` also sizes the Jupiter sell test (about $10 worth) and is the market-price reference for the sell-deviation check.
- The wrapped-SOL token price provides the SOL/USD rate used to convert the Jupiter quote back to USD.

By default these calls go to the public GeckoTerminal API (`api.geckoterminal.com/api/v2`). When `COINGECKO_API_KEY` is set, the same calls go to the CoinGecko Pro API onchain endpoints (`pro-api.coingecko.com/api/v3/onchain`) with the `x-cg-pro-api-key` header, which unlocks higher rate limits and deeper onchain data. Market data is attributed to CoinGecko in the UI footer, per the CoinGecko attribution guide.

## How Solana is used

- **Mint and freeze authority** are read from the mint account via `getAccountInfo` (jsonParsed) on Solana mainnet. A live mint authority means new supply can be minted; a live freeze authority means accounts can be frozen. Both are graded as warnings, with the detail noting that regulated issuers (for example USDC) keep these keys deliberately.
- **Concentration** uses `getTokenLargestAccounts` against `getTokenSupply`: the share of supply held by the top 10 largest accounts. The UI labels this honestly: largest accounts can include pool vaults and exchange wallets, so the figure is an upper bound on insider concentration. The public mainnet RPC heavily rate-limits `getTokenLargestAccounts` per IP; when that call cannot get through, SwapShield falls back to the Jupiter token audit `topHoldersPercentage` and labels the source in the report (the RPC path stays primary and works with a private RPC via `SOLANA_RPC_URL`).
- **Wallet connect** uses the Phantom provider (`window.solana`) read-only: connect, read the public key, then list token accounts with `getTokenAccountsByOwner` (both the classic Token program and Token-2022), filter zero balances, and let the user click a held token to check it. No transaction is ever built or signed.
- **Sellability** is tested against real Solana DEX liquidity through the Jupiter quote API (token to wrapped SOL, `slippageBps=100`).

## Architecture

```
public/index.html   Single-page UI (inline CSS/JS): mint input, example
                    tokens, verdict card, checks list, wallet connect.
lib/swapshield.mjs  The whole engine, shared by both runtimes:
                      - buildReport(): CoinGecko + RPC fetches in parallel,
                        Jupiter sell test, verdict engine
                      - fetchWalletTokens(): getTokenAccountsByOwner
                      - 60s in-memory cache per mint (public rate limits)
                      - serialized RPC queue with spacing + 429 backoff
                        (the public mainnet RPC rate-limits bursts per IP)
server.mjs          Zero-dependency Node server for local runs and any
                    Node host: static files + the three API routes.
api/check.js        Vercel serverless handlers wrapping the same lib
api/wallet.js       (api/check and api/wallet get a 60s maxDuration in
api/health.js       vercel.json because a full check takes 8-12s).
```

Deploying to Vercel: import the repo, keep the default settings (no build command, `public/` is served statically, `api/` becomes functions), and set `COINGECKO_API_KEY` and optionally `SOLANA_RPC_URL` as environment variables.

`buildReport()` runs the CoinGecko and RPC fetches in parallel, then the SOL price lookup and the Jupiter sell test, then the verdict engine. Upstream failures degrade to partial reports: the affected checks become `unknown` and the response carries a `warnings` list explaining exactly what is missing.

## Verdict rules

Score starts at 100. Each check deducts points; the verdict is **Safe to swap** at 75+, **Caution** at 50-74, **High risk** below 50. Two hard overrides: a failed sell-route check or a failed liquidity check forces **High risk** regardless of arithmetic, and three or more unknown checks cap the verdict at **Caution**.

| Check | Pass | Warn | Fail |
|---|---|---|---|
| Mint authority | revoked (0) | live (-10) | n/a |
| Freeze authority | revoked (0) | live (-6) | n/a |
| Liquidity depth (total reserve) | >= $250K (0) | $50K-$250K (-8), $10K-$50K (-18) | $1K-$10K (-32), < $1K (-45) |
| Market age (oldest pool with >= $10K liquidity) | >= 90d (0), 30-90d (-3) | 7-30d (-12), 1-7d (-22) | < 1d (-32) |
| Largest-accounts concentration (top 10 share) | < 25% (0), 25-40% (-4) | 40-55% (-12), 55-70% (-20) | >= 70% (-30) |
| Sell route (Jupiter, token -> SOL) | route found (0) | n/a | no route (-40) |
| Sell price vs market (~$10 sell) | <= 1% (0), 1-3% (-3) | 3-7% (-10), 7-15% (-20) | > 15% (-32) |
| 24h volume sanity | normal (0) | volume < $100 (-12), volume > 25x liquidity (-10) | n/a |
| 24h price move | <= 25% (0) | 25-50% (-6), > 50% (-12) | n/a |

Wrapped SOL is a special case in the sell test: it is redeemable 1:1 for native SOL, so the route check passes by construction and the report says so.

## Limitations

- The public GeckoTerminal and Solana RPC endpoints are rate-limited; the 60s cache and RPC retry logic smooth this out, and a CoinGecko Pro key plus a private RPC remove the limits.
- Concentration is measured on token accounts, not people. Pool vaults and exchange wallets inflate the figure, which is why it is labeled an upper bound.
- A $10 sell test proves sellability at small size. It does not guarantee execution at larger sizes; the deviation and price-impact figures hint at how quickly execution degrades.
- SwapShield grades swap safety, not investment quality. A liquid, sellable token can still be a bad investment.

## Screenshots

All screenshots are real renders against live mainnet data (11 December 2026), not mockups.

![SwapShield home: paste a mint, or check a token you hold](docs/01-home.png)

![BONK report: 96/100, Safe to swap, with live CoinGecko figures](docs/02-bonk-safe.png)

![A memecoin minutes after launch: 0/100, High risk. Liquidity, market age, and sell-route checks all fail](docs/04-fresh-high-risk.png)

![Read-only wallet lookup listing held tokens, click one to check it](docs/05-wallet-tokens.png)

Live end-to-end test output for USDC, wrapped SOL, BONK, a fresh pump.fun token, and error cases is in [TEST-RESULTS.md](TEST-RESULTS.md).

## License

MIT. Market data by CoinGecko. Not financial advice.
