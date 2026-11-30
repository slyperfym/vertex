import { useT } from '@/lib/i18n'
import { useHolders } from '@/hooks/useHolders'
import { LAUNCHPAD_ADDRESS, TOTAL_SUPPLY, explorerAddress, type TokenInfo } from '@/lib/protocol'
import { shortAddress } from '@/lib/format'

export function HoldersCard({ info }: { info: TokenInfo }) {
  const t = useT()
  const holders = useHolders(info.token)
  const pct = (balance: bigint) => Number((balance * 10_000n) / TOTAL_SUPPLY) / 100
  const rows = holders.slice(0, 12)

  if (rows.length === 0) return <p className="py-8 text-center text-sm" style={{ color: 'var(--subtle)' }}>{t('No holders yet')}</p>

  return (
    <ul className="divide text-sm">
      {rows.map((h, i) => {
        const isPool = h.address.toLowerCase() === LAUNCHPAD_ADDRESS?.toLowerCase()
        const isDev = h.address.toLowerCase() === info.creator.toLowerCase()
        return (
          <li key={h.address} className="flex items-center gap-3 py-2.5">
            <span className="tabular w-5 text-xs" style={{ color: 'var(--subtle)' }}>{i + 1}</span>
            {isPool ? (
              <span className="flex-1 font-medium">{info.graduated ? t('Locked pool') : t('Bonding curve')}</span>
            ) : (
              <a className="mono flex-1 text-xs hover:underline" href={explorerAddress(h.address)} target="_blank" rel="noreferrer">
                {shortAddress(h.address)}
                {isDev && <span className="ml-2" style={{ color: 'var(--accent)' }}>dev</span>}
              </a>
            )}
            <span className="tabular font-medium">{pct(h.balance).toFixed(2)}%</span>
          </li>
        )
      })}
    </ul>
  )
}
