import { useCallback, useState } from 'react'
import { useAccount, usePublicClient, useSwitchChain } from 'wagmi'
import type { Hash, TransactionReceipt } from 'viem'
import { CHAIN_ID } from '@/lib/protocol'
import { friendlyError } from '@/lib/format'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'

export interface TxStep {
  label: string
  send: () => Promise<Hash>
}

export type TxStatus =
  | { phase: 'idle' }
  | { phase: 'wallet'; label: string; step: number; total: number }
  | { phase: 'confirming'; label: string; step: number; total: number; hash: Hash }
  | { phase: 'success'; hash: Hash }
  | { phase: 'error'; message: string; cancelled: boolean }

/** Runs wallet transactions one after another, reporting only states the wallet and chain confirm. */
export function useTxFlow() {
  const { chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const client = usePublicClient({ chainId: CHAIN_ID })
  const { refetchTokens } = useLaunchpadData()
  const [status, setStatus] = useState<TxStatus>({ phase: 'idle' })

  const reset = useCallback(() => setStatus({ phase: 'idle' }), [])

  const run = useCallback(
    async (steps: TxStep[]): Promise<TransactionReceipt | null> => {
      if (!client) return null
      try {
        if (chainId !== CHAIN_ID) await switchChainAsync({ chainId: CHAIN_ID })
        let receipt: TransactionReceipt | null = null
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i]
          setStatus({ phase: 'wallet', label: step.label, step: i + 1, total: steps.length })
          const hash = await step.send()
          setStatus({ phase: 'confirming', label: step.label, step: i + 1, total: steps.length, hash })
          receipt = await client.waitForTransactionReceipt({ hash, pollingInterval: 1000 })
          if (receipt.status !== 'success') throw new Error('Transaction reverted')
          // Pull the new state and events right away instead of waiting for the next poll.
          refetchTokens()
        }
        if (receipt) setStatus({ phase: 'success', hash: receipt.transactionHash })
        return receipt
      } catch (error) {
        const message = friendlyError(error)
        setStatus({ phase: 'error', message, cancelled: message === 'Transaction cancelled.' })
        return null
      }
    },
    [client, chainId, switchChainAsync, refetchTokens],
  )

  return { status, run, reset, busy: status.phase === 'wallet' || status.phase === 'confirming' }
}
