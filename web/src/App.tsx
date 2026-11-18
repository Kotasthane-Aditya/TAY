import { useEffect } from 'react'
import { RouterProvider } from 'react-router'
import { router } from './routes/router'
import { Toaster } from './components/ui/Toaster'
import { useAuthStore } from './store/authStore'
import { useSyncStore } from './store/syncStore'
import { useUiStore } from './store/uiStore'

export function App() {
  const bootstrap = useAuthStore((s) => s.bootstrap)
  const initSync = useSyncStore((s) => s.init)

  useEffect(() => {
    useUiStore.getState().applyBranding(undefined)
    void bootstrap()
    return initSync()
  }, [bootstrap, initSync])

  return (
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>
  )
}
