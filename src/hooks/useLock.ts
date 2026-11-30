import { useReadContract } from 'wagmi'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS } from '@/lib/protocol'

export interface LockState {
  amount: bigint
  unlockTime: number
  released: boolean
  /** True while tokens are still held by the launchpad for the creator. */
  active: boolean
  refetch: () => void
}

/** Creator lock of a launch's initial buy, read from the contract. */
export function useLock(id: bigint): LockState {
  const { data, refetch } = useReadContract({
    chainId: CHAIN_ID,
    address: LAUNCHPAD_ADDRESS,
    abi: launchpadAbi,
    functionName: 'lockOf',
    args: [id],
    query: { enabled: Boolean(LAUNCHPAD_ADDRESS), refetchInterval: 20_000 },
  })
  const amount = data?.[0] ?? 0n
  const released = data?.[2] ?? false
  return { amount, unlockTime: Number(data?.[1] ?? 0n), released, active: amount > 0n && !released, refetch: () => void refetch() }
}
