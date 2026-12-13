import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMe } from '../../auth/AuthProvider'
import { Avatar, Button, Card, ErrorNote, Pill, Spinner } from '../../components/ui'
import { canExport, type Me } from '../../lib/access'
import { dayMonthYear, shortDayMonth, todayIso } from '../../lib/dates'
import { usePhotoUrls } from '../../lib/photos'
import { areaLabel } from '../../lib/projects'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { openKnowledgeFile } from '../knowledge/shared'
import { ConfirmTrash, LinkButton } from '../projects/shared'
import { FollowUpModal, LogContactModal, PartnerModal, StageModal } from './PartnerForms'
import {
  INTERACTION_COLUMNS,
  PARTNER_COLUMNS,
  STAGES,
  canAddPartner,
  canChangeStageOnly,
  canDeletePartner,
  canEditPartner,
  canLogContact,
  canRemoveEntry,
  canSetFollowUp,
  isOverdue,
  kindLabel,
  linkedTo,
  seesAllPartners,
  stageOf,
  type Interaction,
  type Partner,
  type PartnerStage,
} from './shared'

// design/Partners.dc.html
// Who the hub works with, who owns each relationship, and what happens next. The database decides who sees and
// changes what (partners and partner_interactions policies in 003_modules.sql, the owner guard in 011_partners.sql):
// people with "view" or more on partners see them all; a relationship owner sees their own partners, logs contacts
// sets the follow-up and changes the stage (013); Grants & Partnerships, Legal, admins and super admins add, edit and delete.

async function loadPartners() {
  const [partners, history] = await Promise.all([
    supabase.from('partners').select(PARTNER_COLUMNS).is('deleted_at', null).order('name'),
    supabase.from('partner_interactions').select(INTERACTION_COLUMNS).is('deleted_at', null).order('happened_on', { ascending: false }).order('created_at', { ascending: false }),
  ])
  return { partners: must(partners) as unknown as Partner[], history: must(history) as unknown as Interaction[] }
}

/** Table order: the live relationships first, then by the next due date */
const STAGE_ORDER: PartnerStage[] = ['active', 'committed', 'in_talks', 'prospect', 'past']

type Dialog =
  | { kind: 'add' }
  | { kind: 'edit'; partner: Partner }
  | { kind: 'log'; partner: Partner }
  | { kind: 'follow'; partner: Partner }
  | { kind: 'stage'; partner: Partner }
  | { kind: 'delete'; partner: Partner }
  | { kind: 'remove-entry'; entry: Interaction }

export default function Partners() {
  const me = useMe()
  const { data, error, loading, reload } = useAsync(loadPartners, [])
  const [params, setParams] = useSearchParams()
  const [stage, setStage] = useState<PartnerStage | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const today = todayIso()
  const photos = usePhotoUrls((data?.partners ?? []).map((p) => p.owner?.photo_path))

  const view = useMemo(() => {
    const partners = data?.partners ?? []
    const lastContact = new Map<string, string>()
    for (const h of data?.history ?? []) if (!lastContact.has(h.partner_id)) lastContact.set(h.partner_id, h.happened_on)
    const sorted = [...partners].sort(
      (a, b) =>
        STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) ||
        (a.next_step_due ?? '9999').localeCompare(b.next_step_due ?? '9999') ||
        a.name.localeCompare(b.name),
    )
    const counts = Object.fromEntries(STAGES.map((s) => [s.id, partners.filter((p) => p.stage === s.id).length])) as Record<PartnerStage, number>
    return { rows: stage ? sorted.filter((p) => p.stage === stage) : sorted, all: sorted, counts, lastContact }
  }, [data, stage])

  const pickedId = params.get('partner')
  const picked = view.all.find((p) => p.id === pickedId) ?? view.rows[0] ?? null
  const pick = (id: string) => {
    setParams({ partner: id }, { replace: true })
    setTimeout(() => document.getElementById('partner-profile')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  const done = (message: string, id?: string) => {
    setDialog(null)
    setNotice(message)
    if (id) setParams({ partner: id }, { replace: true })
    void reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-[720px] flex-col gap-1.5">
          <span className="text-[15px] text-muted">Partners</span>
          <h1 className="text-[40px] leading-none sm:text-5xl">Partners and sponsors</h1>
          <p className="mt-1 text-[17px] leading-normal text-[#3C4C75]">
            {seesAllPartners(me)
              ? 'Who the hub works with, who owns each relationship, and what happens next.'
              : 'The partners you own: log each contact and keep the next step up to date.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {canExport(me) && data ? (
            <Button variant="secondary" onClick={() => exportCsv(view.all, view.lastContact)}>
              Export
            </Button>
          ) : null}
          {canAddPartner(me) ? <Button onClick={() => setDialog({ kind: 'add' })}>Add partner</Button> : null}
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-semibold hover:underline">
            Dismiss
          </button>
        </p>
      ) : null}
      {!data && loading ? <Spinner /> : null}

      {data ? (
        <>
          <div role="group" aria-label="Filter by stage" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {STAGES.map((s) => {
              const on = stage === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStage(on ? null : s.id)}
                  className={`flex cursor-pointer flex-col gap-1 rounded-[18px] p-[18px] text-left ${on ? 'bg-navy text-white' : 'border border-line bg-white text-navy hover:border-blue'}`}
                >
                  <span className={`text-sm font-semibold ${on ? 'text-[#C9D6EE]' : 'text-muted'}`}>{s.label}</span>
                  <span className="font-heading text-[40px] leading-none">{view.counts[s.id]}</span>
                </button>
              )
            })}
          </div>

          {view.rows.length ? (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[1000px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[20%]">Partner</th>
                    <th scope="col" className="w-[14%]">Linked to</th>
                    <th scope="col" className="w-[10%]">Stage</th>
                    <th scope="col" className="w-[18%]">Relationship owner</th>
                    <th scope="col" className="w-[10%]">Last contact</th>
                    <th scope="col" className="w-[18%]">Next step</th>
                    <th scope="col" className="w-[10%]">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((p) => {
                    const s = stageOf(p.stage)
                    const last = view.lastContact.get(p.id)
                    return (
                      <tr key={p.id} className={picked?.id === p.id ? 'bg-[#F6F8FB]' : undefined}>
                        <th scope="row">
                          <button
                            type="button"
                            onClick={() => pick(p.id)}
                            aria-current={picked?.id === p.id ? 'true' : undefined}
                            className="cursor-pointer text-left font-semibold text-navy hover:text-blue hover:underline"
                          >
                            {p.name}
                          </button>
                        </th>
                        <td>{linkedTo(p)}</td>
                        <td>
                          <Pill tone={s.tone}>{s.label}</Pill>
                        </td>
                        <td>
                          {p.owner ? (
                            <div className="flex items-center gap-2">
                              <Avatar name={p.owner.full_name} url={p.owner.photo_path ? photos[p.owner.photo_path] : null} size={28} />
                              <span>{p.owner.full_name}</span>
                            </div>
                          ) : (
                            <span className="text-muted">No owner</span>
                          )}
                        </td>
                        <td className="text-muted">{last ? shortDayMonth(last) : '—'}</td>
                        <td>{p.next_step ?? <span className="text-muted">—</span>}</td>
                        <td>
                          <DueCell partner={p} today={today} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Card>
              <p className="text-[15px] text-muted">
                {stage ? `No partners at the ${stageOf(stage).label.toLowerCase()} stage.` : canAddPartner(me) ? 'No partners yet. Add the first one.' : 'No partners yet.'}
              </p>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {picked ? (
              <Profile
                me={me}
                partner={picked}
                today={today}
                history={data.history.filter((h) => h.partner_id === picked.id)}
                onDialog={setDialog}
              />
            ) : null}
            <section className={`flex h-fit flex-col gap-3 rounded-card bg-blue p-[26px] text-white ${picked ? '' : 'xl:col-start-3'}`}>
              <h2 className="text-[28px]">Relationships outlast leaders</h2>
              <p className="text-base leading-normal text-[#DCE8F7]">
                Every partner has one owner and a full history. When the owner leaves, the next one picks up from the last note, not from zero.
              </p>
              <p className="text-base leading-normal text-[#DCE8F7]">Follow-ups that are due show on the owner’s home page.</p>
            </section>
          </div>
        </>
      ) : null}

      {dialog?.kind === 'add' ? <PartnerModal partner={null} onClose={() => setDialog(null)} onSaved={(id, m) => done(m, id)} /> : null}
      {dialog?.kind === 'edit' ? <PartnerModal partner={dialog.partner} onClose={() => setDialog(null)} onSaved={(id, m) => done(m, id)} /> : null}
      {dialog?.kind === 'log' ? <LogContactModal partner={dialog.partner} onClose={() => setDialog(null)} onSaved={(m) => done(m)} /> : null}
      {dialog?.kind === 'stage' ? <StageModal partner={dialog.partner} onClose={() => setDialog(null)} onSaved={(m) => done(m)} /> : null}
      {dialog?.kind === 'follow' ? <FollowUpModal partner={dialog.partner} onClose={() => setDialog(null)} onSaved={(m) => done(m)} /> : null}
      <ConfirmTrash
        open={dialog?.kind === 'delete'}
        what={dialog?.kind === 'delete' ? dialog.partner.name : 'partner'}
        table="partners"
        id={dialog?.kind === 'delete' ? dialog.partner.id : null}
        onClose={() => setDialog(null)}
        onDone={() => {
          if (dialog?.kind !== 'delete') return
          setParams({}, { replace: true })
          done(`Deleted: ${dialog.partner.name} is in the trash.`)
        }}
      />
      <ConfirmTrash
        open={dialog?.kind === 'remove-entry'}
        what="this history entry"
        table="partner_interactions"
        id={dialog?.kind === 'remove-entry' ? dialog.entry.id : null}
        onClose={() => setDialog(null)}
        onDone={() => done('Removed the history entry.')}
      />
    </div>
  )
}

/** The due date, or "Overdue" in red once it has passed */
function DueCell({ partner, today }: { partner: Partner; today: string }) {
  if (!partner.next_step_due) return <span className="text-muted">—</span>
  if (isOverdue(partner, today))
    return (
      <span title={`Was due ${dayMonthYear(partner.next_step_due)}`} className="flex flex-col items-start gap-0.5">
        <Pill tone="magenta">Overdue</Pill>
        <span className="text-[13px] text-[#A30D4C]">{shortDayMonth(partner.next_step_due)}</span>
      </span>
    )
  return <>{shortDayMonth(partner.next_step_due)}</>
}

function Profile({
  me,
  partner: p,
  today,
  history,
  onDialog,
}: {
  me: Me
  partner: Partner
  today: string
  history: Interaction[]
  onDialog: (d: Dialog) => void
}) {
  const s = stageOf(p.stage)
  const contact = [p.main_contact_name, p.main_contact_title].filter(Boolean).join(', ')
  const agreementName = p.agreement_label ?? p.agreement?.title ?? null
  const overdue = isOverdue(p, today)

  return (
    <section id="partner-profile" className="flex scroll-mt-6 flex-col gap-3.5 rounded-card border border-line bg-white p-6 xl:col-span-2" aria-labelledby="partner-name">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-sm text-muted">Partner profile</span>
          <h2 id="partner-name" className="text-[30px]">
            {p.name}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={s.tone}>{s.label}</Pill>
          {p.focus_area ? <Pill tone="blue">{areaLabel(p.focus_area)}</Pill> : null}
          {p.kind === 'sponsor' ? <Pill tone="grey">Sponsor</Pill> : null}
          {canEditPartner(me) ? (
            <span className="ml-2">
              <LinkButton onClick={() => onDialog({ kind: 'edit', partner: p })} label={`Edit ${p.name}`}>
                Edit
              </LinkButton>
            </span>
          ) : null}
          {canDeletePartner(me) ? (
            <LinkButton danger onClick={() => onDialog({ kind: 'delete', partner: p })} label={`Delete ${p.name}`}>
              Delete
            </LinkButton>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 text-[15px] sm:grid-cols-3">
        <div className="min-w-0">
          <div className="text-[13px] text-muted">Main contact</div>
          <div>{contact || <span className="text-muted">Not recorded</span>}</div>
          {p.main_contact_email ? (
            <a href={`mailto:${p.main_contact_email}`} className="block truncate">
              {p.main_contact_email}
            </a>
          ) : null}
          {p.main_contact_phone ? <a href={`tel:${p.main_contact_phone.replace(/\s+/g, '')}`}>{p.main_contact_phone}</a> : null}
        </div>
        <div>
          <div className="text-[13px] text-muted">Relationship owner</div>
          <div>{p.owner?.full_name ?? <span className="text-muted">No owner</span>}</div>
        </div>
        <div>
          <div className="text-[13px] text-muted">Agreement</div>
          {p.agreement ? (
            <button type="button" onClick={() => void openKnowledgeFile(p.agreement!.file_path)} className="cursor-pointer text-left text-blue hover:text-navy hover:underline">
              {agreementName}
            </button>
          ) : agreementName ? (
            <div>{agreementName}</div>
          ) : (
            <div className="text-muted">None on file</div>
          )}
        </div>
      </div>

      {p.next_step || p.next_step_due ? (
        <p className={`text-[15px] ${overdue ? 'text-[#A30D4C]' : 'text-[#3C4C75]'}`}>
          <span className="font-semibold">Next step:</span> {p.next_step ?? 'Follow up'}
          {p.next_step_due ? `, ${overdue ? 'overdue since' : 'due'} ${dayMonthYear(p.next_step_due)}` : ''}
        </p>
      ) : null}

      <h3 className="text-xl">History</h3>
      {history.length ? (
        <ul className="flex flex-col">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap gap-x-3.5 gap-y-1 border-t border-[#E1E7EF] py-2.5 text-[15px] leading-normal sm:flex-nowrap">
              <span className="w-[110px] flex-none text-muted">{dayMonthYear(h.happened_on)}</span>
              <span className="flex-none">
                <Pill tone="grey">{kindLabel(h.kind)}</Pill>
              </span>
              <span className="min-w-0 flex-1">
                {h.summary}
                {h.logger ? <span className="text-sm text-muted"> · {h.logger.full_name}</span> : null}
              </span>
              {canRemoveEntry(me, h) ? (
                <span className="flex-none">
                  <LinkButton danger onClick={() => onDialog({ kind: 'remove-entry', entry: h })} label={`Remove the ${dayMonthYear(h.happened_on)} entry`}>
                    Remove
                  </LinkButton>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-[#E1E7EF] pt-2.5 text-[15px] text-muted">No contact logged yet.</p>
      )}

      {canLogContact(me, p) || canSetFollowUp(me, p) || canChangeStageOnly(me, p) ? (
        <div className="flex flex-wrap gap-2.5">
          {canLogContact(me, p) ? <Button onClick={() => onDialog({ kind: 'log', partner: p })}>Log contact</Button> : null}
          {canSetFollowUp(me, p) ? (
            <Button variant="secondary" onClick={() => onDialog({ kind: 'follow', partner: p })}>
              Set follow-up
            </Button>
          ) : null}
          {canChangeStageOnly(me, p) ? (
            <Button variant="secondary" onClick={() => onDialog({ kind: 'stage', partner: p })}>
              Change stage
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/** Super admins: "Export all data" (design/Access.dc.html) */
function exportCsv(partners: Partner[], lastContact: Map<string, string>) {
  const cell = (v: string | null | undefined) => {
    const s = v ?? ''
    // Quote every cell, and stop spreadsheet apps from running a cell as a formula
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
  }
  const header = ['Partner', 'Kind', 'Stage', 'Linked to', 'Focus area', 'Relationship owner', 'Main contact', 'Title', 'Email', 'Phone', 'Agreement', 'Last contact', 'Next step', 'Due']
  const rows = partners.map((p) => [
    p.name,
    p.kind === 'sponsor' ? 'Sponsor' : 'Partner',
    stageOf(p.stage).label,
    linkedTo(p) === '—' ? '' : linkedTo(p),
    p.focus_area ? areaLabel(p.focus_area) : '',
    p.owner?.full_name,
    p.main_contact_name,
    p.main_contact_title,
    p.main_contact_email,
    p.main_contact_phone,
    p.agreement_label ?? p.agreement?.title,
    lastContact.get(p.id),
    p.next_step,
    p.next_step_due,
  ])
  const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `ags-partners-${todayIso()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
