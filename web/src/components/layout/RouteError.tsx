import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/primitives'
import { useT } from '@/i18n'

export function RouteError() {
  const { t } = useT()
  const error = useRouteError()
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : t('Unknown error')
  // A failed lazy chunk usually means a new deploy; reload fetches the fresh build.
  const chunkFailed = /dynamically imported module|Loading chunk/i.test(message)
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold text-fg">{chunkFailed ? t('A new version is available') : t('Something went wrong')}</h1>
      <p className="max-w-md text-sm text-muted">{chunkFailed ? t('Reload to get the latest version of the app.') : message}</p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>{t('Reload')}</Button>
        <Link to="/">
          <Button variant="secondary">{t('Go home')}</Button>
        </Link>
      </div>
    </div>
  )
}
