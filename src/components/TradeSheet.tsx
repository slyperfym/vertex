import { useT } from '@/lib/i18n'
import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeftRight, X } from 'lucide-react'

/** Mobile bottom sheet that hosts the trade panel. */
export function TradeSheet({ open, onOpen, onClose, children }: { open: boolean; onOpen: () => void; onClose: () => void; children: ReactNode }) {
  const tr = useT()
  return (
    <>
      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t p-3 pr-52 sm:pr-3 lg:hidden"
        style={{ background: 'rgba(10,20,34,0.98)', borderColor: 'var(--border)' }}
      >
        <button className="btn-primary w-full" style={{ minHeight: 52 }} onClick={onOpen}>
          <ArrowLeftRight className="size-4" aria-hidden /> {tr('Trade')}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
            <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
            <motion.div
              className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-3 pb-16"
              style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-label="Trade"
            >
              <div className="flex items-center justify-between px-2 pb-2 pt-1">
                <div className="mx-auto h-1 w-10 rounded-full bg-white/15" />
                <button className="absolute right-4 top-3 rounded-lg p-2" onClick={onClose} aria-label="Close trade panel"><X className="size-4" aria-hidden /></button>
              </div>
              {children}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
