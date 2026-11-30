import { useEffect, useState, type ReactNode } from 'react'
import { FastClockContext, SlowClockContext } from '@/hooks/useClock'

const unix = () => Math.floor(Date.now() / 1000)

/** Keeps the clocks outside the data context, so a tick only re-renders components that read time. */
export function ClockProvider({ children }: { children: ReactNode }) {
  const [fast, setFast] = useState(unix)
  const [slow, setSlow] = useState(unix)
  useEffect(() => {
    const a = setInterval(() => setFast(unix()), 1000)
    const b = setInterval(() => setSlow(unix()), 10_000)
    return () => {
      clearInterval(a)
      clearInterval(b)
    }
  }, [])
  return (
    <FastClockContext.Provider value={fast}>
      <SlowClockContext.Provider value={slow}>{children}</SlowClockContext.Provider>
    </FastClockContext.Provider>
  )
}
