import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Runs an async loader and keeps its result. `reload()` runs it again (after a change),
 * keeping the old data on screen until the new data arrives.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const run = useRef(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps)

  const reload = useCallback(async () => {
    const id = ++run.current
    setLoading(true)
    try {
      const result = await load()
      if (id === run.current) {
        setData(result)
        setError(null)
      }
    } catch (e) {
      if (id === run.current) {
        const err = e as { message?: string }
        setError(err?.message || 'Could not load this page.')
      }
    } finally {
      if (id === run.current) setLoading(false)
    }
  }, [load])

  useEffect(() => {
    void reload()
  }, [reload])

  return { data, error, loading, reload }
}

/** Throws a Supabase error so useAsync can show it; returns the data otherwise */
export function must<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw result.error
  return result.data as T
}
