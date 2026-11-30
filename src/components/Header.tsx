import { IS_MAINNET } from '@/lib/network'
import { useI18n } from '@/lib/i18n'
import { ConnectKitButton } from 'connectkit'
import { useAccount, useSwitchChain } from 'wagmi'
import { UsdcIcon } from '@/components/UsdcIcon'
import { Plus, Search } from 'lucide-react'
import { CHAIN, CHAIN_ID } from '@/lib/protocol'
import { fmtUsdc } from '@/lib/format'
import { useUsdc } from '@/hooks/useUsdc'
import { toHash, type Route } from '@/hooks/useRoute'

const NAV: { label: string; route: Route }[] = [
  { label: 'Tokens', route: { name: 'explore' } },
  { label: 'Leaderboard', route: { name: 'leaderboard' } },
  { label: 'Portfolio', route: { name: 'portfolio' } },
  { label: 'About', route: { name: 'about' } },
]

function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path d="M8 10 L16 24 L24 10" stroke="#0a1422" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const isActive = (item: Route, route: Route) => item.name === route.name || (item.name === 'explore' && route.name === 'token')

export function Header({ route, onSearch }: { route: Route; onSearch: () => void }) {
  const { t, lang, setLang } = useI18n()
  const { isConnected, chainId } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  const { balance } = useUsdc()
  const wrongChain = isConnected && chainId !== CHAIN_ID

  return (
    <header className="sticky top-0 z-40 border-b" style={{ borderColor: 'var(--border)', background: 'rgba(10,20,34,0.97)' }}>
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-7">
          <a href="#/" className="flex items-center gap-2" aria-label="Vertex home">
            <BrandMark />
            <span className="display text-base font-bold">Vertex</span>
            <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide" style={{ background: 'rgba(172,198,233,0.12)', color: 'var(--muted)' }}>{IS_MAINNET ? 'Mainnet' : 'Testnet'}</span>
          </a>
          <nav className="hidden items-center gap-5 sm:flex" aria-label="Primary">
            {NAV.map((item) => (
              <a
                key={t(item.label)}
                href={toHash(item.route)}
                aria-current={isActive(item.route, route) ? 'page' : undefined}
                className="text-sm font-medium transition-colors hover:text-[var(--ink)]"
                style={{ color: isActive(item.route, route) ? 'var(--ink)' : 'var(--subtle)' }}
              >
                {t(item.label)}
              </a>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-1.5">
          <button className="btn-ghost mono text-xs font-semibold" style={{ width: 36, padding: 0 }} onClick={() => setLang(lang === 'en' ? 'id' : 'en')} aria-label="Language" title="English / Bahasa Indonesia">
            {lang === 'en' ? 'EN' : 'ID'}
          </button>
          <button className="btn-ghost" style={{ width: 36, padding: 0 }} onClick={onSearch} aria-label="Search (Ctrl K)">
            <Search className="size-4" aria-hidden />
          </button>
          {isConnected && balance !== undefined && !wrongChain && (
            <div className="hidden items-center gap-1.5 px-2 sm:flex" title="USDC balance, also your gas on Arc">
              <UsdcIcon size={16} />
              <span className="tabular text-sm font-semibold">{fmtUsdc(balance)}</span>
            </div>
          )}
          <a href="#/create" className="btn-primary" style={{ minHeight: 36 }}>
            <Plus className="size-4" aria-hidden />
            <span className="hidden sm:inline">{t('Launch')}</span>
          </a>
          {wrongChain ? (
            <button className="btn-ghost" style={{ background: 'var(--surface-strong)' }} disabled={isPending} onClick={() => switchChain({ chainId: CHAIN_ID })}>
              Switch to {CHAIN.name}
            </button>
          ) : (
            <ConnectKitButton.Custom>
              {({ isConnected: connected, show, truncatedAddress, isConnecting }) => (
                <button className="btn-ghost" style={{ background: 'var(--surface-strong)', color: 'var(--ink)' }} onClick={show} disabled={isConnecting}>
                  {connected ? truncatedAddress : isConnecting ? t('Connecting…') : t('Connect')}
                </button>
              )}
            </ConnectKitButton.Custom>
          )}
        </div>
      </div>

      <nav className="flex border-t px-4 sm:hidden" style={{ borderColor: 'var(--border)' }} aria-label="Primary mobile">
        {NAV.map((item) => (
          <a
            key={t(item.label)}
            href={toHash(item.route)}
            className="flex-1 py-2.5 text-center text-sm font-medium"
            style={{ color: isActive(item.route, route) ? 'var(--ink)' : 'var(--subtle)' }}
          >
            {t(item.label)}
          </a>
        ))}
      </nav>
    </header>
  )
}
