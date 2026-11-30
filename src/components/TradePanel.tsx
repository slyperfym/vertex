import { FaucetHint } from '@/components/FaucetHint'
import { useNow } from '@/hooks/useClock'
import { referrerFor } from '@/lib/referral'
import { useT } from '@/lib/i18n'
import { useMemo, useState } from 'react'
import { erc20Abi, formatUnits, parseUnits, zeroAddress } from 'viem'
import { useAccount, useReadContract, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS, USDC_ADDRESS, priceOf, sniperBpsAt, type TokenInfo } from '@/lib/protocol'
import { fmtTokens, fmtUsdc } from '@/lib/format'
import { formatUsdc, parseUsdc } from '@/onchain-money'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { useTxFlow } from '@/hooks/useTxFlow'
import { useUsdc } from '@/hooks/useUsdc'
import { TxButton } from '@/components/TxButton'
import { Celebration } from '@/components/Celebration'

const SLIPPAGE = [50, 100, 300]
const GAS_RESERVE = 100_000n // 0.10 USDC kept for gas, since USDC is the gas token on Arc

/** Average execution price versus spot, fees included. */
function impact(avg: number, spot: number, isBuy: boolean): string {
  if (!Number.isFinite(avg) || spot <= 0) return '-'
  const pct = (isBuy ? avg / spot - 1 : 1 - avg / spot) * 100
  return `${Math.max(0, pct).toFixed(2)}%`
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT()
  return (
    <div className="flex items-center justify-between gap-3">
      <dt style={{ color: 'var(--subtle)' }}>{t(label)}</dt>
      <dd className="tabular font-medium">{children}</dd>
    </div>
  )
}

export function TradePanel({ info, symbol }: { info: TokenInfo; symbol: string }) {
  const t = useT()
  const launchpad = LAUNCHPAD_ADDRESS
  const { address, isConnected } = useAccount()
  const { refetchTokens } = useLaunchpadData()
  const now = useNow()
  const { balance: usdcBalance, allowance: usdcAllowance, refetch: refetchUsdc } = useUsdc(launchpad)
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [input, setInput] = useState('')
  const [slippageBps, setSlippageBpsState] = useState(() => {
    const saved = Number(window.localStorage.getItem('vertex:slippage'))
    return SLIPPAGE.includes(saved) ? saved : 100
  })
  const [celebrate, setCelebrate] = useState(false)
  const setSlippageBps = (bps: number) => {
    setSlippageBpsState(bps)
    window.localStorage.setItem('vertex:slippage', String(bps))
  }

  const tokenBalance = useReadContract({
    chainId: CHAIN_ID,
    address: info.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address), refetchInterval: 5000 },
  })
  const tokenAllowance = useReadContract({
    chainId: CHAIN_ID,
    address: info.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address && launchpad ? [address, launchpad] : undefined,
    query: { enabled: Boolean(address && launchpad), refetchInterval: 5000 },
  })
  const paused = useReadContract({
    chainId: CHAIN_ID,
    address: launchpad,
    abi: launchpadAbi,
    functionName: 'paused',
    query: { enabled: Boolean(launchpad), refetchInterval: 10000 },
  })

  const amount = useMemo(() => {
    if (!input) return null
    try {
      return side === 'buy' ? parseUsdc(input) : parseUnits(input, 18)
    } catch {
      return null
    }
  }, [input, side])

  const hasAmount = amount !== null && amount > 0n
  const buyQuote = useReadContract({
    chainId: CHAIN_ID,
    address: launchpad,
    abi: launchpadAbi,
    functionName: 'quoteBuy',
    args: hasAmount && side === 'buy' ? [info.id, amount, address ?? zeroAddress] : undefined,
    query: { enabled: Boolean(launchpad && hasAmount && side === 'buy'), refetchInterval: 2000, retry: false },
  })
  const sellQuote = useReadContract({
    chainId: CHAIN_ID,
    address: launchpad,
    abi: launchpadAbi,
    functionName: 'quoteSell',
    args: hasAmount && side === 'sell' ? [info.id, amount] : undefined,
    query: { enabled: Boolean(launchpad && hasAmount && side === 'sell'), refetchInterval: 2000, retry: false },
  })

  const held = tokenBalance.data ?? 0n
  const isCreator = address?.toLowerCase() === info.creator.toLowerCase()
  const sniper = isCreator ? 0 : sniperBpsAt(info, now)
  const slip = BigInt(10_000 - slippageBps)

  const buy = buyQuote.data
  const sell = sellQuote.data
  const quoteFailed = hasAmount && (side === 'buy' ? buyQuote.isError : sellQuote.isError)
  const insufficient = hasAmount && (side === 'buy' ? usdcBalance !== undefined && amount > usdcBalance : amount > held)
  const ready = hasAmount && !insufficient && !quoteFailed && (side === 'buy' ? Boolean(buy) && !paused.data : Boolean(sell))

  const setPercent = (pct: bigint) => setInput(formatUnits((held * pct) / 100n, 18))
  const setMaxBuy = () => {
    if (usdcBalance === undefined) return
    setInput(formatUsdc(usdcBalance > GAS_RESERVE ? usdcBalance - GAS_RESERVE : 0n))
  }

  const submit = async () => {
    if (!launchpad || !ready || amount === null) return
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 180)
    const steps = []
    const completesCurve = side === 'buy' && Boolean(buy?.[3])
    if (side === 'buy' && buy) {
      if ((usdcAllowance ?? 0n) < amount) {
        steps.push({
          label: t('Allow USDC'),
          send: () => writeContractAsync({ chainId: CHAIN_ID, address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [launchpad, amount] }),
        })
      }
      const minOut = (buy[0] * slip) / 10_000n
      steps.push({
        label: t('Buy'),
        send: () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'buy', args: [info.id, amount, minOut, deadline, referrerFor(address)] }),
      })
    } else if (side === 'sell' && sell) {
      if ((tokenAllowance.data ?? 0n) < amount) {
        steps.push({
          label: t('Allow {symbol}', { symbol }),
          send: () => writeContractAsync({ chainId: CHAIN_ID, address: info.token, abi: erc20Abi, functionName: 'approve', args: [launchpad, amount] }),
        })
      }
      const minOut = (sell[0] * slip) / 10_000n
      steps.push({
        label: t('Sell'),
        send: () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'sell', args: [info.id, amount, minOut, deadline] }),
      })
    }
    const submitted = { input, side }
    const receipt = await flow.run(steps)
    refetchUsdc()
    void tokenBalance.refetch()
    void tokenAllowance.refetch()
    refetchTokens()
    if (receipt) {
      // Clear only if the user has not started a new order while the receipt was pending.
      setInput((current) => (current === submitted.input ? '' : current))
      if (completesCurve) setCelebrate(true)
      else toast.success(side === 'buy' ? t('Bought ${symbol}', { symbol }) : t('Sold ${symbol}', { symbol }))
    }
  }

  const chipValues = side === 'buy' ? ['1', '5', '10'] : ['25', '50', '75']

  return (
    <section className="card flex flex-col gap-4 p-4" aria-label="Trade">
      <div className="grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: 'rgba(5,12,22,0.55)' }} role="tablist">
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={side === s}
            onClick={() => { setSide(s); setInput(''); flow.reset() }}
            className="min-h-10 rounded-lg text-sm font-semibold capitalize transition-colors"
            style={{
              background: side === s ? (s === 'buy' ? 'var(--success)' : 'var(--danger)') : 'transparent',
              color: side === s ? '#0a1422' : 'var(--subtle)',
            }}
          >
            {t(s === 'buy' ? 'Buy' : 'Sell')}
          </button>
        ))}
      </div>

      {side === 'buy' && sniper > 0 && (
        <div className="flex items-center justify-between rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(239,118,131,0.1)', color: 'var(--danger)' }} role="status">
          <span>{t('Sniper tax on buys')}</span>
          <span className="tabular font-semibold">{t('{pct}% and falling', { pct: (sniper / 100).toFixed(1) })}</span>
        </div>
      )}

      <div>
        <div className="flex items-center gap-3">
          <input
            inputMode="decimal"
            value={input}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9.]/g, '')
              if (/^\d*\.?\d*$/.test(v)) setInput(v)
            }}
            placeholder="0"
            aria-label={side === 'buy' ? 'USDC amount' : `${symbol} amount`}
            className="display tabular w-full min-w-0 bg-transparent text-4xl font-bold outline-none placeholder:opacity-25"
          />
          <span className="shrink-0 text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{side === 'buy' ? 'USDC' : symbol}</span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="tabular truncate text-xs" style={{ color: 'var(--subtle)' }}>
            {side === 'buy' ? (usdcBalance !== undefined ? `${fmtUsdc(usdcBalance)} USDC` : `${t('Balance')} -`) : `${fmtTokens(held)} ${symbol}`}
          </span>
          <div className="flex gap-1.5">
            {chipValues.map((v) => (
              <button key={v} className="chip" disabled={side === 'sell' && held === 0n} onClick={() => (side === 'buy' ? setInput(v) : setPercent(BigInt(v)))}>
                {side === 'buy' ? v : `${v}%`}
              </button>
            ))}
            <button className="chip" onClick={side === 'buy' ? setMaxBuy : () => setPercent(100n)}>{t('Max')}</button>
          </div>
        </div>
      </div>

      {(buy || sell) && hasAmount && (
        <dl className="flex flex-col gap-2 border-t pt-3 text-sm" style={{ borderColor: 'var(--border)' }}>
          {side === 'buy' && buy && (
            <>
              <Line label="You receive">{fmtTokens(buy[0])} {symbol}</Line>
              <Line label="Price impact">{impact(Number(buy[1]) / 1e6 / (Number(buy[0]) / 1e18), priceOf(info), true)}</Line>
              <Line label="Fees">{fmtUsdc(buy[2], 4)} USDC</Line>
              {buy[3] && <p className="text-xs" style={{ color: 'var(--success)' }}>{t('Graduates this token. Only {amount} USDC is spent.', { amount: fmtUsdc(buy[1]) })}</p>}
            </>
          )}
          {side === 'sell' && sell && (
            <>
              <Line label="You receive">{fmtUsdc(sell[0], 4)} USDC</Line>
              <Line label="Price impact">{impact(Number(sell[0]) / 1e6 / (Number(amount) / 1e18), priceOf(info), false)}</Line>
              <Line label="Fees">{fmtUsdc(sell[1], 4)} USDC</Line>
            </>
          )}
        </dl>
      )}

      {quoteFailed && <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>{t('This size can’t be traded right now.')}</p>}
      {insufficient && <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>{t('Insufficient balance.')} {side === 'buy' && <FaucetHint />}</p>}
      {side === 'buy' && paused.data && <p className="text-xs" style={{ color: 'var(--danger)' }}>{t('Buys are paused. Selling still works.')}</p>}

      {celebrate && <Celebration symbol={symbol} onClose={() => setCelebrate(false)} />}
      <TxButton
        status={flow.status}
        isConnected={isConnected}
        disabled={!ready}
        onClick={() => void submit()}
        idleLabel={side === 'buy' ? t('Buy {symbol}', { symbol }) : t('Sell {symbol}', { symbol })}
      />

      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--subtle)' }}>
        <span>{t('Slippage')}</span>
        <div className="flex gap-1">
          {SLIPPAGE.map((bps) => (
            <button key={bps} className="chip" data-active={slippageBps === bps} style={{ minHeight: 26, padding: '0 9px' }} onClick={() => setSlippageBps(bps)}>{bps / 100}%</button>
          ))}
        </div>
      </div>
    </section>
  )
}
