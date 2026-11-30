import { AUDIT_URL, IS_MAINNET } from '@/lib/network'
import { useT } from '@/lib/i18n'

/** Slim warning shown on every page of a mainnet build. Renders nothing on testnet. */
export function NetworkNotice() {
  const t = useT()
  if (!IS_MAINNET) return null
  return (
    <div role="note" className="px-4 py-2 text-center text-xs" style={{ background: 'rgba(239,118,131,0.12)', color: 'var(--danger)' }}>
      {t('Arc mainnet. Transactions use real USDC and cannot be undone.')}{' '}
      {AUDIT_URL ? (
        <a className="underline" href={AUDIT_URL} target="_blank" rel="noreferrer">{t('Audit report')}</a>
      ) : (
        t('Not independently audited.')
      )}
    </div>
  )
}
