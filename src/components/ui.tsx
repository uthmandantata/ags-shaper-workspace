import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { initials } from '../lib/access'

// Shared pieces in the design style: white cards with a 20px radius, 44px pill buttons, small status pills.

export function Card({ className = '', children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`flex flex-col gap-3.5 rounded-card border border-line bg-white p-6 ${className}`} {...rest}>
      {children}
    </section>
  )
}

type ButtonVariant = 'primary' | 'secondary'

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: { variant?: ButtonVariant } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const look =
    variant === 'primary'
      ? 'bg-magenta text-white border-0 px-[22px] hover:bg-[#A30D4C]'
      : 'bg-white text-navy border border-[#B9C6D8] px-5 hover:bg-page'
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${look} ${className}`}
      {...rest}
    />
  )
}

const PILL_TONES = {
  green: 'bg-[#DDF3E6] text-[#0E6B3A]',
  magenta: 'bg-[#FCE4EE] text-[#A30D4C]',
  blue: 'bg-[#DCE8F7] text-[#124A85]',
  amber: 'bg-[#FDF0D5] text-[#8A5A00]',
  grey: 'bg-[#E9EEF3] text-muted',
}

export type PillTone = keyof typeof PILL_TONES

export function Pill({ tone, children, className = '' }: { tone: PillTone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-block self-start whitespace-nowrap rounded-full px-2.5 py-[3px] text-[13px] font-bold ${PILL_TONES[tone]} ${className}`}>
      {children}
    </span>
  )
}

export function Avatar({ name, url, size = 40 }: { name: string; url?: string | null; size?: number }) {
  if (url) {
    return (
      <img
        src={url}
        alt={name}
        width={size}
        height={size}
        className="flex-none rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="flex flex-none items-center justify-center rounded-full bg-blue font-bold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials(name)}
    </span>
  )
}

export function ProgressBar({ percent, tone = 'blue', height = 8, track = '#E1E7EF' }: { percent: number; tone?: 'blue' | 'magenta' | 'pink'; height?: number; track?: string }) {
  const color = tone === 'blue' ? '#155597' : tone === 'magenta' ? '#C70E5D' : '#E5106B'
  const width = Math.max(0, Math.min(100, Math.round(percent)))
  return (
    <div className="rounded-full" style={{ height, background: track }} role="presentation">
      <div className="rounded-full" style={{ width: `${width}%`, height, background: color }} />
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-[15px] text-muted">
      <span className="size-5 animate-spin rounded-full border-2 border-line border-t-blue" aria-hidden="true" />
      {label}…
    </div>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl border border-[#F3B7CF] bg-[#FCE4EE] px-4 py-3 text-[15px] text-[#A30D4C]">
      {children}
    </p>
  )
}

/** A labelled form field. Pass the input as the child; the label is linked to it. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      {children(id)}
      {hint ? <span className="text-[13px] text-muted">{hint}</span> : null}
    </div>
  )
}

export const inputClass =
  'min-h-11 w-full rounded-[14px] border border-[#B9C6D8] bg-white px-3.5 text-[15px] text-navy outline-none focus:border-blue focus:ring-2 focus:ring-blue/20'

export const textareaClass =
  'w-full rounded-[14px] border border-[#B9C6D8] bg-white p-3 text-[15px] text-navy outline-none focus:border-blue focus:ring-2 focus:ring-blue/20'

/** A dialog using the native <dialog> element, so focus and Escape are handled by the browser */
export function Modal({
  title,
  open,
  onClose,
  children,
  wide = false,
}: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  /** 760px instead of 520px, for forms with several columns */
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      className={`m-auto ${wide ? 'w-[min(760px,calc(100vw-32px))]' : 'w-[min(520px,calc(100vw-32px))]'} rounded-card border border-line bg-white p-0 text-navy backdrop:bg-navy/40`}
    >
      {open ? (
        <div className="flex flex-col gap-5 p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="text-[26px] leading-tight">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border border-line hover:bg-page"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  )
}

/** Turns a Supabase / Postgres error into a sentence for the person using the app */
export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string } | null
  if (err?.code === '42501' || /row-level security/i.test(err?.message ?? '')) {
    return "You don't have permission to do that."
  }
  return err?.message || 'Something went wrong. Please try again.'
}
