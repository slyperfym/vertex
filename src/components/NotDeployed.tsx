import { IS_MAINNET } from '@/lib/network'
import { useT } from '@/lib/i18n'
export function NotDeployed() {
  const t = useT()
  return (
    <div className="flex flex-col items-center gap-2 py-28 text-center">
      <h1 className="display text-2xl font-bold">{t('Launchpad not connected')}</h1>
      <p className="text-sm" style={{ color: 'var(--subtle)' }}>Set {IS_MAINNET ? 'VITE_MAINNET_LAUNCHPAD_ADDRESS' : 'VITE_LAUNCHPAD_ADDRESS'} to the deployed contract.</p>
    </div>
  )
}
