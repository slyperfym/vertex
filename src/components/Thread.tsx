import { useNowSlow } from '@/hooks/useClock'
import { useT } from '@/lib/i18n'
import { useState } from 'react'
import { useAccount, useWriteContract } from 'wagmi'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { launchpadAbi } from '@/lib/abi'
import { CHAIN_ID, LAUNCHPAD_ADDRESS } from '@/lib/protocol'
import { shortAddress, timeAgo } from '@/lib/format'
import { useLaunchpadData } from '@/hooks/useLaunchpadData'
import { useTxFlow } from '@/hooks/useTxFlow'
import { TxButton } from '@/components/TxButton'

export function Thread({ id, creator }: { id: number; creator: string }) {
  const t = useT()
  const { comments } = useLaunchpadData()
  const now = useNowSlow()
  const { isConnected } = useAccount()
  const { writeContractAsync } = useWriteContract()
  const flow = useTxFlow()
  const [text, setText] = useState('')
  const list = comments.filter((c) => c.id === id).reverse()

  const post = async () => {
    if (!LAUNCHPAD_ADDRESS || !text.trim()) return
    const launchpad = LAUNCHPAD_ADDRESS
    const body = text.trim()
    const receipt = await flow.run([
      {
        label: 'Post comment',
        send: () => writeContractAsync({ chainId: CHAIN_ID, address: launchpad, abi: launchpadAbi, functionName: 'postComment', args: [BigInt(id), body] }),
      },
    ])
    if (receipt) {
      setText('')
      toast.success(t('Comment posted onchain'))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card-inner flex flex-col gap-3 p-3">
        <textarea
          className="field min-h-20 resize-y"
          maxLength={280}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('Write a comment')}
          aria-label="Comment"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="tabular text-xs" style={{ color: 'var(--subtle)' }}>{text.length}/280</span>
          <div className="w-44">
            <TxButton
              status={flow.status}
              isConnected={isConnected}
              disabled={!text.trim()}
              onClick={() => void post()}
              idleLabel={<><Send className="size-4" aria-hidden /> {t('Post')}</>}
            />
          </div>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--subtle)' }}>{t('No comments yet.')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((c) => (
            <li key={c.key} className="rounded-2xl p-3.5" style={{ background: 'var(--surface)' }}>
              <div className="mb-1 flex items-center gap-2 text-xs" style={{ color: 'var(--subtle)' }}>
                <span className="mono" style={{ color: 'var(--muted)' }}>{shortAddress(c.author)}</span>
                {c.author.toLowerCase() === creator.toLowerCase() && <span style={{ color: 'var(--accent)' }}>dev</span>}
                <span>{timeAgo(c.ts, now)}</span>
              </div>
              <p className="text-sm break-words text-pretty">{c.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
