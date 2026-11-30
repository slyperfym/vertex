import { erc20Abi, type Address } from 'viem'
import { useAccount, useReadContract } from 'wagmi'
import { CHAIN_ID, USDC_ADDRESS } from '@/lib/protocol'

/** USDC ERC-20 balance (6 decimals) and allowance for a spender. This is the single USDC view on Arc. */
export function useUsdc(spender?: Address) {
  const { address } = useAccount()
  const balance = useReadContract({
    chainId: CHAIN_ID,
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address), refetchInterval: 10000 },
  })
  const allowance = useReadContract({
    chainId: CHAIN_ID,
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address && spender ? [address, spender] : undefined,
    query: { enabled: Boolean(address && spender), refetchInterval: 10000 },
  })
  return {
    balance: balance.data,
    allowance: allowance.data,
    refetch: () => {
      void balance.refetch()
      void allowance.refetch()
    },
  }
}
