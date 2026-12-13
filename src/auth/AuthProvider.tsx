import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Committee, CommitteeRole, Me, Membership, WorkspaceRole } from '../lib/access'
import { supabase, supabaseConfigured, usingSecretKey } from '../lib/supabase'

type AuthState = {
  /** Still finding out whether someone is signed in */
  loading: boolean
  session: Session | null
  /** The signed-in person's profile and roles. Null while loading, or if the login has no profile. */
  me: Me | null
  /** Set when the profile could not be loaded */
  profileError: string | null
  /** True right after following a password reset link */
  recovering: boolean
  signOut: () => Promise<void>
  reloadMe: () => Promise<void>
  /** Set inside "View as a Shaper" (design/Access.dc.html): `me` is then the previewed view, not the real one */
  preview?: Preview | null
}

export type Preview = {
  /** Where the preview's Home lives */
  homePath: string
  /** Where "Leave preview" goes */
  exitTo: string
  /** "Shaper" */
  label: string
}

const AuthContext = createContext<AuthState | null>(null)

type MembershipRow = {
  committee_id: string
  role: CommitteeRole
  title: string | null
  committee: Committee | null
}

async function loadMe(userId: string): Promise<Me | null> {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, full_name, photo_path, workspace_role')
    .eq('user_id', userId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw error
  if (!profile) return null

  const { data: hubYear, error: yearError } = await supabase.rpc('current_hub_year')
  if (yearError) throw yearError

  const [memberships, notes, reviewer, owned] = await Promise.all([
    supabase
      .from('committee_memberships')
      .select('committee_id, role, title, committee:committees(id, slug, name, sort_order)')
      .eq('profile_id', profile.id)
      .eq('hub_year', hubYear as string),
    supabase
      .from('handover_notes')
      .select('id', { count: 'exact', head: true })
      .eq('hub_year', hubYear as string)
      .or(`holder_id.eq.${profile.id},next_holder_id.eq.${profile.id}`),
    supabase.from('recruitment_reviewers').select('intake_id', { count: 'exact', head: true }).eq('profile_id', profile.id),
    supabase.from('partners').select('id', { count: 'exact', head: true }).eq('owner_id', profile.id).is('deleted_at', null),
  ])
  if (memberships.error) throw memberships.error

  return {
    profileId: profile.id,
    fullName: profile.full_name,
    photoPath: profile.photo_path,
    workspaceRole: profile.workspace_role as WorkspaceRole | null,
    memberships: ((memberships.data ?? []) as unknown as MembershipRow[])
      .filter((m): m is Membership => !!m.committee),
    hubYear: (hubYear as string) ?? null,
    hasHandoverNote: (notes.count ?? 0) > 0,
    isReviewer: (reviewer.count ?? 0) > 0,
    ownsPartner: (owned.count ?? 0) > 0,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(supabaseConfigured && !usingSecretKey)
  const [me, setMe] = useState<Me | null>(null)
  // The login whose profile has finished loading (successfully or not)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    if (!supabaseConfigured || usingSecretKey) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // Don't call Supabase from inside this callback: just record the change.
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') setRecovering(false)
      setSession(next)
      setSessionLoading(false)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id ?? null

  const reloadMe = useCallback(async () => {
    if (!userId) {
      setMe(null)
      setLoadedFor(null)
      return
    }
    setProfileError(null)
    try {
      setMe(await loadMe(userId))
    } catch (e) {
      setMe(null)
      setProfileError(e instanceof Error ? e.message : 'Could not load your profile.')
    } finally {
      setLoadedFor(userId)
    }
  }, [userId])

  useEffect(() => {
    void reloadMe()
  }, [reloadMe])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setMe(null)
  }, [])

  const value: AuthState = {
    loading: sessionLoading || (!!userId && loadedFor !== userId),
    session,
    me,
    profileError,
    recovering,
    signOut,
    reloadMe,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/**
 * Shows the pages inside as someone with these roles would see them, without signing out (the Roles & access page's
 * "View as a Shaper"). Only the menu and the page layout follow the previewed roles: the database still answers as
 * the real signed-in person, and anything done in the preview is done as them.
 */
export function ViewAs({ me, preview, children }: { me: Me; preview: Preview; children: ReactNode }) {
  const auth = useAuth()
  return <AuthContext.Provider value={{ ...auth, me, preview }}>{children}</AuthContext.Provider>
}

/** For pages inside the workspace, where the profile is always loaded */
export function useMe(): Me {
  const { me } = useAuth()
  if (!me) throw new Error('useMe used outside a signed-in page')
  return me
}
