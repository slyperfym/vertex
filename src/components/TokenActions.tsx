import { useAccount } from 'wagmi'
import { useEffect, useState } from 'react'
import { Check, EyeOff, Link2, Star } from 'lucide-react'
import { buildShareLink } from '@/lib/share'

const ICON_BTN = { width: 36, padding: 0 } as const

export function WatchButton({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="btn-ghost"
      style={ICON_BTN}
      aria-pressed={active}
      aria-label={active ? 'Remove from watchlist' : 'Add to watchlist'}
      title={active ? 'Watching' : 'Watch'}
      onClick={onToggle}
    >
      <Star className="size-4" style={{ color: active ? 'var(--crown)' : 'currentColor' }} fill={active ? 'var(--crown)' : 'none'} aria-hidden />
    </button>
  )
}

export function ShareButton({ id }: { id: number }) {
  const { address } = useAccount()
  const [link, setLink] = useState<string>()
  const [copied, setCopied] = useState(false)

  // Resolve the public link once, so the click handler can copy synchronously.
  useEffect(() => {
    let live = true
    void buildShareLink(`/${address ? `?ref=${address}` : ''}#/token/${id}`).then((url) => {
      if (live) setLink(url)
    })
    return () => {
      live = false
    }
  }, [id, address])

  return (
    <button
      type="button"
      className="btn-ghost"
      style={ICON_BTN}
      disabled={!link}
      aria-label={copied ? 'Link copied' : 'Copy share link'}
      title={copied ? 'Link copied' : 'Copy link'}
      onClick={() => {
        if (!link) return
        void navigator.clipboard.writeText(link).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check className="size-4" style={{ color: 'var(--success)' }} aria-hidden /> : <Link2 className="size-4" aria-hidden />}
    </button>
  )
}

export function HideButton({ onHide }: { onHide: () => void }) {
  return (
    <button type="button" className="btn-ghost" style={ICON_BTN} aria-label="Hide this token" title="Hide this token" onClick={onHide}>
      <EyeOff className="size-4" aria-hidden />
    </button>
  )
}
