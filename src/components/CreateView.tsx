import { FaucetHint } from '@/components/FaucetHint'
import { useT } from '@/lib/i18n'
import { useMemo, useRef, useState } from 'react'
import { erc20Abi, parseEventLogs } from 'viem'
import { useAccount, useWriteContract } from 'wagmi'
import { referrerFor } from '@/lib/referral'
import { ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { launchpadAbi } from '@/lib/abi'
import {
  BASE_FEE_BPS,
  CHAIN_ID,
  LAUNCHPAD_ADDRESS,
  MAX_CREATOR_TAX_BPS,
  TOTAL_SUPPLY,
  USDC_ADDRESS,
  VIRTUAL_TOKENS,
  explorerTx,
} from '@/lib/protocol'
import { fmtPrice, fmtTokens, fmtUsdc } from '@/lib/format'
import { imageToDataUri } from '@/lib/image'
import { parseUsdc } from '@/onchain-money'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { useTxFlow } from '@/hooks/useTxFlow'
import { useUsdc } from '@/hooks/useUsdc'
import { toHash } from '@/hooks/useRoute'
import { TxButton } from '@/components/TxButton'
import { TokenAvatar } from '@/components/ui'

const httpsOrEmpty = (v: string) => v === '' || /^https:\/\/\S+$/i.test(v)

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="text-xs" style={{ color: 'var(--subtle)' }}>{hint}</span>}
      </span>
      {children}
    </label>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT()
  return (
    <div className="flex justify-between gap-3">
      <dt style={{ color: 'var(--subtle)' }}>{t(label)}</dt>
      <dd className="tabular font-medium">{children}</dd>
    </div>
  )
}

export function CreateView() {
  const t = useT()
  const { isConnected, address } = useAccount()
  const { virtualUsdc, creationFee, created } = useLaunchpadData()
  const { balance, allowance, refetch } = useUsdc(LAUNCHPAD_ADDRESS)
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()
  const fileRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [description, setDescription] = useState('')
  const [image, setImage] = useState<string>()
  const [twitter, setTwitter] = useState('')
  const [telegram, setTelegram] = useState('')
  const [website, setWebsite] = useState('')
  const [taxBps, setTaxBps] = useState(0)
  const [buyInput, setBuyInput] = useState('')

  const buyAmount = useMemo(() => {
    try {
      return buyInput ? parseUsdc(buyInput) : 0n
    } catch {
      return null
    }
  }, [buyInput])

  // Deterministic estimate of the creator's own first buy (creator is exempt from sniper tax).
  const estimate = useMemo(() => {
    if (!virtualUsdc || !buyAmount || buyAmount <= 0n) return undefined
    const fee = (buyAmount * BigInt(BASE_FEE_BPS + taxBps)) / 10_000n
    const nextU = virtualUsdc + buyAmount - fee
    const nextT = (virtualUsdc * VIRTUAL_TOKENS + nextU - 1n) / nextU
    const tokens = VIRTUAL_TOKENS - nextT
    return { tokens, share: Number((tokens * 10000n) / TOTAL_SUPPLY) / 100 }
  }, [virtualUsdc, buyAmount, taxBps])

  const duplicate = useMemo(() => {
    const s = symbol.toLowerCase()
    const n = name.trim().toLowerCase()
    for (const c of created.values()) {
      if ((s && c.symbol.toLowerCase() === s) || (n && c.name.toLowerCase() === n)) return c
    }
    return undefined
  }, [created, symbol, name])

  const total = (creationFee ?? 0n) + (buyAmount ?? 0n)
  const insufficient = balance !== undefined && total > balance
  const links = httpsOrEmpty(twitter) && httpsOrEmpty(telegram) && httpsOrEmpty(website)
  const valid = name.trim().length > 0 && name.trim().length <= 32 && symbol.length > 0 && symbol.length <= 10 && buyAmount !== null && links && creationFee !== undefined

  const onImage = async (file: File | undefined) => {
    if (!file) return
    try {
      setImage(await imageToDataUri(file))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Could not use that image.'))
    }
  }

  const [lockDays, setLockDays] = useState(0)

  const submit = async () => {
    const launchpad = LAUNCHPAD_ADDRESS
    if (!launchpad || !valid || buyAmount === null || creationFee === undefined) return
    const metadata = JSON.stringify({
      description: description.trim() || undefined,
      image,
      twitter: twitter || undefined,
      telegram: telegram || undefined,
      website: website || undefined,
    })
    const minTokens = estimate ? (estimate.tokens * 99n) / 100n : 0n
    const steps = []
    if (total > 0n && (allowance ?? 0n) < total) {
      steps.push({
        label: t('Allow USDC'),
        send: () => writeContractAsync({ chainId: CHAIN_ID, address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [launchpad, total] }),
      })
    }
    steps.push({
      label: 'Launch token',
      send: () =>
        writeContractAsync({
          chainId: CHAIN_ID,
          address: launchpad,
          abi: launchpadAbi,
          functionName: 'createToken',
          args: [name.trim(), symbol, metadata, taxBps, buyAmount, minTokens, BigInt(buyAmount > 0n ? lockDays * 86400 : 0), referrerFor(address)],
        }),
    })
    const receipt = await flow.run(steps)
    refetch()
    if (!receipt) return
    const [event] = parseEventLogs({ abi: launchpadAbi, logs: receipt.logs, eventName: 'TokenCreated' })
    toast.success(t('{symbol} is live', { symbol }))
    if (event) window.location.hash = toHash({ name: 'token', id: Number(event.args.id) })
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section className="card flex flex-col gap-5 p-5">
        <h1 className="display text-2xl font-bold">{t('Launch a token')}</h1>

        <div className="flex items-start gap-4">
          <button type="button" className="group relative shrink-0" onClick={() => fileRef.current?.click()} aria-label={image ? 'Replace image' : 'Upload image'}>
            <TokenAvatar symbol={symbol || '+'} image={image} size={72} radius={18} />
            {!image && <span className="absolute inset-0 flex items-center justify-center rounded-[18px] bg-black/30 opacity-0 transition-opacity group-hover:opacity-100"><ImagePlus className="size-5" aria-hidden /></span>}
          </button>
          {image && (
            <button type="button" className="btn-ghost -ml-2 mt-1" onClick={() => setImage(undefined)} aria-label="Remove image"><X className="size-4" aria-hidden /></button>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void onImage(e.target.files?.[0])} />
          <div className="grid flex-1 gap-4 sm:grid-cols-[1fr_130px]">
            <Field label={t('Name')}><input className="field" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} placeholder="Vertex Cat" /></Field>
            <Field label={t('Symbol')}>
              <input className="field mono uppercase" maxLength={10} value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())} placeholder="VCAT" />
            </Field>
          </div>
        </div>

        {duplicate && <p className="text-xs" role="status" style={{ color: 'var(--crown)' }}>{duplicate.name} (${duplicate.symbol}) already exists.</p>}

        <Field label={t('Description')} hint={t('Optional')}>
          <textarea className="field min-h-20 resize-y" maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="X"><input className="field" value={twitter} onChange={(e) => setTwitter(e.target.value.trim())} placeholder="https://" aria-invalid={!httpsOrEmpty(twitter)} /></Field>
          <Field label="Telegram"><input className="field" value={telegram} onChange={(e) => setTelegram(e.target.value.trim())} placeholder="https://" aria-invalid={!httpsOrEmpty(telegram)} /></Field>
          <Field label="Website"><input className="field" value={website} onChange={(e) => setWebsite(e.target.value.trim())} placeholder="https://" aria-invalid={!httpsOrEmpty(website)} /></Field>
        </div>

        <div className="grid gap-5 border-t pt-5 sm:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">{t('Creator tax')}</span>
              <span className="tabular font-semibold">{(taxBps / 100).toFixed(1)}%</span>
            </div>
            <input type="range" min={0} max={MAX_CREATOR_TAX_BPS} step={50} value={taxBps} onChange={(e) => setTaxBps(Number(e.target.value))} className="w-full accent-[var(--accent)]" aria-label="Creator tax in percent" />
            <span className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Paid to you on every trade. Fixed after launch.')}</span>
          </div>
          <div className="flex flex-col gap-4">
          <Field label={t('Your first buy')} hint={t('USDC, optional')}>
            <input
              className="field tabular"
              inputMode="decimal"
              value={buyInput}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '')
                if (/^\d*\.?\d{0,6}$/.test(v)) setBuyInput(v)
              }}
              placeholder="0"
            />
          </Field>
          {buyAmount !== null && buyAmount > 0n && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{t('Lock your tokens')}</span>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Lock duration">
                {[0, 7, 30, 90].map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={lockDays === d} className="chip" data-active={lockDays === d} onClick={() => setLockDays(d)} style={lockDays === d ? { background: 'var(--accent)', color: '#0a1422' } : undefined}>
                    {d === 0 ? t('None') : t('{n}d', { n: d })}
                  </button>
                ))}
              </div>
            </div>
          )}
          </div>
        </div>
      </section>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
        <section className="card flex flex-col gap-4 p-4">
          <dl className="flex flex-col gap-2.5 text-sm">
            <Line label={t('Supply')}>{fmtTokens(TOTAL_SUPPLY)}</Line>
            <Line label={t('Start price')}>{virtualUsdc ? fmtPrice(Number(virtualUsdc) / 1e6 / (Number(VIRTUAL_TOKENS) / 1e18)) : '-'}</Line>
            <Line label={t('Launch fee')}>{creationFee !== undefined ? `${fmtUsdc(creationFee)} USDC` : '-'}</Line>
            {estimate && <Line label={t('You receive')}>{fmtTokens(estimate.tokens)} ({estimate.share.toFixed(2)}%)</Line>}
            <div className="flex justify-between border-t pt-2.5 text-base" style={{ borderColor: 'var(--border)' }}>
              <dt className="font-semibold">{t('Total')}</dt>
              <dd className="tabular font-bold">{fmtUsdc(total)} USDC</dd>
            </div>
          </dl>
          {insufficient && (
            <p className="text-xs" role="alert" style={{ color: 'var(--danger)' }}>
              {t('Balance is {amount} USDC.', { amount: balance !== undefined ? fmtUsdc(balance) : '0' })} <FaucetHint />
            </p>
          )}
          <TxButton
            status={flow.status}
            isConnected={isConnected && Boolean(address)}
            disabled={!valid || insufficient}
            onClick={() => void submit()}
            idleLabel={t('Launch')}
          />
          {flow.status.phase === 'success' && (
            <a className="text-xs underline" style={{ color: 'var(--muted)' }} href={explorerTx(flow.status.hash)} target="_blank" rel="noreferrer">{t('View transaction')}</a>
          )}
        </section>
        <p className="px-1 text-xs" style={{ color: 'var(--subtle)' }}>{t('Buyers pay a sniper tax in the first 45 seconds. You are exempt.')}</p>
      </aside>
    </div>
  )
}
