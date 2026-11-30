import { useNowSlow } from '@/hooks/useClock'
import { useT } from '@/lib/i18n'
import { useMemo, useState } from 'react'
import { useAccount } from 'wagmi'
import { Crown } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { explorerAddress, marketCapOf } from '@/lib/protocol'
import { creatorStats, traderStats } from '@/lib/stats'
import { volumeSince } from '@/lib/series'
import { fmtCompactUsd, fmtUsdc, shortAddress } from '@/lib/format'
import { TokenAvatar } from '@/components/ui'

type Tab = 'tokens' | 'traders' | 'creators'

function Rank({ n }: { n: number }) {
  return n === 1 ? (
    <Crown className="size-4" style={{ color: 'var(--crown)' }} aria-label="Rank 1" />
  ) : (
    <span className="tabular w-4 text-center text-xs" style={{ color: 'var(--subtle)' }}>{n}</span>
  )
}

function Empty({ text }: { text: string }) {
  const t = useT()
  return <p className="px-4 py-14 text-center text-sm" style={{ color: 'var(--subtle)' }}>{t(text)}</p>
}

function WalletRow({ rank, address, me, sub, value, subValue }: { rank: number; address: string; me: boolean; sub: string; value: string; subValue: string }) {
  const t = useT()
  return (
    <li className="flex items-center gap-4 px-4 py-3" style={{ background: me ? 'var(--surface)' : undefined }}>
      <Rank n={rank} />
      <div className="min-w-0 flex-1">
        <a className="mono text-sm hover:underline" href={explorerAddress(address)} target="_blank" rel="noreferrer">
          {shortAddress(address)}{me && <span className="ml-2" style={{ color: 'var(--accent)' }}>{t('you')}</span>}
        </a>
        <div className="text-xs" style={{ color: 'var(--subtle)' }}>{sub}</div>
      </div>
      <div className="text-right">
        <div className="tabular font-semibold">{value}</div>
        <div className="tabular text-xs" style={{ color: 'var(--subtle)' }}>{subValue}</div>
      </div>
    </li>
  )
}

export function LeaderboardView() {
  const t = useT()
  const { tokens, trades, tradesByToken, created } = useLaunchpadData()
  const now = useNowSlow()
  const { address } = useAccount()
  const [tab, setTab] = useState<Tab>('tokens')
  const me = address?.toLowerCase()

  const traders = useMemo(() => traderStats(trades).slice(0, 25), [trades])
  const creators = useMemo(() => creatorStats(tokens, tradesByToken).slice(0, 25), [tokens, tradesByToken])
  const hot = useMemo(
    () =>
      tokens
        .map((info) => ({ info, vol: volumeSince(tradesByToken.get(Number(info.id)), now - 86400) }))
        .sort((a, b) => (a.vol === b.vol ? marketCapOf(b.info) - marketCapOf(a.info) : a.vol > b.vol ? -1 : 1))
        .slice(0, 25),
    [tokens, tradesByToken, now],
  )

  return (
    <div className="flex flex-col gap-5">
      <h1 className="display text-2xl font-bold">{t('Leaderboard')}</h1>

      <section className="card overflow-hidden" aria-label="Rankings">
        <div className="flex border-b px-4" style={{ borderColor: 'var(--border)' }} role="tablist">
          {([['tokens', 'Tokens'], ['traders', 'Traders'], ['creators', 'Creators']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} data-active={tab === id} className="tab" onClick={() => setTab(id)}>{t(label)}</button>
          ))}
        </div>

        {tab === 'tokens' && (hot.length === 0 ? <Empty text="No tokens yet" /> : (
          <ul className="divide">
            {hot.map(({ info, vol }, i) => {
              const d = describeToken(info, created)
              return (
                <li key={String(info.id)}>
                  <a href={`#/token/${info.id}`} className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-[var(--surface)]">
                    <Rank n={i + 1} />
                    <TokenAvatar symbol={d.symbol} image={d.image} size={34} radius={10} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{d.name}</div>
                      <div className="mono text-xs" style={{ color: 'var(--subtle)' }}>${d.symbol}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular font-semibold">{fmtUsdc(vol, 0)} USDC</div>
                      <div className="tabular text-xs" style={{ color: 'var(--subtle)' }}>{fmtCompactUsd(marketCapOf(info))} mcap</div>
                    </div>
                  </a>
                </li>
              )
            })}
          </ul>
        ))}

        {tab === 'traders' && (traders.length === 0 ? <Empty text="No trades yet" /> : (
          <ul className="divide">
            {traders.map((t, i) => (
              <WalletRow key={t.address} rank={i + 1} address={t.address} me={t.address.toLowerCase() === me} sub={`${t.trades} trades, ${t.tokens} tokens`} value={`${fmtUsdc(t.volume, 0)} USDC`} subValue={`${fmtUsdc(t.buys, 0)} in, ${fmtUsdc(t.sells, 0)} out`} />
            ))}
          </ul>
        ))}

        {tab === 'creators' && (creators.length === 0 ? <Empty text="No launches yet" /> : (
          <ul className="divide">
            {creators.map((c, i) => (
              <WalletRow key={c.address} rank={i + 1} address={c.address} me={c.address.toLowerCase() === me} sub={`${c.launches} launched, ${c.graduated} graduated`} value={`${fmtUsdc(c.volume, 0)} USDC`} subValue={`${fmtCompactUsd(c.marketCap)} mcap`} />
            ))}
          </ul>
        ))}
      </section>
    </div>
  )
}
