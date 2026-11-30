import { useState } from 'react'
import { erc20Abi, isAddress } from 'viem'
import { useAccount, useReadContracts, useWriteContract } from 'wagmi'
import { Pause, Play } from 'lucide-react'
import { toast } from 'sonner'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS, USDC_ADDRESS, explorerAddress } from '@/lib/protocol'
import { fmtUsdc, shortAddress } from '@/lib/format'
import { parseUsdc } from '@/onchain-money'
import { useTxFlow } from '@/hooks/useTxFlow'
import { TxButton } from '@/components/TxButton'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <dt style={{ color: 'var(--muted)' }}>{label}</dt>
      <dd className="tabular font-semibold">{children}</dd>
    </div>
  )
}

export function AdminView() {
  const launchpad = LAUNCHPAD_ADDRESS
  const { address, isConnected } = useAccount()
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()
  const [fee, setFee] = useState('')
  const [treasuryInput, setTreasuryInput] = useState('')

  const state = useReadContracts({
    allowFailure: false,
    query: { enabled: Boolean(launchpad), refetchInterval: 5000 },
    contracts: launchpad
      ? [
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'owner' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'treasury' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'creationFee' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'paused' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'protocolFees' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'totalCreatorFees' },
          { chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'accountedUsdc' },
          { chainId: CHAIN_ID, address: USDC_ADDRESS, abi: erc20Abi, functionName: 'balanceOf', args: [launchpad] },
        ]
      : [],
  })

  if (!launchpad || !state.data) {
    return <p className="py-16 text-center text-sm" style={{ color: 'var(--muted)' }}>Loading launchpad state…</p>
  }

  const [owner, treasury, creationFee, paused, protocolFees, creatorFees, accounted, held] = state.data as [
    `0x${string}`, `0x${string}`, bigint, boolean, bigint, bigint, bigint, bigint,
  ]
  const isOwner = Boolean(address && address.toLowerCase() === owner.toLowerCase())

  const act = async (label: string, send: () => Promise<`0x${string}`>) => {
    const receipt = await flow.run([{ label, send }])
    void state.refetch()
    if (receipt) toast.success(`${label} confirmed`)
  }

  const feeValue = (() => {
    try {
      return fee ? parseUsdc(fee) : null
    } catch {
      return null
    }
  })()

  return (
    <div className="flex flex-col gap-6">
      <h1 className="display text-2xl font-bold">Admin</h1>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-6" aria-label="Protocol state">
          <div className="mb-1 text-sm font-medium">Protocol</div>
          <dl className="divide">
            <Row label="Status"><span style={{ color: paused ? 'var(--danger)' : 'var(--success)' }}>{paused ? 'Paused (buys and launches off)' : 'Live'}</span></Row>
            <Row label="Owner"><a className="mono text-xs underline-offset-2 hover:underline" href={explorerAddress(owner)} target="_blank" rel="noreferrer">{shortAddress(owner)}</a></Row>
            <Row label="Treasury"><a className="mono text-xs underline-offset-2 hover:underline" href={explorerAddress(treasury)} target="_blank" rel="noreferrer">{shortAddress(treasury)}</a></Row>
            <Row label="Launch fee">{fmtUsdc(creationFee)} USDC</Row>
            <Row label="Protocol fees accrued">{fmtUsdc(protocolFees, 4)} USDC</Row>
            <Row label="Creator fees owed">{fmtUsdc(creatorFees, 4)} USDC</Row>
            <Row label="USDC held / owed">{fmtUsdc(held)} / {fmtUsdc(accounted)}</Row>
            <Row label="Solvency"><span style={{ color: held >= accounted ? 'var(--success)' : 'var(--danger)' }}>{held >= accounted ? 'Fully backed' : 'Shortfall'}</span></Row>
          </dl>
        </section>

        <section className="card flex flex-col gap-5 p-6" aria-label="Controls">
          <div className="text-sm font-medium">Controls</div>
          <div className="flex flex-col gap-2">
            <TxButton
              status={flow.status}
              isConnected={isConnected}
              disabled={protocolFees === 0n}
              onClick={() => void act('Withdraw fees', () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'withdrawProtocolFees' }))}
              idleLabel={`Send ${fmtUsdc(protocolFees, 2)} USDC to treasury`}
            />
          </div>

          <div className="flex flex-col gap-4 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
            <p className="text-xs" style={{ color: isOwner ? 'var(--success)' : 'var(--subtle)' }}>
              {isOwner ? 'You are the owner.' : 'Owner only'}
            </p>
            <button className="btn-ghost justify-start" style={{ background: 'var(--surface-strong)' }} disabled={!isOwner || flow.busy} onClick={() => void act(paused ? 'Unpause' : 'Pause', () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: paused ? 'unpause' : 'pause' }))}>
              {paused ? <><Play className="size-4" aria-hidden /> Resume launches and buys</> : <><Pause className="size-4" aria-hidden /> Pause launches and buys</>}
            </button>
            <div className="flex gap-2">
              <input className="field tabular" inputMode="decimal" placeholder="New launch fee (USDC)" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ''))} disabled={!isOwner} aria-label="New launch fee" />
              <button className="btn-ghost shrink-0" disabled={!isOwner || feeValue === null || flow.busy} onClick={() => feeValue !== null && void act('Update fee', () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'setCreationFee', args: [feeValue] }))}>Set fee</button>
            </div>
            <div className="flex gap-2">
              <input className="field mono" placeholder="New treasury address" value={treasuryInput} onChange={(e) => setTreasuryInput(e.target.value.trim())} disabled={!isOwner} aria-label="New treasury address" />
              <button className="btn-ghost shrink-0" disabled={!isOwner || !isAddress(treasuryInput) || flow.busy} onClick={() => isAddress(treasuryInput) && void act('Update treasury', () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'setTreasury', args: [treasuryInput] }))}>Set</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
