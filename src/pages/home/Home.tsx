import { useMe } from '../../auth/AuthProvider'
import { isAdmin } from '../../lib/access'
import AdminHome from './AdminHome'
import MemberHome from './MemberHome'

/** Admins and super admins get design/Main.dc.html; everyone else gets design/MemberHome.dc.html */
export default function Home() {
  const me = useMe()
  return isAdmin(me) ? <AdminHome /> : <MemberHome />
}
