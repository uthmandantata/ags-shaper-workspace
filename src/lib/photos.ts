import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Profile photos live in the private "photos" bucket, so the app asks for short-lived signed links.
// Campaign photos use the same hook with the private "elections" bucket.

const cache = new Map<string, { url: string; expires: number }>()
const ONE_HOUR = 3600

export function usePhotoUrls(paths: (string | null | undefined)[], bucket: 'photos' | 'elections' = 'photos'): Record<string, string> {
  const wanted = [...new Set(paths.filter((p): p is string => !!p))].sort()
  const key = bucket + ':' + wanted.join('|')
  const [urls, setUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    let cancelled = false
    const now = Date.now()
    const fresh: Record<string, string> = {}
    const missing: string[] = []
    for (const p of wanted) {
      const hit = cache.get(bucket + ':' + p)
      if (hit && hit.expires > now) fresh[p] = hit.url
      else missing.push(p)
    }
    setUrls(fresh)
    if (!missing.length) return
    supabase.storage
      .from(bucket)
      .createSignedUrls(missing, ONE_HOUR)
      .then(({ data }) => {
        if (cancelled || !data) return
        const next = { ...fresh }
        for (const item of data) {
          if (item.signedUrl && item.path) {
            cache.set(bucket + ':' + item.path, { url: item.signedUrl, expires: now + (ONE_HOUR - 60) * 1000 })
            next[item.path] = item.signedUrl
          }
        }
        setUrls(next)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return urls
}
