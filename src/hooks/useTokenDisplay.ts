import type { CreatedEvent } from '@/hooks/useLaunchpadData'
import type { TokenInfo } from '@/lib/protocol'
import type { TokenMetadata } from '@/lib/format'

export interface TokenDisplay {
  name: string
  symbol: string
  image?: string
  description?: string
  meta: TokenMetadata
}

/** Name, symbol and metadata come from the TokenCreated event; fall back while it is still syncing. */
export function describeToken(info: TokenInfo, created: ReadonlyMap<number, CreatedEvent>): TokenDisplay {
  const event = created.get(Number(info.id))
  return {
    name: event?.name ?? `Token #${info.id}`,
    symbol: event?.symbol ?? `T${info.id}`,
    image: event?.meta.image,
    description: event?.meta.description,
    meta: event?.meta ?? {},
  }
}
