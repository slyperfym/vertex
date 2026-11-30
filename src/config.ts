/**
 * wagmi configuration
 * Built with Arc Studio — https://studio.arc.io
 */

import { http, createConfig, fallback } from 'wagmi'
import { mainnet } from 'wagmi/chains'
import { ARC_CHAIN, IS_MAINNET } from './lib/network'
import { injected, walletConnect } from 'wagmi/connectors'
import { registerChain } from './tracing'
import { requireChain } from './onchain-facts'

// Arc RPC is passed explicitly, read from the generated onchain facts.
const ARC_RPC_URL = requireChain(ARC_CHAIN.id).rpcUrls[0]

// Extra public Arc endpoints for the selected network (from the Arc docs), tried in order when the primary rate-limits or errors.
// Testnet-only hosts are ignored on mainnet so a leftover testnet value can never be queried by a mainnet build.
export const FALLBACK_URLS = ((import.meta.env.VITE_ARC_FALLBACK_RPCS as string | undefined) ?? '')
  .split(',')
  .map((u) => u.trim())
  .filter((u) => u.startsWith('https://') && (!IS_MAINNET || !u.includes('testnet')))

// Optional: set VITE_WALLETCONNECT_PROJECT_ID (free at cloud.reown.com) to also offer WalletConnect, for visitors without a browser extension.
const WALLETCONNECT_PROJECT_ID = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined

// Pre-register chain RPC URLs so trace events show correct chain names immediately
registerChain(ARC_CHAIN.id, ARC_RPC_URL)

export const config = createConfig({
  chains: [ARC_CHAIN, mainnet], // mainnet needed for ENS resolution
  connectors: [injected(), ...(WALLETCONNECT_PROJECT_ID ? [walletConnect({ projectId: WALLETCONNECT_PROJECT_ID })] : [])],
  transports: {
    [ARC_CHAIN.id]: fallback([http(ARC_RPC_URL, { retryCount: 1, batch: true }), ...FALLBACK_URLS.map((u) => http(u, { retryCount: 1, batch: true }))]),
    [mainnet.id]: http(), // ENS resolution uses mainnet
  },
})
