import { useNowSlow } from '@/hooks/useClock'
import { useState } from 'react'
import { toast } from 'sonner'
import { useWriteContract } from 'wagmi'
import { usePublicClient } from 'wagmi'
import { useLock } from '@/hooks/useLock'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS, type TokenInfo } from '@/lib/protocol'
import { friendlyError, fmtTokens } from '@/lib/format'
import { useT } from '@/lib/i18n'

function remaining(seconds: number, t: ReturnType<typeof useT>): string {
  const days = Math.floor(seconds / 86400)
  if (days >= 1) return t('{n} days left', { n: days })
  const hours = Math.max(1, Math.floor(seconds / 3600))
  return t('{n} h left', { n: hours })
}

/** Details row for the creator lock, with a button anyone can press once it has matured. */
export function LockRow({ info }: { info: TokenInfo }) {
  const t = useT()
  const lock = useLock(info.id)
  const { refetchTokens } = useLaunchpadData()
  const now = useNowSlow()
  const { writeContractAsync } = useWriteContract()
  const client = usePublicClient({ chainId: CHAIN_ID })
  const [busy, setBusy] = useState(false)
  if (lock.amount === 0n) return null

  const matured = now >= lock.unlockTime
  const unlock = async () => {
    if (!LAUNCHPAD_ADDRESS || !client) return
    setBusy(true)
    try {
      const hash = await writeContractAsync({ chainId: CHAIN_ID, address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'unlockCreatorTokens', args: [info.id] })
      await client.waitForTransactionReceipt({ hash, pollingInterval: 1000 })
      lock.refetch()
      refetchTokens()
      toast.success(t('Dev tokens released'))
    } catch (error) {
      const message = friendlyError(error)
      if (message !== 'Transaction cancelled.') toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt style={{ color: 'var(--subtle)' }}>{t('Dev lock')}</dt>
      <dd className="tabular flex items-center gap-2 text-right font-medium">
        {lock.released ? (
          <span style={{ color: 'var(--muted)' }}>{t('Released')}</span>
        ) : (
          <>
            <span style={{ color: 'var(--success)' }}>{fmtTokens(lock.amount)} · {matured ? t('Ready') : remaining(lock.unlockTime - now, t)}</span>
            {matured && <button className="btn-primary" style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }} disabled={busy} onClick={() => void unlock()}>{busy ? '…' : t('Unlock')}</button>}
          </>
        )}
      </dd>
    </div>
  )
}
