import { ExternalLink } from 'lucide-react'
import { IS_MAINNET } from '@/lib/network'
import { useT } from '@/lib/i18n'

// Circle's public testnet faucet, as listed in the Arc docs.
const FAUCET_URL = 'https://faucet.circle.com'

/** Link to the testnet faucet. Renders nothing on mainnet. */
export function FaucetHint({ className }: { className?: string }) {
  const t = useT()
  if (IS_MAINNET) return null
  return (
    <a className={className ?? 'inline-flex items-center gap-1 underline'} href={FAUCET_URL} target="_blank" rel="noreferrer">
      {t('Get test USDC')} <ExternalLink className="size-3" aria-hidden />
    </a>
  )
}
