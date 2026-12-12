import { Link } from 'react-router'

export default function NotFound() {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-4xl leading-none sm:text-5xl">Page not found</h1>
      <p className="text-[15px] text-muted">That page does not exist in the workspace.</p>
      <Link
        to="/"
        className="inline-flex min-h-11 items-center rounded-full bg-magenta px-[22px] text-[15px] font-semibold text-white no-underline"
      >
        Back to home
      </Link>
    </div>
  )
}
