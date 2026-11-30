import { useEffect, useRef, useState } from 'react'
import { parseAbiItem, zeroAddress, type Address } from 'viem'
import { usePublicClient } from 'wagmi'
import { CHAIN_ID, DEPLOY_BLOCK } from '@/lib/protocol'

const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
// Arc's public RPC rejects wide eth_getLogs ranges (2000 blocks fails, 500 works). Start at 500 and halve on error.
const START_CHUNK = 500n
const MIN_CHUNK = 50n

export interface Holder {
  address: Address
  balance: bigint
}

/** Balances rebuilt from the token's Transfer events, followed incrementally from the deploy block. */
export function useHolders(token: Address | undefined): Holder[] {
  const client = usePublicClient({ chainId: CHAIN_ID })
  const [holders, setHolders] = useState<Holder[]>([])
  const balances = useRef<Map<Address, bigint>>(new Map())
  const cursor = useRef<bigint | null>(null)
  const seen = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!client || !token) return
    let cancelled = false
    let busy = false
    let chunk = START_CHUNK
    balances.current = new Map()
    cursor.current = null
    seen.current = new Set()

    const sync = async () => {
      if (busy) return
      busy = true
      try {
        const head: bigint = await client.getBlockNumber()
        const lookback: bigint = head > 2000n ? head - 2000n : 0n
        let position: bigint = cursor.current ?? DEPLOY_BLOCK ?? lookback
        let changed = false
        while (!cancelled && position <= head) {
          const from: bigint = position
          const to: bigint = from + chunk - 1n > head ? head : from + chunk - 1n
          const logs = await client.getLogs({ address: token, event: transfer, fromBlock: from, toBlock: to, strict: true })
          for (const log of logs) {
            const key = `${log.transactionHash}-${log.logIndex}`
            if (seen.current.has(key)) continue
            seen.current.add(key)
            const { from: src, to: dst, value } = log.args
            if (src !== zeroAddress) balances.current.set(src, (balances.current.get(src) ?? 0n) - value)
            if (dst !== zeroAddress) balances.current.set(dst, (balances.current.get(dst) ?? 0n) + value)
            changed = true
          }
          position = to + 1n
          cursor.current = position
        }
        if (changed && !cancelled) {
          setHolders(
            [...balances.current.entries()]
              .filter(([, balance]) => balance > 0n)
              .map(([address, balance]) => ({ address, balance }))
              .sort((a, b) => (a.balance === b.balance ? 0 : a.balance > b.balance ? -1 : 1)),
          )
        }
      } catch {
        // RPC error: shrink the range and retry from the same cursor on the next poll.
        if (chunk > MIN_CHUNK) chunk = chunk / 2n
      } finally {
        busy = false
      }
    }

    void sync()
    const timer = setInterval(() => void sync(), 6000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [client, token])

  return holders
}
