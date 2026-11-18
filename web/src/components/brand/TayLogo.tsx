import { useId } from 'react'
import { cn } from '@/lib/format'

export const PRODUCT_NAME = 'tay.co.in'

interface TayMarkProps {
  /** Pixel size (width = height). */
  size?: number
  className?: string
  /** Accessible name. Without it the mark is decorative (aria-hidden). */
  title?: string
}

/** The tay.co.in app icon: gradient square, a "t" whose tail sweeps into a check, and an AI sparkle. */
export function TayMark({ size = 32, className, title }: TayMarkProps) {
  const uid = useId().replace(/:/g, '')
  const gradientId = `tay-g-${uid}`
  const titleId = `tay-t-${uid}`
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      {...(title ? { role: 'img', 'aria-labelledby': titleId } : { 'aria-hidden': true, focusable: false })}
    >
      {title && <title id={titleId}>{title}</title>}
      <defs>
        <linearGradient id={gradientId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="0.55" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradientId})`} />
      <path d="M24 12.5v25c0 6.3 4.6 9.4 10 6.4L52 26" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.5 24h19" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <path d="M48 7.5c.7 3.6 2.4 5.3 6 6-3.6.7-5.3 2.4-6 6-.7-3.6-2.4-5.3-6-6 3.6-.7 5.3-2.4 6-6z" fill="#e0e7ff" />
    </svg>
  )
}

/** The "tay.co.in" wordmark text: "tay" in the foreground colour, ".co.in" in the tay brand colour. */
export function TayWordmark({ className, tone = 'default' }: { className?: string; tone?: 'default' | 'inverse' }) {
  return (
    <span className={cn('font-display leading-none tracking-[-0.02em] whitespace-nowrap', className)}>
      <span className={cn('font-extrabold', tone === 'inverse' ? 'text-white' : 'text-fg')}>tay</span>
      <span className={cn('font-medium', tone === 'inverse' ? 'text-white/75' : 'text-tay')}>.co.in</span>
    </span>
  )
}

const SIZES = {
  sm: { mark: 24, text: 'text-base', gap: 'gap-2' },
  md: { mark: 32, text: 'text-lg', gap: 'gap-2.5' },
  lg: { mark: 44, text: 'text-2xl', gap: 'gap-3' },
} as const

interface TayLogoProps {
  size?: keyof typeof SIZES
  /** Show the "tay.co.in" text next to the mark (default true). */
  showWordmark?: boolean
  className?: string
  /** Extra classes for the wordmark. */
  wordmarkClassName?: string
  /** 'inverse' renders the wordmark in white for use on a coloured background. */
  tone?: 'default' | 'inverse'
}

/** Mark + wordmark. Labelled "tay.co.in" for assistive tech. */
export function TayLogo({ size = 'md', showWordmark = true, className, wordmarkClassName, tone }: TayLogoProps) {
  const s = SIZES[size]
  if (!showWordmark) return <TayMark size={s.mark} title={PRODUCT_NAME} className={className} />
  return (
    <span className={cn('inline-flex items-center', s.gap, className)} role="img" aria-label={PRODUCT_NAME}>
      <TayMark size={s.mark} />
      <TayWordmark tone={tone} className={cn(s.text, wordmarkClassName)} />
    </span>
  )
}
