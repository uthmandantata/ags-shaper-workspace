import { useEffect, useState } from 'react'
import { canSeeNav, inCommittee, isAdmin, type Me } from './access'
import { todayIso } from './dates'
import { supabase } from './supabase'

/** The latest recruitment intake that hasn't closed yet, or the most recent one */
export async function currentIntake(): Promise<{ id: string; name: string; closes_on: string } | null> {
  const { data } = await supabase
    .from('recruitment_intakes')
    .select('id, name, closes_on')
    .gte('closes_on', todayIso())
    .order('closes_on', { ascending: true })
    .limit(1)
  if (data?.length) return data[0]
  const { data: last } = await supabase
    .from('recruitment_intakes')
    .select('id, name, closes_on')
    .order('closes_on', { ascending: false })
    .limit(1)
  return last?.[0] ?? null
}

/** Applications that no reviewer has finished yet, from recruitment_counts() (numbers only) */
export async function applicationsWaiting(intakeId: string): Promise<number> {
  const { data } = await supabase.rpc('recruitment_counts', { p_intake: intakeId })
  return ((data ?? []) as { stage: string; applicants: number }[])
    .filter((r) => r.stage === 'applied')
    .reduce((n, r) => n + Number(r.applicants), 0)
}

/** Counts in the magenta pills of the menu (design/Sidebar.dc.html) */
export function useNavBadges(me: Me): Record<string, number> {
  const [badges, setBadges] = useState<Record<string, number>>({})

  useEffect(() => {
    let cancelled = false
    async function load() {
      const next: Record<string, number> = {}
      const jobs: Promise<void>[] = []

      // Projects behind schedule: admin view only, as in the design
      if (isAdmin(me)) {
        jobs.push(
          (async () => {
            const { count } = await supabase
              .from('projects')
              .select('id', { count: 'exact', head: true })
              .is('deleted_at', null)
              .in('stage', ['planning', 'active', 'reporting'])
              .eq('health', 'behind')
            if (count) next.projects = count
          })(),
        )
      }

      if (canSeeNav(me, 'recruitment')) {
        jobs.push(
          (async () => {
            const intake = await currentIntake()
            if (!intake) return
            const waiting = await applicationsWaiting(intake.id)
            if (waiting) next.recruitment = waiting
          })(),
        )
      }

      // Resources waiting for approval, for the people who can publish them
      if (isAdmin(me) || inCommittee(me, 'communications') || inCommittee(me, 'impact-office')) {
        jobs.push(
          (async () => {
            const { count } = await supabase
              .from('website_resources')
              .select('id', { count: 'exact', head: true })
              .is('deleted_at', null)
              .eq('status', 'awaiting_approval')
            if (count) next.website = count
          })(),
        )
      }

      await Promise.allSettled(jobs)
      if (!cancelled) setBadges(next)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [me])

  return badges
}
