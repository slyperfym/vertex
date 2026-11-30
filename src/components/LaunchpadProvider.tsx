import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient, useReadContracts } from 'wagmi'
import { createPublicClient, erc20Abi, http, parseEventLogs, type PublicClient } from 'viem'
import { FALLBACK_URLS } from '@/config'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, DEPLOY_BLOCK, LAUNCHPAD_ADDRESS, pickKing, type TokenInfo } from '@/lib/protocol'
import { parseMetadata } from '@/lib/format'
import { isBlocked } from '@/lib/moderation'
import { fetchIndexerLogs } from '@/lib/indexer'
import { loadSnapshot, saveSnapshot, snapshotKey } from '@/lib/cache'
import {
  LaunchpadContext,
  type CommentEvent,
  type CreatedEvent,
  type LaunchpadData,
  type TradeEvent,
} from '@/hooks/useLaunchpadData'

// Arc's public RPC rejects wide eth_getLogs ranges (2000 blocks fails, 500 works). Start at 500 and halve on error.
const START_CHUNK = 500n
const MIN_CHUNK = 50n
// Long backfills go through a fallback RPC that accepts wide windows (the primary caps at about 2,000 blocks).
// The newest NEAR_HEAD blocks always go through the primary client, so a lagging backend cannot hide fresh events.
const BULK_CHUNK = 50_000n
const BULK_MIN_CHUNK = 2000n
const NEAR_HEAD = 1500n
const POLL_MS = 5000
const MAX_BACKOFF_MS = 30_000
// Arc's primary RPC sits behind several backends at slightly different heights: stay a block behind the head.
const HEAD_MARGIN = 1n
// Re-scan a few blocks behind the saved cursor; duplicates are dropped by event key.
const CURSOR_OVERLAP = 20n
const CACHE_KEY = LAUNCHPAD_ADDRESS ? snapshotKey(CHAIN_ID, LAUNCHPAD_ADDRESS, DEPLOY_BLOCK) : undefined

/**
 * First block worth scanning: shortly before the first launch. Public RPCs prune old logs and cap range sizes,
 * so scanning from the deployment block would be slow and, on some nodes, fail outright.
 */
async function estimateStart(client: PublicClient, address: `0x${string}`, head: bigint): Promise<bigint> {
  const floor: bigint = DEPLOY_BLOCK ?? 0n
  const first = await client.readContract({ address, abi: launchpadAbi, functionName: 'getToken', args: [1n] })
  const sample: bigint = head > 50_000n ? head - 50_000n : 0n
  const [newest, older] = await Promise.all([client.getBlock({ blockNumber: head }), client.getBlock({ blockNumber: sample })])
  const blocks = Number(head - sample)
  const perBlock = blocks > 0 && newest.timestamp > older.timestamp ? Number(newest.timestamp - older.timestamp) / blocks : 0.6
  const back = Math.max(0, Math.ceil((Number(newest.timestamp) - Number(first.createdAt)) / perBlock))
  // Generous margin: block times drift, and a few thousand extra blocks cost one extra request.
  const start = head - BigInt(back) - 5000n - BigInt(Math.floor(back * 0.1))
  return start > floor ? start : floor
}

export function LaunchpadDataProvider({ children }: { children: ReactNode }) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  const [created, setCreated] = useState<Map<number, CreatedEvent>>(new Map())
  const [trades, setTrades] = useState<TradeEvent[]>([])
  const [comments, setComments] = useState<CommentEvent[]>([])
  const [syncing, setSyncing] = useState(Boolean(LAUNCHPAD_ADDRESS))
  const [syncError, setSyncError] = useState(false)
  const [head, setHead] = useState<bigint>()
  const [cacheReady, setCacheReady] = useState(!CACHE_KEY)
  const cursor = useRef<bigint | null>(null)
  const syncNow = useRef<(() => void) | null>(null)
  const seen = useRef<Set<string>>(new Set())

  // Restore cached events first, so a reload only has to fetch what happened since.
  useEffect(() => {
    if (!CACHE_KEY) return
    let live = true
    void loadSnapshot(CACHE_KEY).then((snap) => {
      if (!live) return
      if (snap) {
        for (const t of snap.trades) seen.current.add(t.key)
        for (const c of snap.comments) seen.current.add(c.key)
        cursor.current = snap.cursor
        setCreated(new Map(snap.created.map((c) => [c.id, c])))
        setTrades(snap.trades)
        setComments(snap.comments)
      }
      setCacheReady(true)
    })
    return () => {
      live = false
    }
  }, [])

  // Persist events (debounced) with the cursor, so the next load resumes instead of rescanning.
  useEffect(() => {
    if (!CACHE_KEY || !cacheReady || cursor.current === null) return
    const timer = setTimeout(() => {
      if (cursor.current === null) return
      const resume = cursor.current > CURSOR_OVERLAP ? cursor.current - CURSOR_OVERLAP : 0n
      void saveSnapshot(CACHE_KEY, { cursor: resume, created: [...created.values()], trades, comments })
    }, 1500)
    return () => clearTimeout(timer)
  }, [created, trades, comments, cacheReady, syncing])

  // Incremental log sync: backfill from the deployment block, then follow the head.
  useEffect(() => {
    if (!client || !LAUNCHPAD_ADDRESS || !cacheReady) return
    const address = LAUNCHPAD_ADDRESS
    let cancelled = false
    let busy = false
    let chunk = START_CHUNK
    let bulkChunk = BULK_CHUNK
    let bulkOk = FALLBACK_URLS.length > 0
    const bulk = FALLBACK_URLS[0] ? createPublicClient({ transport: http(FALLBACK_URLS[0], { retryCount: 1 }) }) : undefined
    let delay = POLL_MS
    let timer: ReturnType<typeof setTimeout> | undefined

    type RawLogs = Awaited<ReturnType<typeof client.getLogs>>
    const processRaw = (raw: RawLogs) => {
      const logs = parseEventLogs({ abi: launchpadAbi, logs: raw, strict: true })
      if (cancelled) return
      const newCreated: CreatedEvent[] = []
      const newTrades: TradeEvent[] = []
      const newComments: CommentEvent[] = []
      for (const log of logs) {
        if (!log.transactionHash) continue
        const key = `${log.transactionHash}-${log.logIndex}`
        if (seen.current.has(key)) continue
        seen.current.add(key)
        if (log.eventName === 'TokenCreated') {
          const a = log.args
          newCreated.push({
            id: Number(a.id),
            token: a.token,
            creator: a.creator,
            name: a.name,
            symbol: a.symbol,
            meta: parseMetadata(a.metadata),
            creatorTaxBps: Number(a.creatorTaxBps),
            ts: Number(a.timestamp),
          })
        } else if (log.eventName === 'Trade') {
          const a = log.args
          newTrades.push({
            key,
            id: Number(a.id),
            trader: a.trader,
            isBuy: a.isBuy,
            usdc: a.usdcAmount,
            tokens: a.tokenAmount,
            fee: a.feeUsdc,
            u: a.uReserve,
            v: a.tReserve,
            graduated: a.graduated,
            ts: Number(a.timestamp),
            txHash: log.transactionHash,
          })
        } else if (log.eventName === 'CommentPosted') {
          const a = log.args
          newComments.push({ key, id: Number(a.id), author: a.author, text: a.text, ts: Number(a.timestamp) })
        }
      }
      if (newCreated.length) {
        setCreated((prev) => {
          const next = new Map(prev)
          for (const c of newCreated) next.set(c.id, c)
          return next
        })
      }
      if (newTrades.length) setTrades((prev) => [...prev, ...newTrades])
      if (newComments.length) setComments((prev) => [...prev, ...newComments])
    }

    const sync = async () => {
      if (busy) return
      busy = true
      try {
        const tip: bigint = await client.getBlockNumber()
        const head: bigint = tip > HEAD_MARGIN ? tip - HEAD_MARGIN : tip
        if (!cancelled) setHead(tip)
        // Never crawl from genesis: start at the deployment block, else a bounded lookback.
        const lookback: bigint = head > 2000n ? head - 2000n : 0n
        let position: bigint = cursor.current ?? DEPLOY_BLOCK ?? lookback
        if (cursor.current === null) {
          // Nothing launched yet means nothing to backfill: start near the head instead of at the deployment block.
          const count = await client.readContract({ address, abi: launchpadAbi, functionName: 'tokenCount' })
          if (count === 0n) {
            position = head > 100n ? head - 100n : 0n
          } else {
            try {
              // The explorer's indexer serves the full history in a few pages, however old it is.
              const history = (await fetchIndexerLogs(address)).sort((x, y) => (x.blockNumber === y.blockNumber ? x.logIndex - y.logIndex : x.blockNumber < y.blockNumber ? -1 : 1))
              const shaped = history.map((h) => ({ address, blockNumber: h.blockNumber, logIndex: h.logIndex, transactionHash: h.transactionHash, topics: h.topics, data: h.data, removed: false }))
              processRaw(shaped as unknown as RawLogs)
              const last = history.length ? history[history.length - 1].blockNumber : 0n
              position = last > 0n ? last + 1n : (DEPLOY_BLOCK ?? position)
              cursor.current = position
            } catch {
              // Indexer unreachable: scan the chain from shortly before the first launch.
              try {
                position = await estimateStart(client, address, head)
              } catch {
                // keep the deployment block; the loop below still narrows on errors
              }
            }
          }
        }
        while (!cancelled && position <= head) {
          const from: bigint = position
          const bulkTop: bigint = head > NEAR_HEAD ? head - NEAR_HEAD : 0n
          const useBulk = Boolean(bulk) && bulkOk && from < bulkTop
          const span: bigint = useBulk ? bulkChunk : chunk
          const limit: bigint = useBulk ? bulkTop : head
          const to: bigint = from + span - 1n > limit ? limit : from + span - 1n
          // Plain address-scoped getLogs: Arc's RPC rejects a multi-topic filter, so events are decoded client-side.
          let raw: Awaited<ReturnType<typeof client.getLogs>>
          try {
            raw = await (useBulk && bulk ? bulk : client).getLogs({ address, fromBlock: from, toBlock: to })
          } catch (error) {
            if (!useBulk) throw error
            // The wide window was refused: narrow it, and give up on the bulk route if even small windows fail.
            // A pruned-history error means this node no longer holds that range at all, so leave it to the primary RPC.
            const text = error instanceof Error ? `${error.message} ${(error as { details?: string }).details ?? ''}`.toLowerCase() : ''
            if (text.includes('pruned') || text.includes('4444')) bulkOk = false
            else if (bulkChunk > BULK_MIN_CHUNK) bulkChunk = bulkChunk / 2n
            else bulkOk = false
            continue
          }
          if (useBulk && bulkChunk < BULK_CHUNK) bulkChunk = bulkChunk * 2n > BULK_CHUNK ? BULK_CHUNK : bulkChunk * 2n
          processRaw(raw)
          position = to + 1n
          cursor.current = position
          // Pace a long backfill so the shared public RPC does not rate-limit it.
          if (position <= head && !useBulk) await new Promise((resolve) => setTimeout(resolve, 200))
        }
        delay = POLL_MS
        if (chunk < START_CHUNK) chunk = chunk * 2n > START_CHUNK ? START_CHUNK : chunk * 2n
        if (!cancelled) {
          setSyncing(false)
          setSyncError(false)
        }
      } catch (error) {
        // Only an oversized range justifies a smaller window. Rate limits and lagging backends just wait longer.
        const text = error instanceof Error ? `${error.message} ${(error as { details?: string }).details ?? ''}`.toLowerCase() : ''
        if (text.includes('range') && chunk > MIN_CHUNK) chunk = chunk / 2n
        else delay = Math.min(delay * 2, MAX_BACKOFF_MS)
        if (!cancelled) setSyncError(true)
      } finally {
        busy = false
      }
    }

    syncNow.current = () => void sync()
    const loop = async () => {
      await sync()
      if (!cancelled) timer = setTimeout(() => void loop(), delay)
    }
    void loop()
    return () => {
      cancelled = true
      syncNow.current = null
      if (timer) clearTimeout(timer)
    }
  }, [client, cacheReady])

  const tokensQuery = useQuery({
    queryKey: ['launchpad-tokens', LAUNCHPAD_ADDRESS],
    enabled: Boolean(client && LAUNCHPAD_ADDRESS),
    refetchInterval: 8000,
    queryFn: async (): Promise<TokenInfo[]> => {
      if (!client || !LAUNCHPAD_ADDRESS) return []
      // One call covers up to 100 tokens; only a full page triggers another request.
      const out: TokenInfo[] = []
      for (let offset = 0n; ; offset += 100n) {
        const page = await client.readContract({
          address: LAUNCHPAD_ADDRESS,
          abi: launchpadAbi,
          functionName: 'getTokens',
          args: [offset, 100n],
        })
        out.push(...page)
        if (page.length < 100) break
      }
      return out
    },
  })

  const config = useReadContracts({
    allowFailure: false,
    query: { enabled: Boolean(LAUNCHPAD_ADDRESS), refetchInterval: 30000 },
    contracts: LAUNCHPAD_ADDRESS
      ? [
          { chainId: CHAIN_ID, address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'virtualUsdc' },
          { chainId: CHAIN_ID, address: LAUNCHPAD_ADDRESS, abi: launchpadAbi, functionName: 'creationFee' },
        ]
      : [],
  })

  const allTokens = useMemo(() => tokensQuery.data ?? [], [tokensQuery.data])
  const tokens = useMemo(() => allTokens.filter((t) => !isBlocked(t.id)), [allTokens])
  const tokensLoading = tokensQuery.isLoading
  const refetchTokens = tokensQuery.refetch
  const visibleTrades = useMemo(() => trades.filter((t) => !isBlocked(t.id)), [trades])
  const tradesByToken = useMemo(() => {
    const map = new Map<number, TradeEvent[]>()
    for (const trade of visibleTrades) {
      const list = map.get(trade.id)
      if (list) list.push(trade)
      else map.set(trade.id, [trade])
    }
    return map
  }, [visibleTrades])

  // Names and symbols straight from the token contracts, for launches whose creation event the RPC no longer serves.
  const missing = useMemo(() => allTokens.filter((t) => !created.has(Number(t.id))), [allTokens, created])
  const names = useReadContracts({
    allowFailure: true,
    query: { enabled: missing.length > 0, staleTime: 300_000 },
    contracts: missing.flatMap((t) => [
      { chainId: CHAIN_ID, address: t.token, abi: erc20Abi, functionName: 'name' as const },
      { chainId: CHAIN_ID, address: t.token, abi: erc20Abi, functionName: 'symbol' as const },
    ]),
  })
  const createdView = useMemo(() => {
    if (missing.length === 0) return created
    const merged = new Map(created)
    missing.forEach((t, i) => {
      const name = names.data?.[i * 2]?.result
      const symbol = names.data?.[i * 2 + 1]?.result
      if (typeof name === 'string' && typeof symbol === 'string') {
        merged.set(Number(t.id), { id: Number(t.id), token: t.token, creator: t.creator, name, symbol, meta: {}, creatorTaxBps: Number(t.creatorTaxBps), ts: Number(t.createdAt) })
      }
    })
    return merged
  }, [created, missing, names.data])

  const value = useMemo<LaunchpadData>(
    () => ({
      deployed: Boolean(LAUNCHPAD_ADDRESS),
      tokens,
      allTokens,
      tokensLoading,
      created: createdView,
      trades: visibleTrades,
      tradesByToken,
      comments,
      syncing,
      syncError,
      head,
      virtualUsdc: config.data?.[0],
      creationFee: config.data?.[1],
      king: pickKing(tokens),
      refetchTokens: () => {
        void refetchTokens()
        syncNow.current?.()
      },
    }),
    [tokens, allTokens, tokensLoading, refetchTokens, createdView, visibleTrades, tradesByToken, comments, syncing, syncError, head, config.data],
  )

  return <LaunchpadContext.Provider value={value}>{children}</LaunchpadContext.Provider>
}

