import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useMe } from '../auth/AuthProvider'
import { Button, Card, ErrorNote, Modal, Pill, Spinner, friendlyError } from '../components/ui'
import { canSeeNav, canVerifyImpact } from '../lib/access'
import { MONTHS, termStart, todayIso } from '../lib/dates'
import { areaLabel, FOCUS_AREAS, naira } from '../lib/projects'
import { supabase } from '../lib/supabase'
import { must, useAsync } from '../lib/useAsync'
import { impactStatus, verifyImpact } from './projects/ImpactForm'
import { chipClass } from './projects/shared'

// design/Impact.dc.html

type Result = {
  id: string
  project_id: string | null
  project_title: string | null
  focus_area: string | null
  measured_on: string
  measure: string
  value_text: string | null
  value_number: number | null
  unit: string | null
  status: 'needs_data' | 'submitted' | 'verified'
  is_headline: boolean
}

type Period = 'term' | 'year' | 'all'

function periodRange(period: Period, hubYear: string | null): { from: string | null; to: string | null } {
  const today = todayIso()
  if (period === 'term') return { from: termStart(hubYear), to: today }
  if (period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today }
  return { from: null, to: null }
}

const isMoney = (unit: string | null) => !!unit && /^(₦|ngn|naira)$/i.test(unit.trim())

async function loadImpact(period: Period, hubYear: string | null, seesProjects: boolean) {
  const { from, to } = periodRange(period, hubYear)
  const [results, hours, projects] = await Promise.all([
    supabase.rpc('impact_results', { p_from: from, p_to: to }),
    (() => {
      let q = supabase.from('volunteer_hours').select('worked_on, hours').is('deleted_at', null)
      if (from) q = q.gte('worked_on', from)
      if (to) q = q.lte('worked_on', to)
      return q
    })(),
    // Alumni can't read projects; they get the focus areas from the results instead
    seesProjects
      ? supabase.from('projects').select('id, focus_area, started_on, created_at').is('deleted_at', null)
      : Promise.resolve({ data: null, error: null }),
  ])
  return {
    results: must(results) as Result[],
    hours: must(hours) as { worked_on: string; hours: number }[],
    projects: (projects.data ?? null) as { id: string; focus_area: string; started_on: string | null; created_at: string }[] | null,
  }
}

/** "students sensitised" from "Students sensitised", keeping acronyms such as "WEF" */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

export default function Impact() {
  const me = useMe()
  const [period, setPeriod] = useState<Period>('term')
  const hubYear = me.hubYear
  const seesProjects = canSeeNav(me, 'projects')
  const { data, error, loading, reload } = useAsync(() => loadImpact(period, me.hubYear, seesProjects), [period, me.hubYear, seesProjects])
  const [verifying, setVerifying] = useState<string | null>(null)
  const verifier = canVerifyImpact(me)
  const thisYear = todayIso().slice(0, 4)
  const periodWord = period === 'term' ? 'this term' : period === 'year' ? `in ${thisYear}` : 'all time'

  const view = useMemo(() => {
    if (!data) return null
    const verified = data.results.filter((r) => r.status === 'verified')

    // Headline numbers: results marked as headlines first, then the largest verified numbers
    const numeric = verified.filter((r) => r.value_number != null && !isMoney(r.unit))
    const headlines = [
      ...numeric.filter((r) => r.is_headline).sort((a, b) => Number(b.value_number) - Number(a.value_number)),
      ...numeric.filter((r) => !r.is_headline).sort((a, b) => Number(b.value_number) - Number(a.value_number)),
    ].slice(0, 3)
    const moneyRows = verified.filter((r) => isMoney(r.unit) && r.value_number != null)
    const money = moneyRows.reduce((n, r) => n + Number(r.value_number), 0)

    // Results by project
    const byProject = new Map<string, { key: string; projectId: string | null; title: string; area: string | null; rows: Result[] }>()
    for (const r of data.results) {
      const key = r.project_id ?? 'hub'
      const entry = byProject.get(key) ?? { key, projectId: r.project_id, title: r.project_title ?? 'Hub-wide', area: r.focus_area, rows: [] }
      entry.rows.push(r)
      byProject.set(key, entry)
    }
    const projects = [...byProject.values()].map((p) => {
      const status: Result['status'] = p.rows.some((r) => r.status === 'needs_data')
        ? 'needs_data'
        : p.rows.some((r) => r.status === 'submitted')
          ? 'submitted'
          : 'verified'
      const shown = p.rows.filter((r) => r.status === 'verified')
      const keyResult = (shown.length ? shown : p.rows)
        .map((r) => (r.value_text ? `${r.value_text} ${lowerFirst(r.measure)}` : r.measure))
        .join('; ')
      return { ...p, status, keyResult }
    })
    const order = { verified: 0, submitted: 1, needs_data: 2 }
    projects.sort((a, b) => order[a.status] - order[b.status] || a.title.localeCompare(b.title))
    const needingData = projects.filter((p) => p.status === 'needs_data').length

    // Volunteer hours by month
    const totals = new Map<string, number>()
    for (const h of data.hours) totals.set(h.worked_on.slice(0, 7), (totals.get(h.worked_on.slice(0, 7)) ?? 0) + Number(h.hours))
    const { from } = periodRange(period, hubYear)
    const endMonth = todayIso().slice(0, 7)
    let startMonth = from ? from.slice(0, 7) : [...totals.keys()].sort()[0] ?? endMonth
    const months: string[] = []
    for (let m = startMonth; m <= endMonth; ) {
      months.push(m)
      const [y, mo] = m.split('-').map(Number)
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
    }
    const bars = months.slice(-12).map((m) => ({ month: m, hours: Math.round(totals.get(m) ?? 0) }))
    startMonth = bars[0]?.month ?? endMonth
    const hoursTotal = Math.round(data.hours.reduce((n, h) => n + Number(h.hours), 0))

    // Projects by focus area (all time, like the design's "Projects since 2025")
    const areaCounts = new Map<string, number>()
    let since: string | null = null
    if (data.projects) {
      for (const p of data.projects) {
        areaCounts.set(p.focus_area, (areaCounts.get(p.focus_area) ?? 0) + 1)
        const y = (p.started_on ?? p.created_at).slice(0, 4)
        if (!since || y < since) since = y
      }
    } else {
      const seen = new Set<string>()
      for (const r of data.results) {
        if (!r.project_id || seen.has(r.project_id) || !r.focus_area) continue
        seen.add(r.project_id)
        areaCounts.set(r.focus_area, (areaCounts.get(r.focus_area) ?? 0) + 1)
      }
    }
    const areas = FOCUS_AREAS.map((a) => ({ ...a, count: areaCounts.get(a.id) ?? 0 })).filter((a) => a.count > 0).sort((a, b) => b.count - a.count)

    return { headlines, money, moneyRows: moneyRows.length, projects, needingData, bars, hoursTotal, areas, since, startMonth }
  }, [data, period, hubYear])

  const verifyingProject = view?.projects.find((p) => p.key === verifying) ?? null

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Impact</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">What the hub has delivered</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            Each project logs its results with evidence. This page adds them up for partners, sponsors and the World Economic Forum.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <div role="group" aria-label="Period" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={period === 'term'} onClick={() => setPeriod('term')} className={chipClass(period === 'term')}>
              This term
            </button>
            <button type="button" aria-pressed={period === 'year'} onClick={() => setPeriod('year')} className={chipClass(period === 'year')}>
              {thisYear}
            </button>
            <button type="button" aria-pressed={period === 'all'} onClick={() => setPeriod('all')} className={chipClass(period === 'all')}>
              All time
            </button>
          </div>
          <Button variant="secondary" disabled title="Coming soon">
            Share dashboard
          </Button>
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!view && loading ? <Spinner /> : null}

      {view ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2].map((i) => {
              const r = view.headlines[i]
              const dark = i === 0
              return (
                <div
                  key={i}
                  className={`flex flex-col gap-1.5 rounded-card p-[22px] ${dark ? 'bg-navy text-white' : 'border border-line bg-white text-navy'}`}
                >
                  <span className="font-heading text-[46px] leading-none">{r ? (r.value_text ?? Number(r.value_number).toLocaleString('en-NG')) : '—'}</span>
                  <span className={`text-[15px] ${dark ? 'text-[#C9D6EE]' : 'text-muted'}`}>
                    {r ? `${lowerFirst(r.measure)}${r.project_title ? `, ${r.project_title}` : ''}` : `No verified result ${periodWord}`}
                  </span>
                </div>
              )
            })}
            <div className="flex flex-col gap-1.5 rounded-card bg-blue p-[22px] text-white">
              <span className="font-heading text-[46px] leading-none">{view.moneyRows ? naira(view.money) : '—'}</span>
              <span className="text-[15px] text-[#DCE8F7]">
                {view.moneyRows ? `raised and in-kind ${periodWord}` : `No verified money raised ${periodWord} (log it in ₦)`}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[26px]">Volunteer hours by month</h2>
                <span className="text-sm text-muted">
                  {view.hoursTotal.toLocaleString('en-NG')} hours {periodWord}
                </span>
              </div>
              <HoursChart bars={view.bars} />
            </Card>
            <Card>
              <h2 className="text-[26px]">Projects by focus area</h2>
              {view.areas.length ? (
                view.areas.map((a) => (
                  <div key={a.id} className="flex items-center gap-3 text-[15px]">
                    <span className="w-[84px]">{a.label}</span>
                    <div className="h-3.5 flex-1 rounded-full bg-page">
                      <div className="h-3.5 rounded-full bg-blue" style={{ width: `${(a.count / view.areas[0].count) * 100}%` }} />
                    </div>
                    <strong className="w-5 text-right">{a.count}</strong>
                  </div>
                ))
              ) : (
                <p className="text-[15px] text-muted">No projects yet.</p>
              )}
              <p className="text-sm text-muted">{view.since ? `Projects since ${view.since}` : seesProjects ? 'All projects' : 'Projects with verified results'}</p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="flex flex-col gap-3 xl:col-span-2">
              <h2 className="text-[26px]">Results by project</h2>
              {view.projects.length ? (
                <div className="overflow-x-auto">
                  <table className="data-table min-w-[760px]">
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: '26%' }}>Project</th>
                        <th scope="col" style={{ width: '14%' }}>Area</th>
                        <th scope="col" style={{ width: '40%' }}>Key result</th>
                        <th scope="col" style={{ width: '20%' }}>Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.projects.map((p) => {
                        const st = impactStatus[p.status]
                        const toVerify = p.rows.filter((r) => r.status === 'submitted').length
                        return (
                          <tr key={p.key}>
                            <th scope="row" className="font-semibold">
                              {p.projectId && seesProjects ? <Link to={`/projects/${p.projectId}`}>{p.title}</Link> : p.title}
                            </th>
                            <td>{p.projectId ? areaLabel(p.area) : '—'}</td>
                            <td>{p.keyResult}</td>
                            <td>
                              <div className="flex flex-wrap items-center gap-2">
                                <Pill tone={st.tone}>{st.label}</Pill>
                                {verifier && toVerify ? (
                                  <button
                                    type="button"
                                    onClick={() => setVerifying(p.key)}
                                    className="cursor-pointer text-sm font-semibold text-blue hover:text-navy hover:underline"
                                  >
                                    Verify ({toVerify})
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-[15px] text-muted">No results logged {periodWord}.</p>
              )}
            </div>
            <section className="flex flex-col gap-3 rounded-card bg-magenta p-[26px] text-white">
              <h2 className="text-[30px]">Annual report, one click</h2>
              <p className="text-base leading-normal">
                Builds a PDF from every verified result, ready for partners, the WEF and the website’s Resources page.
              </p>
              <button
                type="button"
                disabled
                title="Coming soon"
                className="inline-flex min-h-11 cursor-not-allowed items-center self-start rounded-full bg-white px-[22px] text-[15px] font-bold text-[#A30D4C] opacity-70"
              >
                Generate {thisYear} report
              </button>
              <p className="text-sm leading-normal text-[#FCE4EE]">
                Only results marked Verified are included.{' '}
                {view.needingData ? `${view.needingData} ${view.needingData === 1 ? 'project still needs' : 'projects still need'} data.` : 'Every project has its data in.'}{' '}
                Report building isn’t switched on yet.
              </p>
            </section>
          </div>

          {verifyingProject ? (
            <VerifyModal
              title={verifyingProject.title}
              rows={verifyingProject.rows.filter((r) => r.status === 'submitted')}
              projectId={seesProjects ? verifyingProject.projectId : null}
              onClose={() => setVerifying(null)}
              onDone={() => void reload()}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function HoursChart({ bars }: { bars: { month: string; hours: number }[] }) {
  const max = Math.max(1, ...bars.map((b) => b.hours))
  const peak = bars.reduce((best, b) => (b.hours > best.hours ? b : best), bars[0] ?? { month: '', hours: 0 })
  const name = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1]
  const label = bars.length
    ? `Bar chart of volunteer hours, ${name(bars[0].month)} to ${name(bars[bars.length - 1].month)}${peak.hours ? `, peaking at ${peak.hours} in ${name(peak.month)}` : ''}`
    : 'No volunteer hours logged'
  if (!bars.some((b) => b.hours)) return <p className="text-[15px] text-muted">No volunteer hours logged for this period.</p>
  return (
    <div role="img" aria-label={label} className="flex h-[250px] items-end gap-3 border-b border-line pb-1">
      {bars.map((b) => (
        <div key={b.month} className="flex flex-1 flex-col items-center gap-2">
          <span className="text-[13px] font-bold">{b.hours}</span>
          <div
            className="w-full max-w-14 rounded-t-[10px] rounded-b-[4px]"
            style={{ height: Math.max(2, Math.round((b.hours / max) * 193)), background: b.month === peak.month && b.hours ? '#C70E5D' : '#155597' }}
          />
          <span className="text-[13px] text-muted">{name(b.month).slice(0, 3)}</span>
        </div>
      ))}
    </div>
  )
}

function VerifyModal({
  title,
  rows,
  projectId,
  onClose,
  onDone,
}: {
  title: string
  rows: Result[]
  projectId: string | null
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  async function verify(id: string) {
    setBusy(id)
    setError(null)
    try {
      await verifyImpact(id)
      setDone((d) => new Set(d).add(id))
      onDone()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal title={`Verify: ${title}`} open onClose={onClose}>
      <p className="text-[15px] leading-normal text-[#3C4C75]">
        Check each result against its evidence before marking it verified.
        {projectId ? (
          <>
            {' '}
            The proof files are in the impact log on the <Link to={`/projects/${projectId}`}>project page</Link>.
          </>
        ) : null}
      </p>
      <div className="flex flex-col">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-3 border-t border-[#E1E7EF] py-3">
            <span className="flex flex-1 flex-col">
              <strong className="text-[15px]">{r.value_text ?? '—'}</strong>
              <span className="text-sm text-muted">{r.measure}</span>
            </span>
            {done.has(r.id) ? (
              <Pill tone="green">Verified</Pill>
            ) : (
              <Button variant="secondary" disabled={busy === r.id} onClick={() => void verify(r.id)}>
                {busy === r.id ? 'Verifying…' : 'Verify'}
              </Button>
            )}
          </div>
        ))}
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </Modal>
  )
}
