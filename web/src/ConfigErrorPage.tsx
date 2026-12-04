import { TayLogo } from '@/components/brand/TayLogo'
import { useT } from '@/i18n'

/**
 * Rendered instead of the app when a production build was made without VITE_API_BASE_URL
 * (and without an explicit VITE_USE_MOCK=true), so users never land on silent in-browser demo data.
 */
export function ConfigErrorPage() {
  const { t } = useT()
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
      <div role="alert" className="w-full max-w-lg rounded-[14px] border border-border bg-surface p-6 shadow-sm sm:p-8">
        <TayLogo size="md" />
        <h1 className="mt-6 text-xl font-semibold tracking-tight text-fg">{t('tay.co.in is not configured')}</h1>
        <p className="mt-2 text-sm text-muted">{t('This build has no API server address. Set this variable at build time, then rebuild:')}</p>
        <p className="mt-2 text-sm text-muted">
          <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-fg">VITE_API_BASE_URL</code> = <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-fg break-all">https://api.tay.co.in/api/v1</code>
        </p>
        <p className="mt-4 text-xs text-subtle">{t('If you are a user seeing this page, please try again later or contact support@tay.co.in.')}</p>
      </div>
    </main>
  )
}
