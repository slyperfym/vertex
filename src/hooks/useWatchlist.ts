import { useCallback, useEffect, useState } from 'react'

const KEY = 'vertex:watchlist'
const EVENT = 'vertex:watchlist-changed'

function read(): number[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((v): v is number => typeof v === 'number') : []
  } catch {
    return []
  }
}

/** Per-browser watchlist of token ids in localStorage, shared by every component and synced across tabs. */
export function useWatchlist() {
  const [ids, setIds] = useState<number[]>(read)

  useEffect(() => {
    const sync = () => setIds(read())
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) sync()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(EVENT, sync)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(EVENT, sync)
    }
  }, [])

  const toggle = useCallback((id: number) => {
    const current = read()
    const next = current.includes(id) ? current.filter((v) => v !== id) : [...current, id]
    window.localStorage.setItem(KEY, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
  }, [])

  return { ids, has: (id: number) => ids.includes(id), toggle }
}
