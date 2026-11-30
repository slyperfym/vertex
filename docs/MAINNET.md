# Vertex on Arc mainnet: runbook

Real funds and irreversible transactions are involved. This runbook only prepares code and configuration.
You deploy, sign, fund and operate everything on mainnet yourself, outside Arc Studio, from wallets you control.
Read the contracts, run the tests, and get an independent professional audit before any mainnet step.

## Network facts (from the Arc Studio registry)

| Item | Value |
|---|---|
| Network | Arc, chain id 5042 |
| RPC | https://rpc.mainnet.arc.io |
| Explorer | https://explorer.arc.io |
| USDC | 0x3600000000000000000000000000000000000000 (6 decimals; also the gas token, 18 decimals natively) |

Check these against https://docs.arc.io before you rely on them.

## 1. Before you deploy

- [ ] Independent audit of `contracts/Launchpad.sol` and `contracts/LaunchToken.sol`, with findings fixed and the report published.
- [ ] Owner and treasury are multisig addresses, not single keys. Ownership is two-step (`transferOwnership` then `acceptOwnership`), and `renounceOwnership` is disabled.
- [ ] Parameters decided (see below).
- [ ] `bun run contracts:test` passes (102 tests at the time of writing).
- [ ] Legal and compliance review for a token launch platform in the jurisdictions you serve.
- [ ] A rehearsal on Arc Testnet with the exact same script and parameters.

### Parameters you must choose

| Variable | Meaning |
|---|---|
| `VIRTUAL_USDC` | Curve virtual reserve, in USDC base units (10e6 to 1,000,000e6). Start market cap is about 0.93 x this value. A curve sells out after raising about 2.93 x this value, which is the graduation target. The testnet uses 100e6 (about 293 USDC raised). |
| `CREATION_FEE` | Fee to launch a token, base units, at most 100e6. Collected into protocol fees. |
| `OWNER` | Admin: pause, set treasury, set creation fee. Cannot touch curve or pool funds. |
| `TREASURY` | Receives `withdrawProtocolFees()`. |

Fixed in the contract, not parameters: 1% trading fee (70% creator, 30% protocol), creator tax 0 to 3%, sniper tax 40% fading to 0 over 45 seconds, referral share of 50% of the protocol's base-fee cut, graduation fee 2% protocol plus 1% creator bonus, 1B supply with 800M on the curve and 200M reserved for the pool.

## 2. Deploy (you run this)

```bash
export PRIVATE_KEY=...   # or use a keystore / hardware wallet with --account / --ledger
export EXPECTED_CHAIN_ID=5042
export USDC=0x3600000000000000000000000000000000000000
export OWNER=0x...        # multisig
export TREASURY=0x...     # multisig
export VIRTUAL_USDC=...   # your choice
export CREATION_FEE=...   # your choice

forge script contracts/script/DeployLaunchpad.s.sol:DeployLaunchpad \
  --rpc-url https://rpc.mainnet.arc.io \
  --private-key $PRIVATE_KEY \
  --broadcast
```

The script refuses to run on the wrong chain id, checks that USDC has code, and prints every parameter before broadcasting.
Rehearse it first against Arc Testnet (chain id 5042002, RPC from the registry) with `EXPECTED_CHAIN_ID=5042002`.
Note the printed contract address and block number.

## 3. Verify on the explorer

```bash
ARGS=$(cast abi-encode "constructor(address,address,address,uint256,uint256)" \
  $USDC $TREASURY $OWNER $VIRTUAL_USDC $CREATION_FEE)

forge verify-contract <LAUNCHPAD_ADDRESS> contracts/Launchpad.sol:Launchpad \
  --chain-id 5042 --verifier blockscout --verifier-url https://explorer.arc.io/api/ \
  --constructor-args $ARGS --compiler-version 0.8.28 --num-of-optimizations 200 \
  --evm-version cancun --watch
```

This is the same procedure that verified the testnet contract. Confirm that the mainnet explorer accepts it.
Token contracts are created by the Launchpad; the explorer matches them by bytecode once one is verified.

## 4. Check the deployment

Read these from the explorer or with `cast call` and compare to your intent: `owner()`, `treasury()`, `usdc()`,
`virtualUsdc()`, `creationFee()`, `paused()` (must be false). Then launch one small token from a throwaway wallet,
buy and sell a tiny amount, and confirm fees accrue as expected before telling anyone about it.

## 5. Build and publish the app

```bash
cp .env.mainnet.example .env.mainnet
# fill VITE_MAINNET_LAUNCHPAD_ADDRESS, VITE_MAINNET_DEPLOY_BLOCK, and VITE_AUDIT_URL once you have a report
bun run build:mainnet        # outputs dist-mainnet/
```

Mainnet and testnet use separate variables (`VITE_MAINNET_*` versus `VITE_LAUNCHPAD_*`), so a mainnet build can never
read the testnet contract. A mainnet build without an address shows a "not connected" screen instead of guessing.
Every page of a mainnet build shows a banner that transactions use real USDC, plus a link to the audit report when
`VITE_AUDIT_URL` is set (otherwise it says the contracts are not independently audited).
Host `dist-mainnet/` on a domain you own, separate from the testnet site.

## 6. Operating it

- Pause (`pause()`) stops launches, buys and comments. Sells, claims and unlocks keep working. Keep the pause key on the multisig.
- `withdrawProtocolFees()` can be called by anyone and always pays the treasury.
- Rotate ownership with `transferOwnership(newOwner)`, then `acceptOwnership()` from the new owner.
- Monitor `accountedUsdc()` against the contract's USDC balance. The balance must never be lower.

## Known limits

- The pool after graduation lives inside the Launchpad. Tokens do not appear on external DEXes.
- History in the app comes from the explorer indexer, with RPC log scans as a fallback. Public RPCs prune old logs.
- Contract changes mean a new deployment and a new address. Nothing here is upgradeable.
