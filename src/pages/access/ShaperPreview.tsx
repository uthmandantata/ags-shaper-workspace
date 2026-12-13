import { ViewAs, useMe } from '../../auth/AuthProvider'
import AppShell from '../../components/AppShell'
import type { Me } from '../../lib/access'

// "View as a Shaper" (design/Access.dc.html): the Shaper home (design/MemberHome.dc.html) and the Shaper menu,
// without signing out. The previewed person is the signed-in super admin as a plain Shaper: no committee roles,
// no handover note, not a reviewer, no partners. The page itself is MemberHome, the route's child in App.tsx.

export default function ShaperPreview() {
  const me = useMe()
  const asShaper: Me = {
    ...me,
    workspaceRole: 'shaper',
    memberships: [],
    hasHandoverNote: false,
    isReviewer: false,
    ownsPartner: false,
  }
  return (
    <ViewAs me={asShaper} preview={{ homePath: '/access/view-as-shaper', exitTo: '/access', label: 'Shaper' }}>
      <AppShell />
    </ViewAs>
  )
}
