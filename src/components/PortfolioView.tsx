import { ReferralCard } from '@/components/ReferralCard'
import { useT } from '@/lib/i18n'
import { useMemo } from 'react'
import { ConnectKitButton } from 'connectkit'
import { erc20Abi } from 'viem'
import { useAccount, useReadContract, useReadContracts, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS, priceOf } from '@/lib/protocol'
import { fmtCompactUsd, fmtTokens, fmtUsdc } from '@/lib/format'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { useTxFlow } from '@/hooks/useTxFlow'
import { useUsdc } from '@/hooks/useUsdc'
import { TokenAvatar } from '@/components/ui'

function Metric({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="display tabular mt-0.5 text-2xl font-bold">{children}</div>
    </div>
  )
}

export function PortfolioView() {
  const t = useT()
  const { address, isConnected } = useAccount()
  const { tokens, created, trades } = useLaunchpadData()
  const { refetch: refetchUsdc } = useUsdc()
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()

  const balances = useReadContracts({
    allowFailure: false,
    query: { enabled: Boolean(address && tokens.length), refetchInterval: 6000 },
    contracts: address
      ? tokens.map((t) => ({ chainId: CHAIN_ID, address: t.token, abi: erc20Abi, functionName: 'balanceOf' as const, args: [address] as const }))
      : [],
  })
  const fees = useReadContract({
    chainId: CHAIN_ID,
    address: LAUNCHPAD_ADDRESS,
    abi: launchpadAbi,
    functionName: 'creatorFees',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && LAUNCHPAD_ADDRESS), refetchInterval: 5000 },
  })
  const rewards = fees.data ?? 0n

  // Cash flow per token from this wallet's own launchpad trades (buys spend USDC, sells return it).
  const flows = useMemo(() => {
    const map = new Map<number, { spent: number; got: number }>()
    if (!address) return map
    for (const t of trades) {
      if (t.trader.toLowerCase() !== address.toLowerCase()) continue
      const row = map.get(t.id) ?? { spent: 0, got: 0 }
      if (t.isBuy) row.spent += Number(t.usdc) / 1e6
      else row.got += Number(t.usdc) / 1e6
      map.set(t.id, row)
    }
    return map
  }, [trades, address])

  const holdings = useMemo(() => {
    const data = balances.data
    if (!data) return []
    return tokens
      .map((info, i) => {
        const balance = data[i]
        const value = (Number(balance) / 1e18) * priceOf(info)
        const flow = flows.get(Number(info.id)) ?? { spent: 0, got: 0 }
        return { info, balance, value, pnl: flow.got + value - flow.spent, spent: flow.spent }
      })
      .filter((h) => h.balance > 0n)
      .sort((a, b) => b.value - a.value)
  }, [balances.data, tokens, flows])

  const launched = address ? tokens.filter((t) => t.creator.toLowerCase() === address.toLowerCase()) : []
  const total = holdings.reduce((sum, h) => sum + h.value, 0)
  let spent = 0
  let got = 0
  for (const f of flows.values()) {
    spent += f.spent
    got += f.got
  }
  const totalPnl = got + total - spent

  const claim = async () => {
    const launchpad = LAUNCHPAD_ADDRESS
    if (!launchpad) return
    const receipt = await flow.run([
      { label: 'Claim', send: () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'claimCreatorFees' }) },
    ])
    void fees.refetch()
    refetchUsdc()
    if (receipt) toast.success(t('Rewards sent to your wallet'))
  }

  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="font-semibold">{t('Connect a wallet to see your portfolio')}</p>
        <ConnectKitButton.Custom>{({ show }) => <button className="btn-primary" onClick={show}>{t('Connect wallet')}</button>}</ConnectKitButton.Custom>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="display text-2xl font-bold">{t('Portfolio')}</h1>

      <div className="flex flex-wrap items-end gap-x-12 gap-y-4">
        <Metric label={t('Holdings')}>{fmtCompactUsd(total)}</Metric>
        <Metric label={t('PnL')}><span style={{ color: totalPnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>{totalPnl >= 0 ? '+' : '-'}{fmtCompactUsd(Math.abs(totalPnl))}</span></Metric>
        <div className="flex items-end gap-3">
          <Metric label={t('Creator rewards')}>{fmtUsdc(rewards, 2)} <span className="text-sm font-medium" style={{ color: 'var(--subtle)' }}>USDC</span></Metric>
          <button className="btn-primary" style={{ minHeight: 34 }} disabled={rewards === 0n || flow.busy} onClick={() => void claim()}>
            {flow.busy ? t('Claiming…') : t('Claim')}
          </button>
        </div>
      </div>
      <ReferralCard />
      {flow.status.phase === 'error' && !flow.status.cancelled && <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>{flow.status.message}</p>}

      <section className="card overflow-hidden" aria-label="Holdings">
        <div className="border-b px-4 py-2.5 text-sm font-medium" style={{ borderColor: 'var(--border)' }}>{t('Holdings')}</div>
        {holdings.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm" style={{ color: 'var(--subtle)' }}>{t('Nothing here yet')}</p>
        ) : (
          <ul className="divide">
            {holdings.map(({ info, balance, value, pnl, spent: cost }) => {
              const d = describeToken(info, created)
              return (
                <li key={String(info.id)}>
                  <a href={`#/token/${info.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface)]">
                    <TokenAvatar symbol={d.symbol} image={d.image} size={36} radius={11} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{d.name}</div>
                      <div className="mono text-xs" style={{ color: 'var(--subtle)' }}>${d.symbol}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular font-semibold">{fmtCompactUsd(value)}</div>
                      <div className="tabular text-xs" style={{ color: cost > 0 ? (pnl >= 0 ? 'var(--success)' : 'var(--danger)') : 'var(--subtle)' }}>
                        {cost > 0 ? `${pnl >= 0 ? '+' : '-'}${fmtCompactUsd(Math.abs(pnl))}` : fmtTokens(balance)}
                      </div>
                    </div>
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {launched.length > 0 && (
        <section className="card overflow-hidden" aria-label="Launched by you">
          <div className="border-b px-4 py-2.5 text-sm font-medium" style={{ borderColor: 'var(--border)' }}>{t('Launched by you')}</div>
          <ul className="divide">
            {launched.map((info) => {
              const d = describeToken(info, created)
              return (
                <li key={String(info.id)}>
                  <a href={`#/token/${info.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface)]">
                    <TokenAvatar symbol={d.symbol} image={d.image} size={32} radius={10} />
                    <span className="flex-1 truncate font-semibold">{d.name}</span>
                    <span className="mono text-xs" style={{ color: 'var(--subtle)' }}>${d.symbol}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
