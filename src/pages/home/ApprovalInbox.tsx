import { useState } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, Card, ErrorNote } from '../../components/ui'
import { isSuperAdmin, isSuperAdminApprover } from '../../lib/access'
import { dayMonthYear } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { must, useAsync } from '../../lib/useAsync'
import { accessError } from '../access/shared'

// "Waiting for your approval": new super admin requests for the Curator and the Technology lead when they aren't
// super admins themselves (super admins approve on Roles & access). The list comes from
// super_admin_approvals_for_me() in 016_approval_inbox.sql; approving and rejecting go through approve_super_admin()
// and reject_super_admin() in 015, which decide who may.

type Waiting = {
  request_id: string
  target_name: string
  requested_by: string | null
  requested_at: string
  approve_as: 'Curator' | 'Technology lead'
  other_approver: string | null
}

export default function ApprovalInbox() {
  const me = useMe()
  const show = isSuperAdminApprover(me) && !isSuperAdmin(me)
  if (!show) return null
  return <Inbox />
}

function Inbox() {
  const { data, error, reload } = useAsync(
    async () => must(await supabase.rpc('super_admin_approvals_for_me')) as Waiting[],
    [],
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const act = async (w: Waiting, action: 'approve' | 'reject') => {
    setBusy(w.request_id + action)
    setActionError(null)
    const res =
      action === 'approve'
        ? await supabase.rpc('approve_super_admin', { p_request: w.request_id })
        : await supabase.rpc('reject_super_admin', { p_request: w.request_id })
    setBusy(null)
    if (res.error) {
      setActionError(accessError(res.error))
      return
    }
    setNotice(
      action === 'reject'
        ? `Rejected the request to make ${w.target_name} a super admin.`
        : res.data === 'approved'
          ? `${w.target_name} is now a super admin.`
          : `Approved. ${w.target_name} becomes a super admin once the ${w.approve_as === 'Curator' ? 'Technology lead' : 'Curator'} approves too.`,
    )
    void reload()
  }

  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!data?.length && !notice) return null

  return (
    <Card className="border-magenta">
      <h2 className="text-[26px] leading-tight">Waiting for your approval</h2>
      {notice ? (
        <p role="status" className="rounded-2xl border border-[#BFE5CE] bg-[#DDF3E6] px-4 py-3 text-[15px] text-[#0E6B3A]">
          {notice}
        </p>
      ) : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}
      {data?.length ? (
        <>
          <p className="text-[15px] leading-normal text-[#3C4C75]">
            A new super admin needs both the Curator and the Technology lead. Only approve someone you expect to see everything
            in the workspace, including roles, settings and the access log.
          </p>
          <ul className="flex flex-col">
            {data.map((w) => (
              <li key={w.request_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E1E7EF] py-3">
                <div className="flex flex-col gap-1">
                  <span className="text-[17px] font-bold">Make {w.target_name} a super admin</span>
                  <span className="text-sm text-muted">
                    Proposed by {w.requested_by ?? 'a super admin'} on {dayMonthYear(w.requested_at)}. You approve as the {w.approve_as}.
                    {w.other_approver ? ` ${w.other_approver} has already approved.` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void act(w, 'approve')} disabled={!!busy}>
                    {busy === w.request_id + 'approve' ? 'Approving…' : 'Approve'}
                  </Button>
                  <Button variant="secondary" onClick={() => void act(w, 'reject')} disabled={!!busy}>
                    {busy === w.request_id + 'reject' ? 'Rejecting…' : 'Reject'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  )
}
