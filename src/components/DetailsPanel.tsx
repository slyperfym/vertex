import { LockRow } from '@/components/LockRow'
import { useT } from '@/lib/i18n'
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { TradeEvent } from '@/hooks/useLaunchpadData'
import { BASE_FEE_BPS, curveProgress, explorerAddress, graduationTarget, type TokenInfo } from '@/lib/protocol'
import { fmtUsdc, shortAddress, timeAgo } from '@/lib/format'
import { ProgressBar } from '@/components/ui'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt style={{ color: 'var(--subtle)' }}>{label}</dt>
      <dd className="tabular text-right font-medium">{children}</dd>
    </div>
  )
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="ml-1.5 inline-flex align-middle"
      style={{ color: 'var(--subtle)' }}
      aria-label="Copy address"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  )
}

export function DetailsPanel({ info, trades, virtualUsdc, now }: { info: TokenInfo; trades: readonly TradeEvent[]; virtualUsdc: bigint | undefined; now: number }) {
  const t = useT()
  const progress = curveProgress(info)
  const target = virtualUsdc ? graduationTarget(virtualUsdc) : undefined
  const feeBps = BigInt(BASE_FEE_BPS + info.creatorTaxBps)
  const left = target && target > info.raised ? ((target - info.raised) * 10_000n) / (10_000n - feeBps) : 0n
  let buys = 0
  let sells = 0
  for (const t of trades) {
    if (t.isBuy) buys++
    else sells++
  }

  return (
    <section className="card px-4 py-3" aria-label="Token details">
      {!info.graduated && (
        <div className="pb-3 pt-1">
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span style={{ color: 'var(--subtle)' }}>{t('Bonding curve')}</span>
            <span className="tabular font-semibold">{progress.toFixed(1)}%</span>
          </div>
          <ProgressBar value={progress} tone="crown" />
        </div>
      )}
      <dl className="divide">
        {info.graduated ? (
          <Row label={t('Status')}><span style={{ color: 'var(--success)' }}>{t('Graduated, liquidity locked')}</span></Row>
        ) : (
          <>
            <Row label={t('Raised')}>{fmtUsdc(info.raised)}{target ? ` / ${fmtUsdc(target, 0)}` : ''} USDC</Row>
            <Row label={t('To graduate')}>~{fmtUsdc(left, 0)} USDC</Row>
          </>
        )}
        {info.graduated && <Row label={t('Pool')}>{fmtUsdc(info.poolU)} USDC</Row>}
        <Row label={t('Buys / sells')}>{buys} / {sells}</Row>
        <Row label={t('Fee')}>{(BASE_FEE_BPS / 100).toFixed(1)}% + {t('{pct}% creator', { pct: (info.creatorTaxBps / 100).toFixed(1) })}</Row>
        <Row label={t('Creator')}>
          <a className="mono text-xs hover:underline" href={explorerAddress(info.creator)} target="_blank" rel="noreferrer">{shortAddress(info.creator)}</a>
        </Row>
        <Row label={t('Contract')}>
          <a className="mono text-xs hover:underline" href={explorerAddress(info.token)} target="_blank" rel="noreferrer">{shortAddress(info.token)}</a>
          <CopyButton value={info.token} />
        </Row>
        <LockRow info={info} />
        <Row label={t('Launched')}>{timeAgo(Number(info.createdAt), now)}</Row>
      </dl>
    </section>
  )
}
