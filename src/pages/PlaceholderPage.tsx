import type { NavItem } from '../nav'

/** Empty page used for every menu item until its real screen is built */
export default function PlaceholderPage({ item }: { item: NavItem }) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <span className="text-[15px] text-muted">{item.label}</span>
        <h1 className="text-4xl leading-none sm:text-5xl">{item.title}</h1>
      </header>

      <section className="rounded-card border border-line bg-white p-6">
        <h2 className="text-xl">Coming soon</h2>
        <p className="mt-2 text-[15px] text-muted">
          This page is a placeholder. Its approved design is <code className="text-navy">design/{item.design}</code>.
        </p>
      </section>
    </div>
  )
}
