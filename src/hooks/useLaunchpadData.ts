import { createContext, useContext } from 'react'
import type { Address, Hash } from 'viem'
import type { TokenMetadata } from '@/lib/format'
import type { TokenInfo } from '@/lib/protocol'

export interface CreatedEvent {
  id: number
  token: Address
  creator: Address
  name: string
  symbol: string
  meta: TokenMetadata
  creatorTaxBps: number
  ts: number
}

export interface TradeEvent {
  key: string
  id: number
  trader: Address
  isBuy: boolean
  usdc: bigint
  tokens: bigint
  fee: bigint
  u: bigint
  v: bigint
  graduated: boolean
  ts: number
  txHash: Hash
}

export interface CommentEvent {
  key: string
  id: number
  author: Address
  text: string
  ts: number
}

export interface LaunchpadData {
  deployed: boolean
  /** Tokens shown in lists (operator-blocked ones removed). */
  tokens: TokenInfo[]
  /** Every token including operator-blocked ones; only for direct links. */
  allTokens: TokenInfo[]
  tokensLoading: boolean
  created: ReadonlyMap<number, CreatedEvent>
  trades: TradeEvent[]
  tradesByToken: ReadonlyMap<number, TradeEvent[]>
  comments: CommentEvent[]
  syncing: boolean
  syncError: boolean
  /** Latest chain head seen by the log sync, shared so no other component has to poll for it. */
  head: bigint | undefined
  virtualUsdc: bigint | undefined
  creationFee: bigint | undefined
  king: TokenInfo | undefined
  refetchTokens: () => void
}

export const LaunchpadContext = createContext<LaunchpadData | null>(null)

export function useLaunchpadData(): LaunchpadData {
  const value = useContext(LaunchpadContext)
  if (!value) throw new Error('useLaunchpadData must be used inside LaunchpadDataProvider')
  return value
}
