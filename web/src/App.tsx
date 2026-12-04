import { useEffect } from 'react'
import { RouterProvider } from 'react-router'
import { router } from './routes/router'
import { Toaster } from './components/ui/Toaster'
import { reconcileWithAccount } from './i18n'
import { useAuthStore } from './store/authStore'
import { useSyncStore } from './store/syncStore'
import { useUiStore } from './store/uiStore'

export function App() {
  const bootstrap = useAuthStore((s) => s.bootstrap)
  const initSync = useSyncStore((s) => s.init)
  const authStatus = useAuthStore((s) => s.status)

  useEffect(() => {
    useUiStore.getState().applyBranding(undefined)
    void bootstrap()
    return initSync()
  }, [bootstrap, initSync])

  // Once signed in, follow the language saved on the account (so Web and Android agree); never blocks start-up.
  useEffect(() => {
    if (authStatus === 'authenticated') void reconcileWithAccount()
  }, [authStatus])

  return (
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>
  )
}
