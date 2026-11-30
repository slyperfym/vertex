import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, Copy } from 'lucide-react'
import { useAccount, useReadContracts, useWriteContract } from 'wagmi'
import { useTxFlow } from '@/hooks/useTxFlow'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS } from '@/lib/protocol'
import { fmtUsdc, shortAddress } from '@/lib/format'
import { useT } from '@/lib/i18n'
import { referralPath } from '@/lib/referral'
import { getShareBase } from '@/lib/share'

/** Referral link plus claimable earnings. Referrers earn half of the protocol's base-fee cut on trades by the people they bring. */
export function ReferralCard() {
  const t = useT()
  const { address } = useAccount()
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()
  const [base, setBase] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void getShareBase().then(setBase)
  }, [])

  const reads = useReadContracts({
    allowFailure: false,
    query: { enabled: Boolean(LAUNCHPAD_ADDRESS && address), refetchInterval: 15_000 },
    contracts: LAUNCHPAD_ADDRESS && address
      ? [
          { chainId: CHAIN_ID, address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'referralFees', args: [address] },
          { chainId: CHAIN_ID, address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'referrerOf', args: [address] },
        ]
      : [],
  })
  const earned = (reads.data?.[0]) ?? 0n
  const referrer = reads.data?.[1] as string | undefined
  const link = address && base ? base + referralPath(address) : ''

  const copy = async () => {
    if (!link) return
    await navigator.clipboard.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const claim = async () => {
    const launchpad = LAUNCHPAD_ADDRESS
    if (!launchpad) return
    const receipt = await flow.run([{ label: 'Claim', send: () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'claimReferralFees' }) }])
    void reads.refetch()
    if (receipt) toast.success(t('Rewards sent to your wallet'))
  }

  return (
    <section className="card flex flex-wrap items-center justify-between gap-4 p-4" aria-label="Referral">
      <div className="min-w-0 flex-1">
        <div className="label">{t('Your referral link')}</div>
        <div className="mt-1 flex items-center gap-2">
          <span className="mono truncate text-xs" style={{ color: 'var(--muted)' }}>{link || '…'}</span>
          <button className="btn-ghost shrink-0" style={{ width: 32, minHeight: 32, padding: 0 }} onClick={() => void copy()} aria-label={copied ? 'Link copied' : 'Copy referral link'}>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          </button>
        </div>
        {referrer && referrer !== '0x0000000000000000000000000000000000000000' && (
          <div className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>{t('Referred by {address}', { address: shortAddress(referrer) })}</div>
        )}
      </div>
      <div className="flex items-end gap-3">
        <div>
          <div className="label">{t('Referral earnings')}</div>
          <div className="display tabular mt-0.5 text-xl font-bold">{fmtUsdc(earned, 4)} <span className="text-sm font-medium" style={{ color: 'var(--subtle)' }}>USDC</span></div>
        </div>
        <button className="btn-primary" style={{ minHeight: 34 }} disabled={earned === 0n || flow.busy} onClick={() => void claim()}>
          {flow.busy ? t('Claiming…') : t('Claim')}
        </button>
      </div>
    </section>
  )
}
