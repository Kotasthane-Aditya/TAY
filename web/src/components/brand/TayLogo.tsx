import { useId } from 'react'
import { cn } from '@/lib/format'
import { DARK_CHECK_PATH, LIGHT_CHECK_PATH, LOGO_BOX, LOGO_COLORS, MARK_BOX, WORDMARK_PATH } from './logoPaths'

export const PRODUCT_NAME = 'tay.co.in'

interface TayMarkProps {
  /** Pixel size (width = height). */
  size?: number
  className?: string
  /** Accessible name. Without it the mark is decorative (aria-hidden). */
  title?: string
}

// The check marks centred in a 64 x 64 tile, using 76 % of its width.
const TILE = 64
const MARK_SCALE = Math.min((TILE * 0.76) / MARK_BOX.width, (TILE * 0.76) / MARK_BOX.height)
const MARK_TX = (TILE - MARK_BOX.width * MARK_SCALE) / 2 - MARK_BOX.x * MARK_SCALE
const MARK_TY = (TILE - MARK_BOX.height * MARK_SCALE) / 2 - MARK_BOX.y * MARK_SCALE

/**
 * The TAY check marks on a white rounded tile (app-icon style), for small spots such as the sidebar and the favicon where the
 * "TAY" letters would be too small to read. The white tile keeps the logo colours readable in the dark theme too.
 */
export function TayMark({ size = 32, className, title }: TayMarkProps) {
  const titleId = `tay-t-${useId().replace(/:/g, '')}`
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${TILE} ${TILE}`}
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      {...(title ? { role: 'img', 'aria-labelledby': titleId } : { 'aria-hidden': true, focusable: false })}
    >
      {title && <title id={titleId}>{title}</title>}
      <rect width={TILE} height={TILE} rx="14" fill="#fff" />
      <rect x="0.5" y="0.5" width={TILE - 1} height={TILE - 1} rx="13.5" fill="none" stroke={LOGO_COLORS.dark} strokeOpacity="0.14" />
      <g transform={`translate(${MARK_TX} ${MARK_TY}) scale(${MARK_SCALE})`}>
        <path fill={LOGO_COLORS.light} d={LIGHT_CHECK_PATH} />
        <path fill={LOGO_COLORS.dark} d={DARK_CHECK_PATH} />
      </g>
    </svg>
  )
}

/** The full TAY logo artwork (check marks above "TAY"), [height] px tall, transparent background. Decorative. */
export function TayLogoArt({ height, className }: { height: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${LOGO_BOX.x} ${LOGO_BOX.y} ${LOGO_BOX.width} ${LOGO_BOX.height}`}
      height={height}
      width={Math.round((height * LOGO_BOX.width) / LOGO_BOX.height)}
      className={cn('block shrink-0', className)}
      aria-hidden
      focusable={false}
    >
      <path fill={LOGO_COLORS.light} d={LIGHT_CHECK_PATH} />
      <path fill={LOGO_COLORS.dark} d={DARK_CHECK_PATH} />
      <path fill={LOGO_COLORS.dark} fillRule="evenodd" d={WORDMARK_PATH} />
    </svg>
  )
}

/** The "tay.co.in" product name in text: "tay" in the foreground colour, ".co.in" in the tay brand colour. */
export function TayWordmark({ className, tone = 'default' }: { className?: string; tone?: 'default' | 'inverse' }) {
  return (
    <span className={cn('font-display leading-none tracking-[-0.02em] whitespace-nowrap', className)}>
      <span className={cn('font-extrabold', tone === 'inverse' ? 'text-white' : 'text-fg')}>tay</span>
      <span className={cn('font-medium', tone === 'inverse' ? 'text-white/75' : 'text-tay')}>.co.in</span>
    </span>
  )
}

const SIZES = {
  sm: { logo: 32, mark: 24 },
  md: { logo: 44, mark: 32 },
  lg: { logo: 60, mark: 44 },
} as const

interface TayLogoProps {
  size?: keyof typeof SIZES
  /** Show the full logo with "TAY" (default true); false shows only the check-mark tile. */
  showWordmark?: boolean
  className?: string
  /** 'inverse' adds a light ring around the logo's white chip, for use on a coloured background. */
  tone?: 'default' | 'inverse'
}

/**
 * The full TAY logo, labelled "tay.co.in" for assistive tech. It sits on a white chip so its blues read on the dark theme and on
 * brand-coloured panels too (on a white page the chip is invisible).
 */
export function TayLogo({ size = 'md', showWordmark = true, className, tone }: TayLogoProps) {
  const s = SIZES[size]
  if (!showWordmark) return <TayMark size={s.mark} title={PRODUCT_NAME} className={className} />
  return (
    <span
      className={cn('inline-flex shrink-0 rounded-xl bg-white p-1', tone === 'inverse' ? 'ring-1 ring-white/30' : 'dark:ring-1 dark:ring-white/10', className)}
      role="img"
      aria-label={PRODUCT_NAME}
    >
      <TayLogoArt height={s.logo} />
    </span>
  )
}
