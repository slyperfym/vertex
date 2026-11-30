import { useNowSlow } from '@/hooks/useClock'
import { useT } from '@/lib/i18n'
import { useMemo, useState } from 'react'
import { Crown, Search } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useHidden } from '@/hooks/useHidden'
import { curveProgress, marketCapOf, type TokenInfo } from '@/lib/protocol'
import { volumeSince } from '@/lib/series'
import { fmtCompactUsd } from '@/lib/format'
import { ProgressBar, SkeletonRow, TokenAvatar } from '@/components/ui'
import { TokenRow, TokenRowHeader } from '@/components/TokenRow'

type Sort = 'trending' | 'new' | 'mcap' | 'graduating' | 'graduated' | 'watchlist'

const SORTS: { id: Sort; label: string }[] = [
  { id: 'trending', label: 'Trending' },
  { id: 'new', label: 'New' },
  { id: 'mcap', label: 'Market cap' },
  { id: 'graduating', label: 'Graduating' },
  { id: 'graduated', label: 'Graduated' },
  { id: 'watchlist', label: 'Watchlist' },
]

function KingBanner({ king }: { king: TokenInfo }) {
  const t = useT()
  const { created } = useLaunchpadData()
  const d = describeToken(king, created)
  return (
    <a
      href={`#/token/${king.id}`}
      className="card flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-strong)]"
      style={{ borderColor: 'rgba(230,200,135,0.3)' }}
    >
      <Crown className="size-4 shrink-0" style={{ color: 'var(--crown)' }} aria-hidden />
      <span className="hidden text-xs font-medium sm:inline" style={{ color: 'var(--crown)' }}>{t('King of the hill')}</span>
      <TokenAvatar symbol={d.symbol} image={d.image} size={28} radius={9} />
      <span className="truncate font-semibold">{d.name}</span>
      <span className="mono hidden text-xs sm:inline" style={{ color: 'var(--subtle)' }}>${d.symbol}</span>
      <div className="ml-auto flex items-center gap-4">
        <div className="hidden w-32 sm:block"><ProgressBar value={curveProgress(king)} tone="crown" /></div>
        <span className="tabular font-semibold">{fmtCompactUsd(marketCapOf(king))}</span>
      </div>
    </a>
  )
}

export function ExploreView() {
  const t = useT()
  const { tokens, tokensLoading, created, tradesByToken, trades, king } = useLaunchpadData()
  const now = useNowSlow()
  const [sort, setSort] = useState<Sort>('trending')
  const [query, setQuery] = useState('')
  const watchlist = useWatchlist()
  const hidden = useHidden()
  const [showHidden, setShowHidden] = useState(false)

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const hourAgo = now - 3600
    const hourVolume = (t: TokenInfo) => volumeSince(tradesByToken.get(Number(t.id)), hourAgo)

    let items = tokens.filter((t) => {
      if (!showHidden && hidden.ids.includes(Number(t.id))) return false
      if (!q) return true
      const d = describeToken(t, created)
      return d.name.toLowerCase().includes(q) || d.symbol.toLowerCase().includes(q) || t.token.toLowerCase() === q
    })
    if (sort === 'graduated') items = items.filter((t) => t.graduated)
    if (sort === 'graduating') items = items.filter((t) => !t.graduated)
    if (sort === 'watchlist') items = items.filter((t) => watchlist.ids.includes(Number(t.id)))

    return [...items].sort((a, b) => {
      switch (sort) {
        case 'new':
          return Number(b.createdAt - a.createdAt) || Number(b.id - a.id)
        case 'mcap':
          return marketCapOf(b) - marketCapOf(a)
        case 'graduating':
          return curveProgress(b) - curveProgress(a)
        case 'graduated':
        case 'watchlist':
          return Number(b.id - a.id)
        default: {
          const diff = hourVolume(b) - hourVolume(a)
          if (diff !== 0n) return diff > 0n ? 1 : -1
          return marketCapOf(b) - marketCapOf(a)
        }
      }
    })
  }, [tokens, created, tradesByToken, sort, query, now, watchlist.ids, hidden.ids, showHidden])

  const stats = useMemo(() => {
    let day = 0n
    for (const t of trades) if (t.ts >= now - 86400) day += t.usdc
    return { day: Number(day) / 1e6, graduated: tokens.filter((t) => t.graduated).length }
  }, [trades, tokens, now])

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-2xl font-bold">{t('Tokens')}</h1>
        <p className="tabular text-sm" style={{ color: 'var(--subtle)' }}>
          {t('{n} launched · {g} graduated · {v} 24h volume', { n: tokens.length, g: stats.graduated, v: fmtCompactUsd(stats.day) })}
        </p>
      </div>

      {king && !hidden.has(Number(king.id)) && <KingBanner king={king} />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="scroll-thin -mb-px flex overflow-x-auto border-b max-sm:[mask-image:linear-gradient(to_right,black_88%,transparent)] sm:border-b-0" role="tablist" aria-label="Sort tokens" style={{ borderColor: 'var(--border)' }}>
          {SORTS.map((s) => (
            <button key={s.id} role="tab" aria-selected={sort === s.id} data-active={sort === s.id} className="tab" onClick={() => setSort(s.id)}>{t(s.label)}</button>
          ))}
        </div>
        <label className="relative block sm:w-64">
          <span className="sr-only">{t('Search tokens')}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--subtle)' }} aria-hidden />
          <input className="field" style={{ minHeight: 38, paddingLeft: 36 }} placeholder={t('Search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <section className="card overflow-hidden" aria-label="Token list">
        <TokenRowHeader />
        {tokensLoading ? (
          <div role="status" aria-label="Loading tokens" className="divide">{[0, 1, 2, 3].map((i) => <SkeletonRow key={i} />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="font-semibold">{tokens.length === 0 ? t('No tokens yet') : t('Nothing matches')}</p>
            {tokens.length === 0 && <a href="#/create" className="btn-primary">{t('Launch the first one')}</a>}
          </div>
        ) : (
          <div className="divide">
            {list.map((t) => <TokenRow key={String(t.id)} info={t} isKing={king?.id === t.id} />)}
          </div>
        )}
      </section>
      {hidden.ids.length > 0 && (
        <button className="self-center text-xs underline-offset-2 hover:underline" style={{ color: 'var(--subtle)' }} onClick={() => setShowHidden((v) => !v)}>
          {showHidden ? t('Hide hidden tokens') : t('Show {n} hidden', { n: hidden.ids.length })}
        </button>
      )}
    </div>
  )
}
