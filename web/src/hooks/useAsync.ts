import { useCallback, useEffect, useRef, useState } from 'react'

/** Runs an async loader when deps change; exposes data/error/loading and a reload. */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true })
  const seq = useRef(0)
  const load = useCallback(async () => {
    const my = ++seq.current
    setState((s) => ({ ...s, loading: true, error: undefined }))
    try {
      const data = await loader()
      if (my === seq.current) setState({ data, loading: false })
    } catch (e) {
      if (my === seq.current) setState((s) => ({ data: s.data, error: e as Error, loading: false }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => {
    void load()
  }, [load])
  return { ...state, reload: load, setData: (data: T) => setState({ data, loading: false }) }
}
