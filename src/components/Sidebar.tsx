import { Link, NavLink } from 'react-router'
import logo from '../assets/logo.png'
import { useAuth, useMe } from '../auth/AuthProvider'
import { canSeeNav, isAdmin, isLeadOfAny, roleLine, viewLabel } from '../lib/access'
import { usePhotoUrls } from '../lib/photos'
import { navItems } from '../nav'
import { Avatar } from './ui'

type SidebarProps = {
  badges: Record<string, number>
  onNavigate?: () => void
}

/** The shared side menu, built from design/Sidebar.dc.html. Items follow the signed-in person's roles. */
export default function Sidebar({ badges, onNavigate }: SidebarProps) {
  const me = useMe()
  const { signOut, preview } = useAuth()
  const photos = usePhotoUrls([me.photoPath])
  // Admins and committee leads start on every project, so their menu says "Projects", not "My projects"
  const seesAllProjects = isAdmin(me) || isLeadOfAny(me)
  const items = navItems.filter((item) => canSeeNav(me, item.id))

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto bg-white px-4 py-6">
      <div className="flex items-center gap-3 px-2">
        <img src={logo} alt="Global Shapers Community Abuja" className="h-12 w-auto" />
        <div className="flex flex-col">
          <span className="font-heading text-[19px] leading-[1.1]">Shaper Workspace</span>
          <span className="text-[13px] text-muted">{viewLabel(me)}</span>
        </div>
      </div>

      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        {items.map((item) =>
          // In the "View as a Shaper" preview only Home opens; the other pages would show the real view
          preview && item.id !== 'home' ? (
            <span
              key={item.id}
              aria-disabled="true"
              title="Not open in the preview"
              className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-xl px-3 py-[11px] text-[15px] font-medium text-nav opacity-70"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="flex-none"
              >
                <path d={item.icon} />
              </svg>
              <span className="flex-1">{!seesAllProjects && item.shaperLabel ? item.shaperLabel : item.label}</span>
            </span>
          ) : (
          <NavLink
            key={item.id}
            to={preview && item.id === 'home' ? preview.homePath : item.path}
            end={item.path === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              [
                'flex min-h-11 items-center gap-3 rounded-xl px-3 py-[11px] text-[15px] font-medium no-underline transition-colors',
                isActive ? 'bg-navy text-white' : 'text-nav hover:bg-page',
              ].join(' ')
            }
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="flex-none"
            >
              <path d={item.icon} />
            </svg>
            <span className="flex-1">{!seesAllProjects && item.shaperLabel ? item.shaperLabel : item.label}</span>
            {badges[item.id] ? (
              <span className="rounded-full bg-magenta px-2 py-0.5 text-xs font-bold text-white">{badges[item.id]}</span>
            ) : null}
          </NavLink>
          ),
        )}
      </nav>

      <div className="mt-2 flex flex-col gap-3 border-t border-line px-2 pt-4">
        <div className="flex items-center gap-3">
          <Avatar name={me.fullName} url={me.photoPath ? photos[me.photoPath] : null} />
          <div className="flex min-w-0 flex-col">
            <span className="text-[15px] font-semibold">{me.fullName}</span>
            <span className="text-[13px] text-muted">{roleLine(me.workspaceRole, me.memberships)}</span>
          </div>
        </div>
        {preview ? (
          <Link
            to={preview.exitTo}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-nav no-underline hover:bg-page"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            Leave preview
          </Link>
        ) : (
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-nav hover:bg-page"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" />
          </svg>
          Sign out
        </button>
        )}
      </div>
    </div>
  )
}
