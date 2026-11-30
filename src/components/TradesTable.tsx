import { ExternalLink } from 'lucide-react'
import { useT } from '@/lib/i18n'
import type { TradeEvent } from '@/hooks/useLaunchpadData'
import { explorerTx } from '@/lib/protocol'
import { fmtTokens, fmtUsdc, shortAddress, timeAgo } from '@/lib/format'

export function TradesTable({ trades, symbol, creator, now }: { trades: readonly TradeEvent[]; symbol: string; creator: string; now: number }) {
  const tr = useT()
  if (trades.length === 0) {
    return <p className="py-10 text-center text-sm" style={{ color: 'var(--subtle)' }}>{tr('No trades yet. The first buy sets the price.')}</p>
  }
  const rows = [...trades].reverse().slice(0, 40)
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="label text-left">
            <th className="py-2 font-semibold">{tr('Time')}</th>
            <th className="py-2 font-semibold">{tr('Type')}</th>
            <th className="py-2 text-right font-semibold">USDC</th>
            <th className="py-2 text-right font-semibold">{symbol}</th>
            <th className="py-2 pl-4 font-semibold">{tr('Trader')}</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.key} className="border-t" style={{ borderColor: 'var(--border)' }}>
              <td className="py-2.5" style={{ color: 'var(--subtle)' }}>{timeAgo(t.ts, now)}</td>
              <td className="py-2.5 font-semibold" style={{ color: t.isBuy ? 'var(--success)' : 'var(--danger)' }}>{t.isBuy ? tr('Buy') : tr('Sell')}</td>
              <td className="tabular py-2.5 text-right">{fmtUsdc(t.usdc)}</td>
              <td className="tabular py-2.5 text-right">{fmtTokens(t.tokens)}</td>
              <td className="mono py-2.5 pl-4 text-xs" style={{ color: 'var(--muted)' }}>
                {shortAddress(t.trader)}
                {t.trader.toLowerCase() === creator.toLowerCase() && <span className="ml-1.5" style={{ color: 'var(--accent)' }}>dev</span>}
              </td>
              <td className="py-2.5 text-right">
                <a href={explorerTx(t.txHash)} target="_blank" rel="noreferrer" aria-label="View transaction" style={{ color: 'var(--subtle)' }}>
                  <ExternalLink className="inline size-3.5" aria-hidden />
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
