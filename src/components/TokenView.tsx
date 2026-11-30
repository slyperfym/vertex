import { useNowSlow } from '@/hooks/useClock'
import { useT } from '@/lib/i18n'
import { useState } from 'react'
import { ArrowLeft, Crown, ExternalLink, Lock } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { marketCapOf, priceOf } from '@/lib/protocol'
import { changePercent, priceHistory, volumeSince } from '@/lib/series'
import { fmtCompactUsd, fmtPercent, fmtPrice, fmtUsdc } from '@/lib/format'
import { Badge, SkeletonRow, TokenAvatar } from '@/components/ui'
import { PriceChart } from '@/components/PriceChart'
import { TradePanel } from '@/components/TradePanel'
import { TradesTable } from '@/components/TradesTable'
import { Thread } from '@/components/Thread'
import { HoldersCard } from '@/components/HoldersCard'
import { DetailsPanel } from '@/components/DetailsPanel'
import { TradeSheet } from '@/components/TradeSheet'
import { HideButton, ShareButton, WatchButton } from '@/components/TokenActions'
import { isBlocked } from '@/lib/moderation'
import { useLock } from '@/hooks/useLock'
import { useHidden } from '@/hooks/useHidden'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useWatchlist } from '@/hooks/useWatchlist'

type Tab = 'trades' | 'thread' | 'holders'

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="display tabular mt-0.5 text-xl font-bold" style={tone ? { color: tone === 'up' ? 'var(--success)' : 'var(--danger)' } : undefined}>{value}</div>
    </div>
  )
}

export function TokenView({ id }: { id: number }) {
  const t = useT()
  const { tokens, tokensLoading, created, tradesByToken, comments, virtualUsdc, king } = useLaunchpadData()
  const now = useNowSlow()
  const [tab, setTab] = useState<Tab>('trades')
  const watchlist = useWatchlist()
  const hidden = useHidden()
  const desktop = useMediaQuery('(min-width: 1024px)')
  const [sheetOpen, setSheetOpen] = useState(false)
  const info = tokens.find((t) => Number(t.id) === id)
  const lock = useLock(info?.id ?? 0n)

  if (!info) {
    return tokensLoading ? (
      <div className="card divide"><SkeletonRow /><SkeletonRow /></div>
    ) : (
      <div className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="font-semibold">{isBlocked(id) ? t('This token was removed from Vertex') : t('Token #{id} does not exist', { id })}</p>
        <a href="#/" className="btn-primary">{t('Back to tokens')}</a>
      </div>
    )
  }

  const display = describeToken(info, created)
  const event = created.get(id)
  const trades = tradesByToken.get(id) ?? []
  const history = priceHistory(event, trades, virtualUsdc)
  const change = changePercent(history)
  const links = [
    { label: 'X', href: display.meta.twitter },
    { label: 'Telegram', href: display.meta.telegram },
    { label: 'Website', href: display.meta.website },
  ].filter((l): l is { label: string; href: string } => Boolean(l.href))
  const commentCount = comments.filter((c) => c.id === id).length

  const tabs: { id: Tab; label: string }[] = [
    { id: 'trades', label: `${t('Trades')}${trades.length ? ` ${trades.length}` : ''}` },
    { id: 'thread', label: `${t('Thread')}${commentCount ? ` ${commentCount}` : ''}` },
    { id: 'holders', label: t('Holders') },
  ]

  return (
    <div className="flex flex-col gap-5">
      <a href="#/" className="inline-flex w-fit items-center gap-1.5 text-sm hover:text-[var(--ink)]" style={{ color: 'var(--subtle)' }}>
        <ArrowLeft className="size-4" aria-hidden /> {t('Tokens')}
      </a>

      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <TokenAvatar symbol={display.symbol} image={display.image} size={48} radius={14} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="display truncate text-2xl font-bold">{display.name}</h1>
              <span className="mono text-sm" style={{ color: 'var(--subtle)' }}>${display.symbol}</span>
              {king?.id === info.id && <Badge tone="crown"><Crown className="size-3" aria-hidden /> King</Badge>}
              {info.graduated && <Badge tone="success">{t('Graduated')}</Badge>}
              {lock.active && <Badge tone="success"><Lock className="size-3" aria-hidden /> {t('Dev locked')}</Badge>}
            </div>
            {display.description && <p className="mt-0.5 line-clamp-1 text-sm" style={{ color: 'var(--muted)' }}>{display.description}</p>}
          </div>
          <div className="flex items-center">
            {links.map((l) => (
              <a key={l.label} className="btn-ghost" href={l.href} target="_blank" rel="noopener noreferrer nofollow">
                {l.label} <ExternalLink className="size-3" aria-hidden />
              </a>
            ))}
            <WatchButton active={watchlist.has(id)} onToggle={() => watchlist.toggle(id)} />
            <ShareButton id={id} />
            <HideButton onHide={() => { hidden.toggle(id); window.location.hash = '#/' }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Metric label={t('Price')} value={fmtPrice(priceOf(info))} />
          <Metric label={t('Market cap')} value={fmtCompactUsd(marketCapOf(info))} />
          <Metric label={t('24h volume')} value={`${fmtUsdc(volumeSince(trades, now - 86400), 0)} USDC`} />
          <Metric label={t('Since launch')} value={change === undefined ? '-' : fmtPercent(change)} tone={change === undefined ? undefined : change >= 0 ? 'up' : 'down'} />
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="card p-4" aria-label="Price chart"><PriceChart points={history} /></section>
          <section className="card" aria-label="Activity">
            <div className="flex border-b px-4" style={{ borderColor: 'var(--border)' }} role="tablist">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} data-active={tab === t.id} className="tab" onClick={() => setTab(t.id)}>{t.label}</button>
              ))}
            </div>
            <div className="p-4">
              {tab === 'trades' && <TradesTable trades={trades} symbol={display.symbol} creator={info.creator} now={now} />}
              {tab === 'thread' && <Thread id={id} creator={info.creator} />}
              {tab === 'holders' && <HoldersCard info={info} />}
            </div>
          </section>
        </div>

        <div className="flex flex-col gap-5 lg:sticky lg:top-20 lg:self-start">
          {desktop ? (
            <TradePanel info={info} symbol={display.symbol} />
          ) : (
            <TradeSheet open={sheetOpen} onOpen={() => setSheetOpen(true)} onClose={() => setSheetOpen(false)}>
              <TradePanel info={info} symbol={display.symbol} />
            </TradeSheet>
          )}
          <DetailsPanel info={info} trades={trades} virtualUsdc={virtualUsdc} now={now} />
        </div>
      </div>
    </div>
  )
}
