import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { contrastText } from '@/store/uiStore'
import { PRODUCT_NAME, TayMark, TayWordmark } from '@/components/brand/TayLogo'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'

export interface JoinBranding {
  name: string
  appName: string
  primaryColor: string
  logoDataUrl?: string
}

const HEX = /^#[0-9a-f]{6}$/i

/** Brand colour applied to this subtree only, so the join page looks like the inviting company. */
function brandStyle(color?: string): CSSProperties | undefined {
  if (!color || !HEX.test(color)) return undefined
  return { '--brand': color, '--brand-fg': contrastText(color) } as CSSProperties
}

/** Centred public layout for the join flow, branded with the organisation when known. */
export function JoinShell({ branding, children }: { branding?: JoinBranding; children: ReactNode }) {
  const { t } = useT()
  return (
    <div className="brand-scope flex min-h-screen flex-col bg-bg" style={brandStyle(branding?.primaryColor)}>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center gap-3 px-4 sm:px-6">
          {branding?.logoDataUrl ? (
            <img src={branding.logoDataUrl} alt="" className="h-9 w-9 rounded-lg object-contain" />
          ) : (
            branding ? (
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-sm font-bold text-brand-fg" aria-hidden>
                {(branding.appName || branding.name)[0]?.toUpperCase()}
              </span>
            ) : (
              <TayMark size={36} />
            )
          )}
          <div className="min-w-0">
            {branding ? <p className="truncate text-sm font-semibold text-fg">{branding.appName || PRODUCT_NAME}</p> : <TayWordmark className="text-base" />}
            {branding && <p className="truncate text-xs text-subtle">{branding.name}</p>}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
      <footer className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 px-4 pb-8 text-xs text-subtle sm:px-6">
        <a href="/" className="inline-flex items-center gap-1.5 hover:text-fg">
          <TayMark size={16} />
          <span>
            {rich(t('Powered by {brand}'), { brand: <span className="font-medium">tay.co.in</span> })}
          </span>
        </a>
        <nav className="flex gap-4" aria-label={t('Legal')}>
          <Link to="/terms" className="hover:text-fg">
            {t('Terms')}</Link>
          <Link to="/privacy" className="hover:text-fg">
            {t('Privacy')}</Link>
          <Link to="/support" className="hover:text-fg">
            {t('Support')}</Link>
        </nav>
      </footer>
    </div>
  )
}
