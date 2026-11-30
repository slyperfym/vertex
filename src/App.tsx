import { NetworkNotice } from '@/components/NetworkNotice'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import { ClockProvider } from '@/components/ClockProvider'
import { captureReferral } from '@/lib/referral'
import { Suspense, lazy, useEffect, useState } from 'react'
import { Header } from '@/components/Header'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Footer } from '@/components/Footer'
import { CommandPalette } from '@/components/CommandPalette'
import { WatchAlerts } from '@/components/WatchAlerts'
import { ExploreView } from '@/components/ExploreView'
import { NotDeployed } from '@/components/NotDeployed'
import { LaunchpadDataProvider } from '@/components/LaunchpadProvider'
import { I18nProvider } from '@/components/I18nProvider'
import { useRoute } from '@/hooks/useRoute'
import { LAUNCHPAD_ADDRESS } from '@/lib/protocol'

const CreateView = lazy(() => import('@/components/CreateView').then((m) => ({ default: m.CreateView })))
const TokenView = lazy(() => import('@/components/TokenView').then((m) => ({ default: m.TokenView })))
const PortfolioView = lazy(() => import('@/components/PortfolioView').then((m) => ({ default: m.PortfolioView })))
const LeaderboardView = lazy(() => import('@/components/LeaderboardView').then((m) => ({ default: m.LeaderboardView })))
const AboutView = lazy(() => import('@/components/AboutView').then((m) => ({ default: m.AboutView })))
const AdminView = lazy(() => import('@/components/AdminView').then((m) => ({ default: m.AdminView })))

function PageFallback() {
  return <div className="py-24 text-center text-sm" style={{ color: 'var(--subtle)' }} role="status">Loading</div>
}

export default function App() {
  const { route } = useRoute()
  useEffect(() => captureReferral(), [])
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <I18nProvider>
    <ClockProvider>
    <LaunchpadDataProvider>
      <div className="flex min-h-dvh flex-col">
        <NetworkNotice />
        <Header route={route} onSearch={() => setPaletteOpen(true)} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-14 pt-6">
          <ErrorBoundary key={route.name === 'token' ? `t${route.id}` : route.name}>
          <Suspense fallback={<PageFallback />}>
          {!LAUNCHPAD_ADDRESS ? (
            <NotDeployed />
          ) : route.name === 'create' ? (
            <CreateView />
          ) : route.name === 'portfolio' ? (
            <PortfolioView />
          ) : route.name === 'leaderboard' ? (
            <LeaderboardView />
          ) : route.name === 'about' ? (
            <AboutView />
          ) : route.name === 'admin' ? (
            <AdminView />
          ) : route.name === 'token' ? (
            <TokenView id={route.id} />
          ) : (
            <ExploreView />
          )}
          </Suspense>
          </ErrorBoundary>
        </main>
        <Footer />
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <WatchAlerts />
      </div>
    </LaunchpadDataProvider>
    </ClockProvider>
    </I18nProvider>
  )
}
