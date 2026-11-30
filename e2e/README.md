# End-to-end tests

`launchpad.e2e.mjs` drives the real UI in headless Chromium with an injected wallet and checks the result onchain:
network switch, launch with image, buy, sell, comment, watchlist, hide, graduation, pool trading, creator claim, admin fee transfer, leaderboard, mobile trade sheet and cached reload.

## Prerequisites
- The app running on `http://localhost:5173` with `VITE_LAUNCHPAD_ADDRESS` set in `.env`.
- An Arc-aware fork of Arc Testnet listening on `http://127.0.0.1:8547` (chain id 5042002, `--block-time 1`). A plain Anvil cannot execute Arc's USDC.
- Chromium for Playwright (`bunx playwright-core install chromium`). Set `CHROMIUM_PATH` if it lives elsewhere.

## Run
```
bun run e2e
```
Environment overrides: `APP_URL`, `ANVIL_URL`, `CHROMIUM_PATH`. Failure screenshots go to `e2e/.artifacts/`.

The test wallets use fresh addresses on purpose: Arc blocklists the default Hardhat/Anvil accounts.
