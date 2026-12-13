import { useState } from 'react'
import { Outlet } from 'react-router'
import logo from '../assets/logo.png'
import { Link } from 'react-router'
import { useAuth, useMe } from '../auth/AuthProvider'
import { useNavBadges } from '../lib/badges'
import Sidebar from './Sidebar'

/** Side menu plus the main content area. On small screens the menu opens from a top bar. */
export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false)
  const me = useMe()
  const { preview } = useAuth()
  const badges = useNavBadges(me)

  return (
    <div className="min-h-screen bg-page lg:flex">
      {/* Top bar on small screens */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-white px-4 py-3 lg:hidden print:hidden">
        <div className="flex items-center gap-3">
          <img src={logo} alt="Global Shapers Community Abuja" className="h-9 w-auto" />
          <span className="font-heading text-[17px]">Shaper Workspace</span>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          className="flex size-11 items-center justify-center rounded-full border border-line"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </header>

      {/* Menu drawer on small screens */}
      {menuOpen && (
        <div className="fixed inset-0 z-30 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-navy/40"
          />
          <aside className="relative h-full w-[280px] max-w-[85vw] shadow-xl">
            <Sidebar badges={badges} onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      {/* Fixed menu on large screens */}
      <aside className="sticky top-0 hidden h-screen w-[260px] flex-none border-r border-line lg:block print:hidden">
        <Sidebar badges={badges} />
      </aside>

      <main className="min-w-0 flex-1 px-5 py-8 sm:px-10 sm:pb-12">
        {preview ? (
          <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy px-5 py-3 text-[15px] text-white">
            <span>
              <strong>Previewing the {preview.label} view.</strong> You’re still signed in as yourself: the data and anything you do
              here are yours, and links on the page open the real pages.
            </span>
            <Link to={preview.exitTo} className="font-semibold text-white underline hover:text-white">
              Leave preview
            </Link>
          </div>
        ) : null}
        <Outlet />
      </main>
    </div>
  )
}
