import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/primitives'

export function RouteError() {
  const error = useRouteError()
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : 'Unknown error'
  // A failed lazy chunk usually means a new deploy; reload fetches the fresh build.
  const chunkFailed = /dynamically imported module|Loading chunk/i.test(message)
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold text-fg">{chunkFailed ? 'A new version is available' : 'Something went wrong'}</h1>
      <p className="max-w-md text-sm text-muted">{chunkFailed ? 'Reload to get the latest version of the app.' : message}</p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Link to="/">
          <Button variant="secondary">Go home</Button>
        </Link>
      </div>
    </div>
  )
}
