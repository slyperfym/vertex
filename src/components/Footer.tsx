import { IS_MAINNET } from '@/lib/network'
import { useT } from '@/lib/i18n'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { CHAIN, LAUNCHPAD_ADDRESS, explorerAddress } from '@/lib/protocol'
import { shortAddress } from '@/lib/format'

export function Footer() {
  const t = useT()
  const { head } = useLaunchpadData()
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 border-t px-4 py-5 pb-24 text-xs lg:pb-6" style={{ borderColor: 'var(--border)', color: 'var(--subtle)' }}>
      <span className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full" style={{ background: 'var(--success)' }} aria-hidden />
        {CHAIN.name} <span className="tabular">{head !== undefined ? head.toLocaleString() : ''}</span>
      </span>
      {LAUNCHPAD_ADDRESS && (
        <a className="mono hover:text-[var(--ink)]" href={explorerAddress(LAUNCHPAD_ADDRESS)} target="_blank" rel="noreferrer">{shortAddress(LAUNCHPAD_ADDRESS)}</a>
      )}
      <a className="hover:text-[var(--ink)]" href="#/about">{t('About')}</a>
      <a className="hover:text-[var(--ink)]" href="#/admin">{t('Admin')}</a>
      <span className="ml-auto">{IS_MAINNET ? t('Mainnet. Real funds.') : t('Testnet. No real value.')}</span>
    </footer>
  )
}
