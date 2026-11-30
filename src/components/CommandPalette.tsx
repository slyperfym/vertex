import { useT } from '@/lib/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Search } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { describeToken } from '@/hooks/useTokenDisplay'
import { marketCapOf } from '@/lib/protocol'
import { fmtCompactUsd } from '@/lib/format'
import { TokenAvatar } from '@/components/ui'

interface Item {
  key: string
  label: string
  hint: string
  hash: string
  symbol?: string
  image?: string
}

const PAGES: Item[] = [
  { key: 'p-explore', label: 'Explore tokens', hint: 'Page', hash: '#/' },
  { key: 'p-create', label: 'Launch a token', hint: 'Page', hash: '#/create' },
  { key: 'p-leaderboard', label: 'Leaderboard', hint: 'Page', hash: '#/leaderboard' },
  { key: 'p-portfolio', label: 'Portfolio', hint: 'Page', hash: '#/portfolio' },
  { key: 'p-about', label: 'About', hint: 'Page', hash: '#/about' },
  { key: 'p-admin', label: 'Admin', hint: 'Page', hash: '#/admin' },
]

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const { tokens, created } = useLaunchpadData()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(timer)
  }, [open])

  const close = () => {
    setQuery('')
    setIndex(0)
    onClose()
  }

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    const tokenItems: Item[] = tokens
      .map((info) => ({ info, d: describeToken(info, created) }))
      .filter(({ info, d }) => !q || d.name.toLowerCase().includes(q) || d.symbol.toLowerCase().includes(q) || info.token.toLowerCase() === q)
      .sort((a, b) => marketCapOf(b.info) - marketCapOf(a.info))
      .slice(0, 8)
      .map(({ info, d }) => ({ key: `t-${info.id}`, label: d.name, hint: `$${d.symbol} · ${fmtCompactUsd(marketCapOf(info))}`, hash: `#/token/${info.id}`, symbol: d.symbol, image: d.image }))
    const pages = PAGES.filter((p) => !q || p.label.toLowerCase().includes(q))
    return [...pages, ...tokenItems]
  }, [query, tokens, created])

  const go = (item: Item | undefined) => {
    if (!item) return
    window.location.hash = item.hash
    close()
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[14vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <motion.div
            className="card relative w-full max-w-lg overflow-hidden"
            initial={{ y: -12, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -8, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Search"
          >
            <div className="flex items-center gap-3 border-b px-4" style={{ borderColor: 'var(--border)' }}>
              <Search className="size-4 shrink-0" style={{ color: 'var(--subtle)' }} aria-hidden />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)) }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
                  else if (e.key === 'Enter') go(items[index])
                  else if (e.key === 'Escape') close()
                }}
                placeholder={t('Search tokens, symbols, pages')}
                aria-label="Search tokens and pages"
                className="h-14 w-full bg-transparent text-sm outline-none placeholder:opacity-50"
              />
              <kbd className="mono rounded-md border px-1.5 py-0.5 text-[10px]" style={{ borderColor: 'var(--border)', color: 'var(--subtle)' }}>ESC</kbd>
            </div>
            <ul className="scroll-thin max-h-80 overflow-y-auto p-2" role="listbox">
              {items.length === 0 && <li className="px-3 py-8 text-center text-sm" style={{ color: 'var(--subtle)' }}>{t('Nothing matches')} “{query}”.</li>}
              {items.map((item, i) => (
                <li key={item.key} role="option" aria-selected={i === index}>
                  <button
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
                    style={{ background: i === index ? 'var(--surface-strong)' : 'transparent' }}
                    onMouseEnter={() => setIndex(i)}
                    onClick={() => go(item)}
                  >
                    {item.symbol ? <TokenAvatar symbol={item.symbol} image={item.image} size={28} radius={9} /> : <span className="size-7 rounded-lg" style={{ background: 'var(--surface)' }} aria-hidden />}
                    <span className="flex-1 truncate text-sm font-medium">{t(item.label)}</span>
                    <span className="tabular text-xs" style={{ color: 'var(--subtle)' }}>{t(item.hint)}</span>
                    {i === index && <CornerDownLeft className="size-3.5" style={{ color: 'var(--subtle)' }} aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
