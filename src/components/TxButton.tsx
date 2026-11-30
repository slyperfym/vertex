import { useT } from '@/lib/i18n'
import type { ReactNode } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Wallet } from 'lucide-react'
import { Spinner } from '@/components/ui'
import type { TxStatus } from '@/hooks/useTxFlow'

/** Primary transaction CTA. Every label maps to a real wallet or chain state. */
export function TxButton({
  status,
  isConnected,
  disabled,
  onClick,
  idleLabel,
}: {
  status: TxStatus
  isConnected: boolean
  disabled?: boolean
  onClick: () => void
  idleLabel: ReactNode
}) {
  const t = useT()
  if (!isConnected) {
    return (
      <ConnectKitButton.Custom>
        {({ show }) => (
          <button className="btn-primary w-full" style={{ minHeight: 52 }} onClick={show}>
            <Wallet className="size-4" aria-hidden /> {t('Connect wallet')}
          </button>
        )}
      </ConnectKitButton.Custom>
    )
  }

  const busy = status.phase === 'wallet' || status.phase === 'confirming'
  return (
    <div className="flex flex-col gap-2">
      <button className="btn-primary w-full" style={{ minHeight: 52 }} disabled={disabled || busy} onClick={onClick}>
        {status.phase === 'wallet' ? (
          <>
            <Spinner /> {t('Confirm in wallet')}{status.total > 1 ? ` (${status.step}/${status.total}: ${status.label})` : ''}
          </>
        ) : status.phase === 'confirming' ? (
          <>
            <Spinner /> {t('Confirming onchain')}{status.total > 1 ? ` (${status.step}/${status.total})` : ''}…
          </>
        ) : (
          idleLabel
        )}
      </button>
      {status.phase === 'error' && !status.cancelled && (
        <p role="alert" className="text-xs text-pretty" style={{ color: 'var(--danger)' }}>{status.message}</p>
      )}
    </div>
  )
}
