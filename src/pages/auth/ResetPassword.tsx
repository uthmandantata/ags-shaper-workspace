import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Spinner, inputClass } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import AuthLayout from './AuthLayout'

/**
 * Where the "reset your password" email link lands. Supabase signs the person in from the link,
 * then they choose a new password here.
 */
export default function ResetPassword() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
        <Spinner />
      </div>
    )
  }

  if (!session) {
    return (
      <AuthLayout eyebrow="Reset password" title="This link has expired" intro="Reset links work once and only for a short time. Ask for a new one.">
        <Link
          to="/login"
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-magenta px-[22px] text-[15px] font-semibold text-white no-underline"
        >
          Back to sign in
        </Link>
      </AuthLayout>
    )
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters.')
    if (password !== confirm) return setError('The two passwords don’t match.')
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setError(error.message)
    else navigate('/', { replace: true })
  }

  return (
    <AuthLayout eyebrow="Reset password" title="Choose a new password" intro={`For ${session.user.email}. Use at least 8 characters.`}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label="New password">
          {(id) => (
            <input id={id} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          )}
        </Field>
        <Field label="Type it again">
          {(id) => (
            <input id={id} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save and go to the workspace'}
        </Button>
      </form>
    </AuthLayout>
  )
}
