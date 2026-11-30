import { FaucetHint } from '@/components/FaucetHint'
import { IS_MAINNET } from '@/lib/network'
import { ExternalLink } from 'lucide-react'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { BASE_FEE_BPS, CHAIN, GRADUATION_CREATOR_BPS, GRADUATION_PROTOCOL_BPS, LAUNCHPAD_ADDRESS, MAX_CREATOR_TAX_BPS, SNIPER_START_BPS, SNIPER_WINDOW_SECONDS, USDC_ADDRESS, explorerAddress, graduationTarget } from '@/lib/protocol'
import { fmtUsdc, shortAddress } from '@/lib/format'
import { useT } from '@/lib/i18n'

const pct = (bps: number) => `${bps / 100}%`

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3 text-sm">
      <dt className="shrink-0" style={{ color: 'var(--subtle)' }}>{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  )
}

function AddressLink({ address }: { address: string }) {
  return (
    <a className="mono inline-flex items-center gap-1.5 text-xs hover:underline" href={explorerAddress(address)} target="_blank" rel="noreferrer">
      <span className="sm:hidden">{shortAddress(address)}</span>
      <span className="hidden sm:inline">{address}</span>
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  )
}

/** One-screen explainer for people opening the site cold: what it is, how it works, what it costs, where the contracts are. */
export function AboutView() {
  const t = useT()
  const { virtualUsdc, creationFee } = useLaunchpadData()
  const target = virtualUsdc ? graduationTarget(virtualUsdc) : undefined

  const steps = [
    [t('Launch'), t('Pick a name and image, set an optional creator tax of up to {max}%, and optionally buy first and lock your tokens.', { max: MAX_CREATOR_TAX_BPS / 100 })],
    [t('Trade on the curve'), t('Buy and sell with USDC. The price moves with every trade, and early buyers pay a sniper tax that fades out.')],
    [t('Graduate'), t('When the curve sells out{raise}, liquidity moves into a pool inside the contract. Nobody can withdraw it, not even the owner.', { raise: target ? ` (~${fmtUsdc(target, 0)} USDC)` : '' })],
    [t('Earn'), t('Creators earn on every trade. Anyone can share a referral link and earn a cut of the fees from people they bring.')],
  ]

  const tryIt: [string, string][] = [
    [t('Connect a wallet'), t('Use a browser wallet such as MetaMask. The app switches it to Arc Testnet for you.')],
    [t('Get test USDC'), t('USDC is also the gas token on Arc. The faucet gives free testnet USDC.')],
    [t('Launch or trade'), t('Launch your own token with a small first buy, or buy and sell one of the existing tokens.')],
    [t('Share your link'), t('Open Portfolio, copy your referral link, and earn a cut of the fees from people you bring.')],
  ]

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="display text-2xl font-bold">{t('About Vertex')}</h1>
        <p className="text-pretty" style={{ color: 'var(--muted)' }}>
          {IS_MAINNET ? t('A USDC token launchpad on Arc. Launch a token, trade it on a bonding curve, and watch it graduate into a liquidity pool that is locked forever.') : t('A USDC token launchpad on Arc Testnet. Launch a token, trade it on a bonding curve, and watch it graduate into a liquidity pool that is locked forever.')}
        </p>
      </header>

      <section aria-label="How it works">
        <h2 className="mb-3 text-sm font-medium">{t('How it works')}</h2>
        <ol className="card divide">
          {steps.map(([title, body], i) => (
            <li key={title} className="flex gap-4 px-4 py-3.5">
              <span className="tabular mt-0.5 w-5 shrink-0 text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{i + 1}</span>
              <div>
                <div className="font-semibold">{title}</div>
                <p className="mt-0.5 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {!IS_MAINNET && (
        <section aria-label="Try it">
          <h2 className="mb-3 text-sm font-medium">{t('Try it on testnet')}</h2>
          <ol className="card divide">
            {tryIt.map(([title, body], i) => (
              <li key={title} className="flex gap-4 px-4 py-3.5">
                <span className="tabular mt-0.5 w-5 shrink-0 text-sm font-semibold" style={{ color: 'var(--subtle)' }}>{i + 1}</span>
                <div>
                  <div className="font-semibold">{title}</div>
                  <p className="mt-0.5 text-sm text-pretty" style={{ color: 'var(--muted)' }}>{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <FaucetHint className="btn-ghost inline-flex items-center gap-1" />
            <a className="btn-primary" href="#/create">{t('Launch a token')}</a>
          </div>
        </section>
      )}

      <section aria-label="Fees">
        <h2 className="mb-1 text-sm font-medium">{t('Fees')}</h2>
        <dl className="card divide px-4">
          <Row label={t('Launch fee')}>{creationFee !== undefined ? `${fmtUsdc(creationFee)} USDC` : '-'}</Row>
          <Row label={t('Trading fee')}>{t('{pct} per trade, split 70% creator and 30% protocol', { pct: pct(BASE_FEE_BPS) })}</Row>
          <Row label={t('Creator tax')}>{t('0 to {max}%, set at launch, all to the creator', { max: MAX_CREATOR_TAX_BPS / 100 })}</Row>
          <Row label={t('Sniper tax')}>{t('{pct} on buys, fading to 0 in {sec}s. The creator is exempt.', { pct: pct(SNIPER_START_BPS), sec: SNIPER_WINDOW_SECONDS })}</Row>
          <Row label={t('Referral')}>{t('Half of the protocol share of the trading fee')}</Row>
          <Row label={t('Graduation')}>{t('{p}% to the protocol, {c}% bonus to the creator', { p: GRADUATION_PROTOCOL_BPS / 100, c: GRADUATION_CREATOR_BPS / 100 })}</Row>
        </dl>
      </section>

      <section aria-label="Contracts">
        <h2 className="mb-1 text-sm font-medium">{t('Contracts')}</h2>
        <dl className="card divide px-4">
          {LAUNCHPAD_ADDRESS && (
            <Row label={t('Launchpad')}>
              <div className="flex flex-col items-end gap-1">
                <AddressLink address={LAUNCHPAD_ADDRESS} />
                <span className="text-xs font-normal" style={{ color: 'var(--success)' }}>{t('Source verified on the explorer')}</span>
              </div>
            </Row>
          )}
          <Row label={t('Quote asset')}>
            <div className="flex flex-col items-end gap-1">
              <AddressLink address={USDC_ADDRESS} />
              <span className="text-xs font-normal" style={{ color: 'var(--subtle)' }}>{t('Circle USDC, also the gas token on Arc')}</span>
            </div>
          </Row>
          <Row label={t('Network')}>{CHAIN.name}</Row>
        </dl>
        <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>{t('Each launch deploys its own token contract. Find it on the token page.')}</p>
      </section>

      <p className="rounded-lg px-4 py-3 text-sm text-pretty" style={{ background: 'var(--surface)', color: 'var(--muted)' }}>
        {IS_MAINNET ? t('Real funds are at risk. Transactions cannot be undone, and tokens launched here can lose all of their value.') : t('Testnet only. The contracts have not been independently audited and the tokens have no real value.')}
      </p>
    </div>
  )
}
