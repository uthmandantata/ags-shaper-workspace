import type { ButtonHTMLAttributes } from 'react'

/**
 * The outlined pill buttons of design/Website.dc.html: small (36px) in the table and the trash, full height (44px)
 * for Delete in the editor. Red outline for deleting.
 */
export default function PillButton({
  danger = false,
  big = false,
  className = '',
  ...rest
}: { danger?: boolean; big?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const look = danger ? 'border-[#E8A6C1] text-[#A30D4C] hover:bg-[#FCE4EE]' : 'border-[#B9C6D8] text-navy hover:bg-page'
  const size = big ? 'min-h-11 px-5 text-[15px]' : 'min-h-9 px-3.5 text-sm'
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center rounded-full border bg-white font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${look} ${size} ${className}`}
      {...rest}
    />
  )
}
