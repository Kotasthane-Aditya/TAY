import { useEffect } from 'react'
import { useUiStore } from '@/store/uiStore'

/** Sets "<page> · <app name>" as the tab title while the page is mounted, then restores the app name. */
export function useDocumentTitle(title: string) {
  const app = useUiStore((s) => s.branding?.appName) || 'tay.co.in'
  useEffect(() => {
    document.title = `${title} · ${app}`
    return () => {
      document.title = app
    }
  }, [title, app])
}
