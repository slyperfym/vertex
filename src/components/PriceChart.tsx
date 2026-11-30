import { useT } from '@/lib/i18n'
import { useMemo, useRef, useState } from 'react'
import { fmtPrice, fmtUsdc } from '@/lib/format'
import type { PricePoint } from '@/lib/series'

const W = 720
const H = 300
const VOL_H = 54
const PAD = { top: 14, right: 10, bottom: 20, left: 10 }
const PRICE_BOTTOM = H - PAD.bottom - VOL_H - 8

type Mode = 'line' | 'candles'
const INTERVALS = [
  { id: '1m', sec: 60 },
  { id: '5m', sec: 300 },
  { id: '15m', sec: 900 },
  { id: '1h', sec: 3600 },
] as const

interface Candle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: bigint
  trades: number
}

function axisTime(ts: number, withDate: boolean): string {
  const d = new Date(ts * 1000)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return withDate ? `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}` : time
}

function buildCandles(points: readonly PricePoint[], bucketSec: number): Candle[] {
  const out: Candle[] = []
  let prevClose = points[0]?.price ?? 0
  for (const p of points) {
    const t = Math.floor(p.ts / bucketSec) * bucketSec
    const last = out[out.length - 1]
    const vol = p.trade?.usdc ?? 0n
    if (last && last.t === t) {
      last.h = Math.max(last.h, p.price)
      last.l = Math.min(last.l, p.price)
      last.c = p.price
      last.v += vol
      if (p.trade) last.trades += 1
    } else {
      out.push({ t, o: prevClose, h: Math.max(prevClose, p.price), l: Math.min(prevClose, p.price), c: p.price, v: vol, trades: p.trade ? 1 : 0 })
    }
    prevClose = p.price
  }
  return out
}

function clock(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** Price chart from real onchain trades: line or candlesticks with volume, scrubbable. */
export function PriceChart({ points }: { points: PricePoint[] }) {
  const t = useT()
  const ref = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [mode, setMode] = useState<Mode>('line')
  const [interval, setIntervalId] = useState<(typeof INTERVALS)[number]['id']>('1m')

  const candles = useMemo(() => {
    const sec = INTERVALS.find((i) => i.id === interval)?.sec ?? 60
    if (mode === 'candles') return buildCandles(points, sec)
    // Line mode: one "candle" per trade so volume bars line up with each print.
    return points.map<Candle>((p) => ({ t: p.ts, o: p.price, h: p.price, l: p.price, c: p.price, v: p.trade?.usdc ?? 0n, trades: p.trade ? 1 : 0 }))
  }, [points, mode, interval])

  const geo = useMemo(() => {
    if (candles.length < 2) return null
    const lo0 = Math.min(...candles.map((c) => c.l))
    const hi0 = Math.max(...candles.map((c) => c.h))
    const pad = (hi0 - lo0 || hi0 || 1) * 0.12
    const lo = Math.max(0, lo0 - pad)
    const hi = hi0 + pad
    const innerW = W - PAD.left - PAD.right
    const slot = innerW / candles.length
    const y = (price: number) => PAD.top + (PRICE_BOTTOM - PAD.top) - ((price - lo) / (hi - lo || 1)) * (PRICE_BOTTOM - PAD.top)
    const maxVol = candles.reduce((m, c) => (c.v > m ? c.v : m), 0n) || 1n
    const xs = candles.map((_, i) => PAD.left + slot * (i + 0.5))
    const line = candles.map((c, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)} ${y(c.c).toFixed(1)}`).join(' ')
    const area = `${line} L${xs[xs.length - 1]} ${PRICE_BOTTOM} L${xs[0]} ${PRICE_BOTTOM} Z`
    return { slot, y, maxVol, xs, line, area }
  }, [candles])

  if (!geo) {
    return (
      <div className="flex h-72 flex-col items-center justify-center gap-1 rounded-2xl text-sm" style={{ background: 'rgba(7,16,29,0.4)', color: 'var(--subtle)' }}>
        <span className="display text-base font-semibold" style={{ color: 'var(--muted)' }}>{t('Waiting for the first trade')}</span>
        {t('The chart draws itself from live onchain trades.')}
      </div>
    )
  }

  const first = candles[0]
  const lastC = candles[candles.length - 1]
  const up = lastC.c >= first.o
  const color = up ? 'var(--success)' : 'var(--danger)'
  const multiDay = candles.length > 1 && candles[candles.length - 1].t - candles[0].t > 86400
  const active = hover ?? candles.length - 1
  const a = candles[active]
  const bodyW = Math.max(3, Math.min(22, geo.slot * 0.62))

  const onMove = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const x = ((clientX - rect.left) / rect.width) * W
    const idx = Math.floor((x - PAD.left) / geo.slot)
    setHover(Math.min(candles.length - 1, Math.max(0, idx)))
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="display tabular text-2xl font-bold">{fmtPrice(a.c)}</div>
          <div className="tabular text-xs" style={{ color: 'var(--subtle)' }}>
            {clock(a.t)}
            {mode === 'candles' && ` · O ${fmtPrice(a.o)} H ${fmtPrice(a.h)} L ${fmtPrice(a.l)}`}
            {a.v > 0n && ` · vol ${fmtUsdc(a.v)} USDC`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Chart settings">
          {(['line', 'candles'] as const).map((m) => (
            <button key={m} className="chip capitalize" data-active={mode === m} onClick={() => setMode(m)}>{m}</button>
          ))}
          {mode === 'candles' &&
            INTERVALS.map((i) => (
              <button key={i.id} className="chip" data-active={interval === i.id} onClick={() => setIntervalId(i.id)}>{i.id}</button>
            ))}
        </div>
      </div>

      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="h-72 w-full touch-none" role="img" aria-label="Token price history" onPointerMove={(e) => onMove(e.clientX)} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((r) => (
          <line key={r} x1={PAD.left} x2={W - PAD.right} y1={PAD.top + (PRICE_BOTTOM - PAD.top) * r} y2={PAD.top + (PRICE_BOTTOM - PAD.top) * r} stroke="rgba(255,255,255,0.06)" />
        ))}

        {mode === 'line' ? (
          <>
            <path d={geo.area} fill="url(#chart-fill)" />
            <path d={geo.line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : (
          candles.map((c, i) => {
            const green = c.c >= c.o
            const col = green ? 'var(--success)' : 'var(--danger)'
            const top = geo.y(Math.max(c.o, c.c))
            const bottom = geo.y(Math.min(c.o, c.c))
            return (
              <g key={c.t}>
                <line x1={geo.xs[i]} x2={geo.xs[i]} y1={geo.y(c.h)} y2={geo.y(c.l)} stroke={col} strokeWidth={1.4} />
                <rect x={geo.xs[i] - bodyW / 2} y={top} width={bodyW} height={Math.max(2, bottom - top)} rx={1.5} fill={col} />
              </g>
            )
          })
        )}

        {candles.map((c, i) => {
          const h = Number((c.v * BigInt(VOL_H)) / geo.maxVol)
          return (
            <rect key={`v${c.t}-${i}`} x={geo.xs[i] - bodyW / 2} y={H - PAD.bottom - h} width={bodyW} height={Math.max(c.v > 0n ? 1.5 : 0, h)} rx={1} fill="rgba(172,198,233,0.28)" />
          )
        })}

        <line x1={geo.xs[active]} x2={geo.xs[active]} y1={PAD.top} y2={H - PAD.bottom} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 4" />
        {mode === 'line' && <circle cx={geo.xs[active]} cy={geo.y(a.c)} r={5} fill={color} stroke="#0d1b2f" strokeWidth={2} />}
              {candles.length > 1 && (
          <>
            <text x={PAD.left} y={H - 5} fontSize="11" style={{ fill: 'var(--subtle)' }}>{axisTime(candles[0].t, multiDay)}</text>
            <text x={W - PAD.right} y={H - 5} fontSize="11" textAnchor="end" style={{ fill: 'var(--subtle)' }}>{axisTime(candles[candles.length - 1].t, multiDay)}</text>
          </>
        )}
      </svg>
    </div>
  )
}
