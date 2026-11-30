import { useT } from '@/lib/i18n'
import { useState } from 'react'
import { motion } from 'framer-motion'
import { GraduationCap } from 'lucide-react'

const COLORS = ['#acc6e9', '#e6c887', '#8dd89f', '#f4f6f1']

/** Full-screen burst shown when your own buy fills the curve and graduates the token. */
export function Celebration({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const t = useT()
  const [pieces] = useState(() =>
      Array.from({ length: 56 }, (_, i) => ({
        id: i,
        x: (Math.random() - 0.5) * 900,
        y: -(Math.random() * 520 + 80),
        rotate: Math.random() * 720 - 360,
        color: COLORS[i % COLORS.length],
        size: 6 + Math.random() * 6,
        delay: Math.random() * 0.15,
      })),
  )

  return (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          role="dialog"
          aria-label="Token graduated"
        >
          <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
          {pieces.map((p) => (
            <motion.span
              key={p.id}
              className="absolute left-1/2 top-1/2 rounded-sm"
              style={{ width: p.size, height: p.size * 0.5, background: p.color }}
              initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
              animate={{ x: p.x, y: [0, p.y, p.y + 700], opacity: [1, 1, 0], rotate: p.rotate }}
              transition={{ duration: 2.2, delay: p.delay, ease: 'easeOut' }}
            />
          ))}
          <motion.div
            className="card relative flex max-w-sm flex-col items-center gap-3 px-8 py-9 text-center"
            initial={{ scale: 0.85, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 22 }}
            style={{ borderColor: 'rgba(230,200,135,0.45)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex size-14 items-center justify-center rounded-2xl" style={{ background: 'rgba(230,200,135,0.14)' }}>
              <GraduationCap className="size-7" style={{ color: 'var(--crown)' }} aria-hidden />
            </div>
            <h2 className="display text-3xl font-bold text-balance">{t('${symbol} graduated', { symbol })}</h2>
            <p className="text-sm text-pretty" style={{ color: 'var(--muted)' }}>
              {t('Liquidity is now locked in the pool for good.')}
            </p>
            <button className="btn-primary mt-2" onClick={onClose}>{t('Keep trading')}</button>
          </motion.div>
        </motion.div>
  )
}
