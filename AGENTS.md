# Vertex

> Built with Arc Studio - money-powered apps in minutes

Project memory for future agents and humans.

## What This App Does

Vertex is a USDC token launchpad on Arc Testnet that combines pump.fun style bonding-curve launches with Pons style locked liquidity and creator economics.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS (Arc Dark tokens in `src/index.css`)
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry in `contracts/` (`Launchpad.sol`, `LaunchToken.sol`). Build `bun run contracts:build`.
- Chain: Arc Testnet (5042002). Quote asset: USDC ERC-20 (6 decimals), also the gas token.

## Contract design (Launchpad.sol)

- Each launch deploys a fixed 1B supply `LaunchToken`. 800M are sold on a constant-product curve with virtual reserves, 200M are reserved for the graduation pool.
- Fees: 1% base (30% protocol, 70% creator) + creator tax (0-3%, fixed at launch, 100% creator). Buys by non-creators pay a sniper tax starting at 40% and decaying linearly to 0 over 45s (100% protocol).
- Graduation (curve sells out): 2% of raised to protocol, 1% bonus to creator, rest seeds an in-contract pool. Pool tokens sized for price continuity, surplus reserve burned. Pool liquidity can never be withdrawn.
- King of the hill is computed in the frontend (`pickKing` in `src/lib/protocol.ts`), not stored onchain.
- Owner can pause creation/buys/comments, set treasury and creation fee. Renouncing ownership is disabled. Sells and fee claims always work.
- Review status: two review rounds, no open findings. Slither: only false-positive medium findings (strict equality on computed amounts, default-zero local). Tests: 59 Foundry tests pass (unit, fuzz, invariants in `contracts/test/`), and 26 fork integration checks against the deployed bytecode and real Arc USDC passed (`/home/user/fork-tests/`).

## Frontend structure

- `src/hooks/useLaunchpadData.tsx`: single provider. Reads token state with `getTokens`, syncs events (`TokenCreated`, `Trade`, `CommentPosted`) incrementally from the deploy block.
- `src/lib/protocol.ts`: chain/USDC facts from `@/onchain-facts`, contract constants, price/market cap/progress helpers.
- `src/lib/abi.ts`: generated from the Foundry artifact. Regenerate after contract changes.
- Routes use the URL hash: `#/`, `#/create`, `#/leaderboard`, `#/portfolio`, `#/admin`, `#/token/<id>`.
- `src/hooks/useLaunchpadData.ts` holds the context, types and hook; `src/components/LaunchpadProvider.tsx` is the provider. Keep them separate so editing the provider does not break context identity during HMR.
- PnL in Portfolio is cash flow from `Trade` events only (buys spend, sells return) plus current holdings value; tokens moved by plain transfers are not tracked.
- Holders are rebuilt from token `Transfer` events (`src/hooks/useHolders.ts`). Watchlist lives in localStorage. Share links go through `src/lib/share.ts`.

## Deployments

Launchpad on Arc Testnet: `0x4cf57743e8dae299e85b97feb8be7b7082ce0a02`, deployed at block 68747692 (tx `0x3349288a35d8e578c08943a70d2c7e39bde7c57bdb7eb393616711b6f5c15986`). Adds referrals and the creator lock. Owner and treasury are still the platform wallet `0x5B12Ce46C7194aD57d143bC22847224047b1Ef42`; virtualUsdc 100e6, creationFee 1e6. The earlier contract `0x8d00525610b46e9633f9de9a6dec33a8974d3f86` (block 68733079) is retired and had no tokens.

Owner and treasury are the platform deployer wallet, so owner-only admin actions are not usable from a user wallet. For a real launch, redeploy with your own wallet as owner and treasury.

Constructor args used: usdc = Arc Testnet USDC from `@/onchain-facts`, treasury = owner = deployer wallet, virtualUsdc = 100000000 (100 USDC, graduation near 293 USDC), creationFee = 1000000 (1 USDC).

## To Run

```bash
bun install
bun run dev
```

## Gotchas

- Arc's public RPC rejects `eth_getLogs` with a multi-topic (OR) filter, even for 10 blocks, and rejects ranges of 1000+ blocks. The log sync therefore uses plain address-scoped `getLogs` in 500-block chunks (halving on error) and decodes events client-side with `parseEventLogs`. Do not switch it back to `getContractEvents` without events filter changes.
- Chain events are cached in IndexedDB (`src/lib/cache.ts`), keyed by chain, launchpad address and deploy block. A redeploy changes the key, so old caches are ignored. Bump `SCHEMA` in that file if the event shapes change.
- Token images must be embedded `data:image/(png|jpeg|webp)` URIs (see `parseMetadata`). Remote image URLs are rejected on purpose.
- Routes other than Explore are lazy-loaded; `vite.config.ts` splits `viem/wagmi` and `framer-motion` into their own chunks. Do not force the wallet libraries into one chunk: it makes WalletConnect load eagerly.
- Hidden tokens and the watchlist are per-browser localStorage lists (`useHidden`, `useWatchlist`).
- Arc's public RPC rate-limits (HTTP 429) and sits behind backends at slightly different heights. The app reads through a viem `fallback` transport (primary plus `VITE_ARC_FALLBACK_RPCS`), polls logs every 5s with backoff, stays one block behind the head, and skips the backfill entirely while `tokenCount` is 0. Do not add fast pollers.
- Arc's NativeCoinControl blocklists the common Hardhat/Anvil default addresses (for example 0x7099...79C8), so a test wallet must use a fresh address.
- Browser-level testing recipe that worked: Playwright with an injected EIP-1193 wallet, Arc RPC traffic routed to a local `anvil-arc` fork (`--block-time 1`), and the account impersonated. A full launch, buy, sell, comment and explore flow passed this way.
- UI strings go through `useT()` (`src/lib/i18n.ts`); Indonesian text lives in `src/lib/id.ts`, keyed by the English source string. New user-facing text needs an entry there. Admin stays English.
- Operator moderation: `VITE_BLOCKED_TOKEN_IDS` (see `src/lib/moderation.ts`). The browser-level suite is `bun run e2e` (`e2e/`).
- Live app (Vercel, static build of the dist folder): https://arc-studio-2f7c804ad63541a0ae9a7350.vercel.app . Rebuild with `bun run build` and redeploy after any source or VITE_ env change, because env values are baked in at build time.
- Live app redeployed with the referral and lock contract (Vercel URL unchanged).
- Log backfill uses the first VITE_ARC_FALLBACK_RPCS entry (Blockdaemon) for wide 50k-block windows, then the primary RPC for the last 1,500 blocks. Clocks live in ClockProvider (1s and 10s), outside the data context, so ticks do not re-render the whole app.
- Do not import @web3icons/react: its dev prebundle is about 17 MB and made the Arc Studio preview very slow. Use UsdcIcon. Dev preview payload is about 17 MB after that (connectkit 5 MB, framer-motion 1 MB, lucide 1 MB); production is about 0.6 MB.
- Fonts are self-hosted via @fontsource packages (no Google Fonts link): the old render-blocking link left the page blank for as long as fonts.googleapis.com took to answer. Live (Netlify, public): https://euphonious-rolypoly-d6e6bb.netlify.app . The Vercel site (arc-studio-2f7c804ad63541a0ae9a7350.vercel.app) still serves the previous build because Vercel is no longer connected here.
- Demo data on the live contract (created 2026-11-06 from two throwaway wallets, creator 0x726834395886E2391A317eCdFA549358B8776e97, trader 0x761634d202a8b33ba57C900B60ab4EBE66c4be7f): five launches (VCAT, MDOG, ABULL, BWHL, SFOX) with buys, a referral buy, a sell and comments. The wallets' keys live only in the sandbox (/tmp), not in the project; do not expect to recover them.
- RPC log retention differs by node: the primary and QuickNode keep over 1.5M blocks, Blockdaemon only about 500k blocks (older ranges fail with "pruned history unavailable"). The log sync therefore starts shortly before the first launch (estimated from its timestamp), not at the deployment block, sends batched requests, and falls back to the primary RPC when Blockdaemon has pruned a range. Token names and symbols are read from the token contracts when a creation event is no longer served.
- History source: with an empty cache the app first reads the contract's full event history from the explorer indexer (Blockscout `/api/v2/addresses/<addr>/logs`, see src/lib/indexer.ts, CORS open), then follows the head over RPC. If the indexer is down it falls back to scanning RPC logs from shortly before the first launch. e2e aborts explorer API calls so the fork's own logs are used.
- A second round of demo activity (buys, a sell, two comments) was sent on 2026-11-09 so 24h volume and trending are not empty. Wallets had about 1.9 and 4.9 USDC left after it (creator, trader); refill via faucet_drip if more demo activity is needed.
- Mainnet prep (2026-11-10, code and config only, nothing deployed): src/lib/network.ts selects the network from VITE_NETWORK; mainnet uses VITE_MAINNET_LAUNCHPAD_ADDRESS / VITE_MAINNET_DEPLOY_BLOCK so it cannot read testnet values; contracts/script/DeployLaunchpad.s.sol is the deploy script (rehearsed only on a local fork); runbook in docs/MAINNET.md. Arc Studio never deploys or transacts on mainnet.
