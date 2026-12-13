import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Card, ErrorNote, Spinner, friendlyError } from '../../components/ui'
import { supabase } from '../../lib/supabase'

// /events/check-in/:code is the link inside the QR code at the door. Opening it (after signing in)
// records attendance through check_in() in 003_modules.sql, which checks the code and the time.

export default function CheckIn() {
  const { code = '' } = useParams()
  const [state, setState] = useState<{ title: string | null } | { error: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data: eventId, error } = await supabase.rpc('check_in', { p_code: code })
      if (cancelled) return
      if (error) {
        setState({ error: friendlyError(error) })
        return
      }
      const { data } = await supabase.from('events').select('title').eq('id', eventId as string).maybeSingle()
      if (!cancelled) setState({ title: (data as { title: string } | null)?.title ?? null })
    })()
    return () => {
      cancelled = true
    }
  }, [code])

  return (
    <div className="flex max-w-[560px] flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <span className="text-[15px] text-muted">Events</span>
        <h1 className="text-[40px] leading-none sm:text-5xl">Check in</h1>
      </header>
      {!state ? <Spinner label="Checking you in" /> : null}
      {state && 'error' in state ? <ErrorNote>{state.error}</ErrorNote> : null}
      {state && 'title' in state ? (
        <Card>
          <h2 className="text-[28px] leading-tight">You’re checked in</h2>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            {state.title ? <>Welcome to <strong>{state.title}</strong>. </> : null}
            Your attendance is on your member profile.
          </p>
        </Card>
      ) : null}
      <Link to="/events" className="font-bold text-blue hover:text-navy hover:underline">
        Back to events
      </Link>
    </div>
  )
}
