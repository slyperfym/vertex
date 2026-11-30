import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export function TokenAvatar({
  symbol,
  image,
  size = 44,
  radius = 14,
}: {
  symbol: string
  image?: string
  size?: number
  radius?: number
}) {
  const h = hash(symbol)
  const hue = 195 + (h % 60)
  const hue2 = hue + 28
  return (
    <div
      className="relative shrink-0 overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `linear-gradient(135deg, hsl(${hue} 42% 38%), hsl(${hue2} 48% 22%))`,
        border: '1px solid rgba(255,255,255,0.14)',
      }}
    >
      {image ? (
        <img src={image} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span
          className="display absolute inset-0 flex items-center justify-center font-bold"
          style={{ fontSize: size * 0.36, color: 'rgba(255,255,255,0.92)' }}
        >
          {symbol.slice(0, 2).toUpperCase()}
        </span>
      )}
    </div>
  )
}

export function ProgressBar({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'success' | 'crown' }) {
  const color = tone === 'success' ? 'var(--success)' : tone === 'crown' ? 'var(--crown)' : 'var(--accent)'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.09)' }}>
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${Math.max(2, Math.min(100, value))}%`, background: color }}
      />
    </div>
  )
}

export function Sparkline({ points, up, width = 96, height = 28 }: { points: number[]; up: boolean; width?: number; height?: number }) {
  const gradientId = useId()
  if (points.length < 2) {
    return <div className="text-[11px]" style={{ color: 'var(--subtle)' }}>No trades yet</div>
  }
  const min = Math.min(...points)
  const max = Math.max(...points)
  const range = max - min || 1
  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * width
    const y = height - 2 - ((p - min) / range) * (height - 4)
    return [x, y] as const
  })
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const area = `${line} L${width} ${height} L0 ${height} Z`
  const color = up ? 'var(--success)' : 'var(--danger)'
  return (
    <svg width={width} height={height} className="overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'crown' | 'success' | 'danger' }) {
  const palette = {
    neutral: { bg: 'rgba(255,255,255,0.08)', fg: 'var(--muted)' },
    crown: { bg: 'rgba(230,200,135,0.14)', fg: 'var(--crown)' },
    success: { bg: 'rgba(141,216,159,0.13)', fg: 'var(--success)' },
    danger: { bg: 'rgba(232,109,122,0.14)', fg: 'var(--danger)' },
  }[tone]
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ background: palette.bg, color: palette.fg }}
    >
      {children}
    </span>
  )
}

export function Spinner({ className = 'size-4' }: { className?: string }) {
  return <Loader2 className={`${className} animate-spin`} aria-hidden />
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
      <h3 className="display text-xl font-semibold">{title}</h3>
      <p className="max-w-sm text-sm text-pretty" style={{ color: 'var(--muted)' }}>{body}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/** Eases toward a live value so updates read as movement instead of a jump. */
export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const [display, setDisplay] = useState(value)
  const current = useRef(value)

  useEffect(() => {
    let raf = 0
    const tick = () => {
      current.current += (value - current.current) * 0.14
      if (Math.abs(value - current.current) < Math.max(Math.abs(value) * 0.0005, 0.001)) current.current = value
      setDisplay(current.current)
      if (current.current !== value) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])

  return <span className="tabular">{format(display)}</span>
}

export function SkeletonRow() {
  return (
    <div className="flex animate-pulse items-center gap-3 px-4 py-3.5" aria-hidden>
      <div className="size-10 rounded-xl" style={{ background: 'var(--surface-strong)' }} />
      <div className="flex-1 space-y-2">
        <div className="h-3.5 w-1/3 rounded-full" style={{ background: 'var(--surface-strong)' }} />
        <div className="h-3 w-1/5 rounded-full" style={{ background: 'var(--surface)' }} />
      </div>
      <div className="h-4 w-14 rounded-full" style={{ background: 'var(--surface-strong)' }} />
    </div>
  )
}
