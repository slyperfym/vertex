import { createContext, useContext } from 'react'

/** Unix seconds, updated every second. Only for countdowns (for example the sniper tax). */
export const FastClockContext = createContext<number>(Math.floor(Date.now() / 1000))
/** Unix seconds, updated every 10 seconds. Enough for relative times and 24h windows, and cheap for long lists. */
export const SlowClockContext = createContext<number>(Math.floor(Date.now() / 1000))

export const useNow = (): number => useContext(FastClockContext)
export const useNowSlow = (): number => useContext(SlowClockContext)
