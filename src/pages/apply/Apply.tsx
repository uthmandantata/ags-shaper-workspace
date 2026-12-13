import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import logo from '../../assets/logo.png'
import { Button, ErrorNote, Field, Spinner, inputClass, textareaClass } from '../../components/ui'
import { dayMonthYear } from '../../lib/dates'
import { supabase, supabaseConfigured } from '../../lib/supabase'
import type { Question } from '../recruitment/shared'

// The public application form at /apply. No login: it reads the intake through application_window() and sends the
// application through submit_application() (014_apply.sql). The CV goes first into the private "applications" bucket,
// under the intake's folder (the upload rule in 005_storage.sql only lets files in while the intake is open).

type Window = {
  id: string | null
  name: string
  opens_on: string
  closes_on: string
  is_open: boolean
  max_age: number
  must_live_in_abuja: boolean
  form_questions: Question[] | null
}

const MAX_CV_BYTES = 10 * 1024 * 1024
const CV_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
/** Who to write to about their data (optional, set in .env.local) */
const HUB_EMAIL = (import.meta.env.VITE_HUB_EMAIL as string | undefined)?.trim() || null

export default function Apply() {
  const [win, setWin] = useState<Window | null | undefined>(undefined)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)

  useEffect(() => {
    if (!supabaseConfigured) return
    supabase.rpc('application_window').then(({ data, error }) => {
      if (error) setLoadError('The application form couldn’t be loaded. Please try again in a few minutes.')
      else setWin(((data ?? []) as Window[])[0] ?? null)
    })
  }, [])

  if (!supabaseConfigured || loadError) {
    return (
      <ApplyLayout eyebrow="Apply" title="Join the Abuja Hub">
        <ErrorNote>{loadError ?? 'The application form isn’t available right now. Please try again later.'}</ErrorNote>
      </ApplyLayout>
    )
  }
  if (win === undefined) {
    return (
      <ApplyLayout eyebrow="Apply" title="Join the Abuja Hub">
        <Spinner />
      </ApplyLayout>
    )
  }
  if (code) {
    return (
      <ApplyLayout eyebrow={win?.name ?? 'Apply'} title="Thank you for applying">
        <p className="text-[17px] leading-normal text-[#3C4C75]">
          We’ve received your application. Your application number is <strong className="text-navy">{code}</strong>; keep it in
          case you need to contact us about it.
        </p>
        <p className="text-[15px] leading-normal text-[#3C4C75]">
          Shapers will review it after applications close{win ? ` on ${dayMonthYear(win.closes_on)}` : ''}, and we’ll contact you by email
          either way.
        </p>
      </ApplyLayout>
    )
  }
  if (!win || !win.is_open || !win.id) {
    return (
      <ApplyLayout eyebrow="Apply" title="Applications are closed">
        <p className="text-[17px] leading-normal text-[#3C4C75]">
          {win
            ? `Applications for the ${win.name} open on ${dayMonthYear(win.opens_on)} and close on ${dayMonthYear(win.closes_on)}. Come back then: we’d love to hear from you.`
            : 'We aren’t taking applications right now. The next intake will be announced on the hub’s channels. We’d love to hear from you then.'}
        </p>
      </ApplyLayout>
    )
  }
  return <ApplicationForm win={win as Window & { id: string }} onDone={setCode} />
}

function ApplyLayout({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen justify-center bg-page px-4 py-10">
      <main className="flex w-full max-w-[680px] flex-col gap-6">
        <div className="flex items-center gap-3">
          <img src={logo} alt="Global Shapers Community Abuja" className="h-12 w-auto" />
        </div>
        <section className="flex flex-col gap-5 rounded-card border border-line bg-white p-6 sm:p-8">
          <header className="flex flex-col gap-1.5">
            <span className="text-[15px] text-muted">{eyebrow}</span>
            <h1 className="text-[40px] leading-none sm:text-5xl">{title}</h1>
            {intro ? <div className="mt-1 text-[17px] leading-normal text-[#3C4C75]">{intro}</div> : null}
          </header>
          {children}
        </section>
      </main>
    </div>
  )
}

function ApplicationForm({ win, onDone }: { win: Window & { id: string }; onDone: (code: string) => void }) {
  const questions = win.form_questions ?? []
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [city, setCity] = useState('')
  const [abuja, setAbuja] = useState<'' | 'yes' | 'no'>('')
  const [focus, setFocus] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [cv, setCv] = useState<File | null>(null)
  const [consent, setConsent] = useState(false)
  const [website, setWebsite] = useState('') // the spam guard: people never see this field
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The last upload, so trying again after an error doesn't upload the same file twice
  const uploaded = useRef<{ file: File; path: string } | null>(null)

  function pickCv(file: File | null) {
    setError(null)
    if (!file) return setCv(null)
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!CV_TYPES[ext]) {
      setCv(null)
      return setError('Your CV needs to be a PDF or Word file (.pdf, .doc or .docx).')
    }
    if (file.size > MAX_CV_BYTES) {
      setCv(null)
      return setError('Your CV is larger than 10 MB. Please save a smaller copy and attach that.')
    }
    setCv(file)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!cv) return setError('Please attach your CV.')
    if (!abuja) return setError('Please tell us whether you live in Abuja.')
    if (!consent) return setError('Please tick the box to agree to how we use your details.')
    setBusy(true)
    try {
      let path = uploaded.current?.file === cv ? uploaded.current.path : null
      if (!path && !website) {
        const ext = cv.name.split('.').pop()!.toLowerCase()
        const base = cv.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]+/g, '').trim().slice(0, 60) || 'CV'
        path = `${win.id}/${crypto.randomUUID()}/${base}.${ext}`
        const { error: upError } = await supabase.storage.from('applications').upload(path, cv, { contentType: CV_TYPES[ext], upsert: false })
        if (upError) throw new Error('Your CV couldn’t be uploaded. Check your connection and try again.')
        uploaded.current = { file: cv, path }
      }
      const { data, error: rpcError } = await supabase.rpc('submit_application', {
        p_intake: win.id,
        p_full_name: name,
        p_email: email,
        p_phone: phone,
        p_date_of_birth: dob,
        p_city: city,
        p_lives_in_abuja: abuja === 'yes',
        p_focus_areas: focus,
        p_answers: answers,
        p_attachments: path ? [{ name: cv.name.slice(0, 200), path }] : [],
        p_consent: consent,
        p_website: website || null,
      })
      if (rpcError) throw new Error(rpcError.message)
      onDone(data as string)
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const rules = [`under ${win.max_age} on ${dayMonthYear(win.closes_on)}`, win.must_live_in_abuja ? 'living in Abuja' : null].filter(Boolean).join(' and ')

  return (
    <ApplyLayout
      eyebrow={win.name}
      title="Join the Abuja Hub"
      intro={
        <>
          Applications close on <strong className="text-navy">{dayMonthYear(win.closes_on)}</strong>. You can apply if you are {rules}.
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate={false}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name">
            {(id) => <input id={id} required autoComplete="name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Email">
            {(id) => <input id={id} type="email" required autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Phone">
            {(id) => <input id={id} type="tel" required autoComplete="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Date of birth">
            {(id) => <input id={id} type="date" required autoComplete="bday" value={dob} onChange={(e) => setDob(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Where you live" hint="Area and city, for example Wuse 2, Abuja">
            {(id) => <input id={id} required autoComplete="address-level2" maxLength={100} value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-semibold">Do you live in Abuja?</legend>
            <div className="flex gap-5">
              {(['yes', 'no'] as const).map((v) => (
                <label key={v} className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]">
                  <input type="radio" name="abuja" value={v} required checked={abuja === v} onChange={() => setAbuja(v)} className="size-5 accent-[#155597]" />
                  {v === 'yes' ? 'Yes' : 'No'}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <Field label="Causes you care about" hint="For example: climate, waste, education">
          {(id) => <input id={id} required maxLength={200} value={focus} onChange={(e) => setFocus(e.target.value)} className={inputClass} />}
        </Field>

        {questions.map((q) => (
          <Field key={q.key} label={q.label} hint="Up to about 600 words">
            {(id) => (
              <textarea
                id={id}
                required
                rows={5}
                maxLength={4000}
                value={answers[q.key] ?? ''}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))}
                className={textareaClass}
              />
            )}
          </Field>
        ))}

        <Field label="Your CV" hint="PDF or Word, up to 10 MB">
          {(id) => (
            <input
              id={id}
              type="file"
              required
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => pickCv(e.target.files?.[0] ?? null)}
              className="text-[15px] file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:border-solid file:border-[#B9C6D8] file:bg-white file:px-5 file:font-semibold file:text-navy hover:file:bg-page"
            />
          )}
        </Field>

        {/* The spam guard. Hidden from people and screen readers; bots that fill in every field fill this one too. */}
        <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label>
            Leave this empty
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </label>
        </div>

        <section aria-labelledby="privacy-title" className="flex flex-col gap-2.5 rounded-[14px] bg-page p-4 text-[15px] leading-normal text-[#2B3B66]">
          <h2 id="privacy-title" className="text-xl text-navy">
            How we use your details
          </h2>
          <p>
            <strong>What we collect:</strong> what you give us on this form: your name, email address, phone number, date of birth, where
            you live, the causes you care about, your answers and your CV.
          </p>
          <p>
            <strong>Why:</strong> only to decide on your application to the Abuja Hub of the Global Shapers Community, and to contact you
            about it.
          </p>
          <p>
            <strong>Who sees it:</strong> the hub’s Recruitment committee and the Curator. Shapers picked as reviewers score your answers
            without seeing your name or CV; if you reach the interview stage, they see your name, contact details and CV too.
          </p>
          <p>
            <strong>How long we keep it:</strong> if your application isn’t successful, we delete it, with your CV, after this intake
            closes. If you join the hub, your details become your member profile.
          </p>
          <p>
            <strong>Your rights:</strong> under the Nigeria Data Protection Act 2023 you can ask to see, correct or delete your details, or
            withdraw your consent, at any time
            {HUB_EMAIL ? (
              <>
                {' '}
                by emailing <a href={`mailto:${HUB_EMAIL}`}>{HUB_EMAIL}</a>
              </>
            ) : (
              ' by contacting the hub’s Recruitment committee'
            )}
            .
          </p>
        </section>

        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-normal">
          <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-5 flex-none accent-[#155597]" />
          <span>I’ve read how my details will be used, and I agree to the hub using them to decide on my application.</span>
        </label>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Sending your application…' : 'Send application'}
          </Button>
        </div>
      </form>
    </ApplyLayout>
  )
}
