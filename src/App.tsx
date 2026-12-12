import type { ReactNode } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AuthProvider, useMe } from './auth/AuthProvider'
import RequireAuth from './auth/RequireAuth'
import AppShell from './components/AppShell'
import { canSeeNav } from './lib/access'
import { navItems } from './nav'
import CheckIn from './pages/events/CheckIn'
import Events from './pages/events/Events'
import Handover from './pages/Handover'
import Home from './pages/home/Home'
import Impact from './pages/Impact'
import Knowledge from './pages/knowledge/Knowledge'
import Website from './pages/website/Website'
import Partners from './pages/partners/Partners'
import Recruitment from './pages/recruitment/Recruitment'
import Meetings from './pages/meetings/Meetings'
import Members from './pages/Members'
import ProjectBoard from './pages/projects/ProjectBoard'
import ProjectDetail from './pages/projects/ProjectDetail'
import NotFound from './pages/NotFound'
import PlaceholderPage from './pages/PlaceholderPage'
import Login from './pages/auth/Login'
import ResetPassword from './pages/auth/ResetPassword'
import Apply from './pages/apply/Apply'
import Access from './pages/access/Access'
import ShaperPreview from './pages/access/ShaperPreview'
import MemberHome from './pages/home/MemberHome'
import Elections from './pages/elections/Elections'
import CandidatePage from './pages/elections/CandidatePage'
import Ballot from './pages/elections/Ballot'
import Results from './pages/elections/Results'

/** Pages someone's roles don't cover show a short notice instead (the database refuses the data anyway) */
function RequireNav({ id, children }: { id: string; children: ReactNode }) {
  const me = useMe()
  if (canSeeNav(me, id)) return children
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-4xl leading-none sm:text-5xl">Not part of your view</h1>
      <p className="text-[15px] text-muted">Your roles don’t include this page. Ask a super admin if you think they should.</p>
    </div>
  )
}

const built: Record<string, ReactNode> = {
  home: <Home />,
  members: <Members />,
  handover: <Handover />,
  projects: <ProjectBoard />,
  events: <Events />,
  meetings: <Meetings />,
  impact: <Impact />,
  knowledge: <Knowledge />,
  website: <Website />,
  partners: <Partners />,
  recruitment: <Recruitment />,
  elections: <Elections />,
  access: <Access />,
}

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/reset-password', element: <ResetPassword /> },
  // The public application form: no login (014_apply.sql)
  { path: '/apply', element: <Apply /> },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <AppShell />,
        children: [
          ...navItems.map((item) => {
            const element = <RequireNav id={item.id}>{built[item.id] ?? <PlaceholderPage item={item} />}</RequireNav>
            return item.path === '/' ? { index: true, element } : { path: item.path.slice(1), element }
          }),
          {
            path: 'projects/:id',
            element: (
              <RequireNav id="projects">
                <ProjectDetail />
              </RequireNav>
            ),
          },
          {
            path: 'events/check-in/:code',
            element: (
              <RequireNav id="events">
                <CheckIn />
              </RequireNav>
            ),
          },
          {
            path: 'elections/candidate/:id',
            element: (
              <RequireNav id="elections">
                <CandidatePage />
              </RequireNav>
            ),
          },
          {
            path: 'elections/ballot/:id',
            element: (
              <RequireNav id="elections">
                <Ballot />
              </RequireNav>
            ),
          },
          {
            path: 'elections/results/:id',
            element: (
              <RequireNav id="elections">
                <Results />
              </RequireNav>
            ),
          },
          { path: '*', element: <NotFound /> },
        ],
      },
      // "View as a Shaper" on Roles & access: the Shaper home and menu, still signed in as yourself
      {
        path: '/access/view-as-shaper',
        element: (
          <RequireNav id="access">
            <ShaperPreview />
          </RequireNav>
        ),
        children: [{ index: true, element: <MemberHome /> }],
      },
    ],
  },
])

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
