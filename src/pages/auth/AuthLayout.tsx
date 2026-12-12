import type { ReactNode } from 'react'
import logo from '../../assets/logo.png'

/** The frame around the sign-in pages: logo, heading and a white card on the page background */
export default function AuthLayout({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <main className="flex w-full max-w-[440px] flex-col gap-6">
        <div className="flex items-center gap-3">
          <img src={logo} alt="Global Shapers Community Abuja" className="h-12 w-auto" />
          <span className="font-heading text-[19px] leading-[1.1]">Shaper Workspace</span>
        </div>
        <section className="flex flex-col gap-5 rounded-card border border-line bg-white p-6 sm:p-8">
          <header className="flex flex-col gap-1.5">
            <span className="text-[15px] text-muted">{eyebrow}</span>
            <h1 className="text-[40px] leading-none">{title}</h1>
            {intro ? <p className="mt-1 text-[15px] leading-normal text-[#3C4C75]">{intro}</p> : null}
          </header>
          {children}
        </section>
        <p className="text-center text-[13px] text-muted">For members of the Abuja Global Shapers hub only.</p>
      </main>
    </div>
  )
}
