import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Spinner, inputClass } from '../../components/ui'
import { supabase, supabaseConfigured, usingSecretKey } from '../../lib/supabase'
import AuthLayout from './AuthLayout'

type Mode = 'sign-in' | 'forgot' | 'sent'

export default function Login() {
  const { session, loading } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const [mode, setMode] = useState<Mode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!supabaseConfigured || usingSecretKey) return <NotConfigured secret={usingSecretKey} />
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
        <Spinner />
      </div>
    )
  }
  if (session) return <Navigate to={from} replace />

  async function signIn(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) {
      setError(
        /invalid login credentials/i.test(error.message)
          ? 'That email and password don’t match. Check them, or reset your password.'
          : /email not confirmed/i.test(error.message)
            ? 'Confirm your email first: open the link we sent you.'
            : error.message,
      )
    }
    // On success the session changes and this page redirects.
  }

  async function sendReset(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setBusy(false)
    if (error) setError(error.message)
    else setMode('sent')
  }

  if (mode === 'sent') {
    return (
      <AuthLayout
        eyebrow="Forgot password"
        title="Check your email"
        intro={
          <>
            If <strong className="text-navy">{email.trim()}</strong> belongs to a workspace login, a link to choose a new
            password is on its way. The link works once.
          </>
        }
      >
        <Button variant="secondary" onClick={() => setMode('sign-in')}>
          Back to sign in
        </Button>
      </AuthLayout>
    )
  }

  if (mode === 'forgot') {
    return (
      <AuthLayout
        eyebrow="Forgot password"
        title="Reset your password"
        intro="Enter the email you sign in with. We’ll send you a link to choose a new password."
      >
        <form onSubmit={sendReset} className="flex flex-col gap-4">
          <Field label="Email">
            {(id) => (
              <input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            )}
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
          <button type="button" onClick={() => { setMode('sign-in'); setError(null) }} className="self-start cursor-pointer py-2 text-[15px] font-semibold text-blue hover:text-navy hover:underline">
            Back to sign in
          </button>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout eyebrow="Welcome back" title="Sign in" intro="Use the email and password for your workspace login.">
      <form onSubmit={signIn} className="flex flex-col gap-4">
        <Field label="Email">
          {(id) => (
            <input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          )}
        </Field>
        <Field label="Password">
          {(id) => (
            <input
              id={id}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <button type="button" onClick={() => { setMode('forgot'); setError(null) }} className="self-start cursor-pointer py-2 text-[15px] font-semibold text-blue hover:text-navy hover:underline">
          Forgot password?
        </button>
      </form>
    </AuthLayout>
  )
}

function NotConfigured({ secret }: { secret: boolean }) {
  return (
    <AuthLayout eyebrow="Setup needed" title="Not connected yet">
      {secret ? (
        <ErrorNote>
          <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code> holds the service role key. Replace it with the
          anon key from Supabase (Project Settings → API) and restart the dev server.
        </ErrorNote>
      ) : (
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Add <code className="text-navy">VITE_SUPABASE_URL</code> and <code className="text-navy">VITE_SUPABASE_ANON_KEY</code> to{' '}
          <code className="text-navy">.env.local</code> (Supabase → Project Settings → API), then restart the dev server.
        </p>
      )}
    </AuthLayout>
  )
}
