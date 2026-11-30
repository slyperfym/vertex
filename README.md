# Vertex

A USDC token launchpad on Arc. Launch a token, trade it with USDC, and watch it graduate into a liquidity pool that is locked forever. Creators and referrers earn from every trade.

Built with [Arc Studio](https://studio.arc.io)

**Live demo (Arc Testnet):** https://euphonious-rolypoly-d6e6bb.netlify.app

| Tokens | Token page |
| --- | --- |
| ![Token list](docs/screenshots/explore.png) | ![Token page](docs/screenshots/token.png) |

## Features

- Launch a token with a name, image, description, social links, an optional creator tax and an optional first buy
- Optional dev lock: lock your first buy for 7, 30 or 90 days, shown as a badge on the token
- Trade with USDC, with slippage control and a price impact preview
- An early-buyer tax that fades out, so launches are fair
- Automatic graduation into a permanently locked pool
- Referral links that pay you a share of fees from the people you bring
- Charts with line and candle views, trades feed, top holders, and a comment thread per token
- King of the hill, trending, leaderboard, watchlist with alerts, and a portfolio with PnL and rewards
- Search with Ctrl or Cmd + K, a mobile trade sheet, and English and Bahasa Indonesia
- An About page with the fee table and contract addresses, and an Admin page with live protocol state

## Deployed contracts (Arc Testnet)

| Contract | Address |
| --- | --- |
| Launchpad | [`0x4cf57743e8dae299e85b97feb8be7b7082ce0a02`](https://explorer.testnet.arc.io/address/0x4cf57743e8dae299e85b97feb8be7b7082ce0a02) |

Source is verified on the explorer. Every launch deploys its own token contract. This is testnet software: it has not been independently audited.

## Tech stack

React, Vite, TypeScript, Tailwind CSS, wagmi, viem and ConnectKit. Solidity 0.8.28 with Foundry and OpenZeppelin. Arc with USDC.

## Development

Prerequisites: [Bun](https://bun.sh) and [Foundry](https://getfoundry.sh).

```bash
bun install
forge install foundry-rs/forge-std   # test dependency, not committed
cp .env.example .env                 # then adjust
bun run dev
```

Other commands:

```bash
bun run contracts:build   # compile the contracts
bun run contracts:test    # Foundry tests: unit, fuzz and invariant
bun run check             # lint and typecheck
bun run build             # production build for Arc Testnet
bun run e2e               # browser end-to-end suite (see e2e/README.md)
bun run build:mainnet     # mainnet build (read docs/MAINNET.md first)
```

### Environment variables

- `VITE_LAUNCHPAD_ADDRESS`: address of the deployed Launchpad. The app shows a setup screen until it is set.
- `VITE_LAUNCHPAD_DEPLOY_BLOCK`: block the Launchpad was deployed at.
- `VITE_ARC_FALLBACK_RPCS`: optional, comma-separated extra Arc RPC URLs used when the primary endpoint rate-limits.
- `VITE_WALLETCONNECT_PROJECT_ID`: optional, enables WalletConnect for visitors without a browser wallet.
- `VITE_BLOCKED_TOKEN_IDS`: optional, comma-separated launch ids to hide for all visitors.
- `VITE_NETWORK`, `VITE_MAINNET_LAUNCHPAD_ADDRESS`, `VITE_MAINNET_DEPLOY_BLOCK`, `VITE_AUDIT_URL`: mainnet build only. See `.env.mainnet.example`.
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: optional outside Arc Studio. Only used by backend services; the app itself does not need them.

All `VITE_` values are public and end up in the browser bundle. Never put secrets in them.

## Mainnet

Mainnet is prepared as code and configuration only. `docs/MAINNET.md` covers the deploy script, parameters, verification and a checklist. Get an independent audit first, and deploy and operate it yourself.
