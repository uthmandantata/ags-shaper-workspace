import { Avatar } from '../../components/ui'
import type { CommitteeRole, WorkspaceRole } from '../../lib/access'
import { describeAccess, workspaceRoleLabel, type AccessData, type Held } from './shared'

// The person block of the "Access adds up" card (design/Access.dc.html): their committees with a role pill each,
// and the combined result in plain words, worked out from the permissions table in the database.

const ROLE_PILL: Record<CommitteeRole, { label: string; tone: string }> = {
  member: { label: 'Shaper', tone: 'bg-page text-[#3C4C75]' },
  lead: { label: 'Lead', tone: 'bg-[#DCE8F7] text-[#124A85]' },
  'co-lead': { label: 'Co-Lead', tone: 'bg-[#DCE8F7] text-[#124A85]' },
  chair: { label: 'Chair', tone: 'bg-[#DCE8F7] text-[#124A85]' },
}

export function ResultBox({
  name,
  photoUrl,
  role,
  held,
  committees,
  data,
  hubYear,
  prefix = 'Result',
}: {
  name: string
  photoUrl?: string | null
  role: WorkspaceRole | null
  held: Held[]
  committees: { name: string; role: CommitteeRole }[]
  data: AccessData
  hubYear?: string | null
  prefix?: string
}) {
  const result = describeAccess(role, held, data.matrix, data.areas)
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
      <div className="flex items-center gap-3">
        <Avatar name={name} url={photoUrl} size={44} />
        <div>
          <div className="text-[17px] font-bold">{name}</div>
          <div className="text-sm text-muted">
            {workspaceRoleLabel(role)}
            {hubYear ? ` · Hub year ${hubYear}` : ''}
          </div>
        </div>
      </div>
      {committees.length ? (
        <ul className="flex flex-col gap-2 text-[15px]">
          {committees.map((c) => (
            <li key={c.name} className="flex items-center justify-between gap-2">
              <span>{c.name}</span>
              <span className={`whitespace-nowrap rounded-full px-2.5 py-[3px] text-[13px] font-bold ${ROLE_PILL[c.role].tone}`}>{ROLE_PILL[c.role].label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-2 rounded-xl bg-page p-3 text-sm leading-normal text-nav" aria-live="polite">
        {result.groups.length ? (
          <>
            <span className="font-semibold">{prefix}:</span>
            <ul className="flex flex-col gap-1">
              {result.groups.map((g) => (
                <li key={g.key}>
                  <strong>{g.label}:</strong> {g.areas.join(', ')}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <span>
            <strong>{prefix}:</strong> {result.summary}
          </span>
        )}
        {result.notes.length ? (
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {result.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
