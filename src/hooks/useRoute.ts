import { useCallback, useEffect, useState } from 'react'

export type Route =
  | { name: 'explore' }
  | { name: 'create' }
  | { name: 'portfolio' }
  | { name: 'admin' }
  | { name: 'leaderboard' }
  | { name: 'about' }
  | { name: 'token'; id: number }

function parse(hash: string): Route {
  const path = hash.replace(/^#\/?/, '')
  if (path === 'create') return { name: 'create' }
  if (path === 'portfolio') return { name: 'portfolio' }
  if (path === 'admin') return { name: 'admin' }
  if (path === 'leaderboard') return { name: 'leaderboard' }
  if (path === 'about') return { name: 'about' }
  const match = path.match(/^token\/(\d+)$/)
  if (match) return { name: 'token', id: Number(match[1]) }
  return { name: 'explore' }
}

export function toHash(route: Route): string {
  switch (route.name) {
    case 'create':
      return '#/create'
    case 'portfolio':
      return '#/portfolio'
    case 'admin':
      return '#/admin'
    case 'leaderboard':
      return '#/leaderboard'
    case 'about':
      return '#/about'
    case 'token':
      return `#/token/${route.id}`
    default:
      return '#/'
  }
}

export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash))

  useEffect(() => {
    const onChange = () => {
      setRoute(parse(window.location.hash))
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const navigate = useCallback((next: Route) => {
    window.location.hash = toHash(next)
  }, [])

  return { route, navigate }
}
