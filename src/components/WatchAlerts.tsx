import { useT } from '@/lib/i18n'
import { useEffect, useRef } from 'react'
import { useAccount } from 'wagmi'
import { toast } from 'sonner'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { useWatchlist } from '@/hooks/useWatchlist'
import { fmtUsdc } from '@/lib/format'

/** Toasts for live onchain trades and graduations on tokens you watch. Renders nothing. */
export function WatchAlerts() {
  const tr = useT()
  const { trades, tokens, created, syncing } = useLaunchpadData()
  const { ids } = useWatchlist()
  const { address } = useAccount()
  const seenTrades = useRef<number | null>(null)
  const graduated = useRef<Set<number> | null>(null)

  useEffect(() => {
    if (syncing) return
    if (seenTrades.current === null) {
      seenTrades.current = trades.length
      return
    }
    const fresh = trades.slice(seenTrades.current)
    seenTrades.current = trades.length
    for (const t of fresh) {
      if (!ids.includes(t.id) || t.trader.toLowerCase() === address?.toLowerCase()) continue
      const symbol = created.get(t.id)?.symbol ?? `T${t.id}`
      toast(`${t.isBuy ? tr('Buy') : tr('Sell')} $${symbol}`, {
        description: `${fmtUsdc(t.usdc)} USDC`,
        action: { label: tr('Open'), onClick: () => { window.location.hash = `#/token/${t.id}` } },
      })
    }
  }, [trades, syncing, ids, created, address, tr])

  useEffect(() => {
    if (syncing || tokens.length === 0) return
    const now = new Set(tokens.filter((t) => t.graduated).map((t) => Number(t.id)))
    if (graduated.current === null) {
      graduated.current = now
      return
    }
    for (const id of now) {
      if (graduated.current.has(id) || !ids.includes(id)) continue
      toast.success(tr('${symbol} graduated', { symbol: created.get(id)?.symbol ?? `T${id}` }), {
        description: tr('Liquidity is now locked forever.'),
        action: { label: tr('Open'), onClick: () => { window.location.hash = `#/token/${id}` } },
      })
    }
    graduated.current = now
  }, [tokens, syncing, ids, created, tr])

  return null
}
