import { useState } from 'react'
import { Link } from 'react-router'
import { Button, Card } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'

// In-app notices on both Home pages, from my_notices() in 018_elections_voting.sql. For now the only kind is the
// Elections Chair's "You haven't voted yet" reminder, which disappears by itself once you vote or voting closes.
// Nobody else can read your notices.

type Notice = { id: string; kind: string; ref_id: string | null; title: string; body: string | null; link: string | null; created_at: string }

export default function Notices() {
  const { data, error, reload } = useAsync(async () => must(await supabase.rpc('my_notices')) as Notice[], [])
  const [busy, setBusy] = useState<string | null>(null)

  // Notices are extra to the Home page, so if they can't load the page carries on without them
  if (error || !data?.length) return null

  const dismiss = async (id: string) => {
    setBusy(id)
    await supabase.rpc('dismiss_notice', { p_notice: id })
    setBusy(null)
    void reload()
  }

  return (
    <Card className="border-magenta">
      <ul className="flex flex-col">
        {data.map((n, i) => (
          <li key={n.id} className={`flex flex-wrap items-center justify-between gap-3 ${i ? 'border-t border-[#E1E7EF] pt-3' : ''} ${i < data.length - 1 ? 'pb-3' : ''}`}>
            <div className="flex max-w-[720px] flex-col gap-1">
              <h2 className="text-[22px] leading-tight">{n.title}</h2>
              {n.body ? <p className="text-[15px] leading-normal text-[#3C4C75]">{n.body}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {n.link ? (
                <Link
                  to={n.link}
                  className="inline-flex min-h-11 items-center rounded-full bg-magenta px-[22px] text-[15px] font-semibold text-white no-underline hover:bg-[#A30D4C] hover:no-underline"
                >
                  {n.kind === 'election_reminder' ? 'Vote now' : 'Open'}
                </Link>
              ) : null}
              <Button variant="secondary" onClick={() => void dismiss(n.id)} disabled={busy === n.id}>
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
