import { useNowSlow } from '@/hooks/useClock'
import { useT } from '@/lib/i18n'
import { Crown } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { curveProgress, marketCapOf, priceOf, type TokenInfo } from '@/lib/protocol'
import { changePercent, priceHistory, volumeSince } from '@/lib/series'
import { fmtCompactUsd, fmtPercent, fmtPrice, timeAgo } from '@/lib/format'
import { ProgressBar, TokenAvatar } from '@/components/ui'

export const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_1fr_1fr_1fr_1.2fr] items-center gap-x-4'

export function TokenRowHeader() {
  const t = useT()
  return (
    <div className={`${ROW_GRID} hidden border-b px-4 py-2 text-xs md:grid`} style={{ borderColor: 'var(--border)', color: 'var(--subtle)' }}>
      <span>{t('Token')}</span>
      <span>{t('Price')}</span>
      <span>{t('Market cap')}</span>
      <span>{t('24h volume')}</span>
      <span>{t('Curve')}</span>
    </div>
  )
}

export function TokenRow({ info, isKing }: { info: TokenInfo; isKing: boolean }) {
  const t = useT()
  const { created, tradesByToken, virtualUsdc } = useLaunchpadData()
  const now = useNowSlow()
  const d = describeToken(info, created)
  const trades = tradesByToken.get(Number(info.id))
  const change = changePercent(priceHistory(created.get(Number(info.id)), trades, virtualUsdc))
  const progress = curveProgress(info)

  return (
    <a href={`#/token/${info.id}`} className={`${ROW_GRID} px-4 py-3 transition-colors hover:bg-[var(--surface)]`} aria-label={`Open ${d.name}`}>
      <div className="flex min-w-0 items-center gap-3">
        <TokenAvatar symbol={d.symbol} image={d.image} size={40} radius={12} />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{d.name}</span>
            {isKing && <Crown className="size-3.5 shrink-0" style={{ color: 'var(--crown)' }} aria-label="King of the hill" />}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: 'var(--subtle)' }}>
            <span className="mono">${d.symbol}</span>
            <span aria-hidden>·</span>
            <span>{timeAgo(Number(info.createdAt), now)}</span>
          </div>
        </div>
      </div>

      <div className="tabular hidden text-sm md:block">{fmtPrice(priceOf(info))}</div>

      <div className="text-right md:text-left">
        <div className="tabular font-semibold">{fmtCompactUsd(marketCapOf(info))}</div>
        {change !== undefined && (
          <div className="tabular text-xs font-medium" style={{ color: change >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtPercent(change)}</div>
        )}
      </div>

      <div className="tabular hidden text-sm md:block">{fmtCompactUsd(Number(volumeSince(trades, now - 86400)) / 1e6)}</div>

      <div className="col-span-2 mt-2.5 md:col-span-1 md:mt-0">
        {info.graduated ? (
          <span className="text-xs font-medium" style={{ color: 'var(--success)' }}>{t('Graduated')}</span>
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="flex-1"><ProgressBar value={progress} tone={isKing ? 'crown' : 'accent'} /></div>
            <span className="tabular w-10 text-right text-xs" style={{ color: 'var(--muted)' }}>{progress.toFixed(0)}%</span>
          </div>
        )}
      </div>
    </a>
  )
}
