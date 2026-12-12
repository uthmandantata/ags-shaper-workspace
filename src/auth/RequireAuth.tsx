import { Navigate, Outlet, useLocation } from 'react-router'
import { Button, ErrorNote, Spinner } from '../components/ui'
import AuthLayout from '../pages/auth/AuthLayout'
import { useAuth } from './AuthProvider'

/** Every workspace page needs a signed-in person with workspace access. Anyone signed out goes to /login. */
export default function RequireAuth() {
  const { session, me, loading, profileError, signOut, reloadMe } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
        <Spinner label="Opening your workspace" />
      </div>
    )
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  if (profileError) {
    return (
      <AuthLayout eyebrow="Something went wrong" title="We couldn’t load your profile">
        <ErrorNote>{profileError}</ErrorNote>
        <div className="flex flex-wrap gap-2.5">
          <Button onClick={() => void reloadMe()}>Try again</Button>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </AuthLayout>
    )
  }

  // Signed in, but not linked to a member profile, or not given a role yet
  if (!me || !me.workspaceRole) {
    return (
      <AuthLayout
        eyebrow={session.user.email ?? 'Signed in'}
        title="You don’t have access yet"
        intro={
          me
            ? 'Your login works, but a super admin still needs to give you a role in the workspace. Ask the Technology & Website lead.'
            : 'Your login isn’t linked to a member profile. Ask the Technology & Website lead to add your email to your profile.'
        }
      >
        <Button variant="secondary" onClick={() => void signOut()}>
          Sign out
        </Button>
      </AuthLayout>
    )
  }

  return <Outlet />
}
