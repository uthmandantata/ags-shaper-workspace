import { useState, type FormEvent } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { Button, ErrorNote, Field, Modal, friendlyError, inputClass } from '../../components/ui'
import { canVerifyImpact } from '../../lib/access'
import { todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'

export type ImpactRow = {
  id: string
  project_id: string | null
  measured_on: string
  measure: string
  value_text: string | null
  value_number: number | null
  unit: string | null
  proof_label: string | null
  proof_path: string | null
  status: 'needs_data' | 'submitted' | 'verified'
  is_headline: boolean
  created_by: string | null
  verified_by: string | null
  verified_at: string | null
}

export const IMPACT_COLUMNS =
  'id, project_id, measured_on, measure, value_text, value_number, unit, proof_label, proof_path, status, is_headline, created_by, verified_by, verified_at'

export const impactStatus: Record<ImpactRow['status'], { label: string; tone: 'green' | 'amber' | 'blue' }> = {
  verified: { label: 'Verified', tone: 'green' },
  submitted: { label: 'To verify', tone: 'blue' },
  needs_data: { label: 'Needs data', tone: 'amber' },
}

/** "1,176" from "1,176" or "57.5%" -> 57.5, so totals can be added up */
function numberFrom(text: string): number | null {
  const m = text.replace(/,/g, '').match(/-?\d+(\.\d+)?/)
  return m ? Number(m[0]) : null
}

const isLink = (p: string) => /^https?:\/\//i.test(p)

/** Opens a proof file: a link as is, or a short-lived link to a file in the evidence bucket */
export async function openProof(path: string) {
  if (isLink(path)) {
    window.open(path, '_blank', 'noopener')
    return
  }
  const win = window.open('', '_blank')
  const { data, error } = await supabase.storage.from('evidence').createSignedUrl(path, 300)
  if (error || !data?.signedUrl) {
    win?.close()
    alert("That file couldn't be opened. You may not have access to it.")
    return
  }
  if (win) win.location.href = data.signedUrl
  else window.location.href = data.signedUrl
}

/** Add or edit an impact result (a row of the impact log on a project page) */
export default function ImpactForm({
  open,
  projectId,
  row,
  onClose,
  onSaved,
}: {
  open: boolean
  projectId: string | null
  row: ImpactRow | null
  onClose: () => void
  onSaved: () => void
}) {
  const me = useMe()
  const verifier = canVerifyImpact(me)
  const [measure, setMeasure] = useState(row?.measure ?? '')
  const [valueText, setValueText] = useState(row?.value_text ?? '')
  const [unit, setUnit] = useState(row?.unit ?? '')
  const [measuredOn, setMeasuredOn] = useState(row?.measured_on ?? todayIso())
  const [proofLabel, setProofLabel] = useState(row?.proof_label ?? '')
  const [proofLink, setProofLink] = useState(row?.proof_path && isLink(row.proof_path) ? row.proof_path : '')
  const [file, setFile] = useState<File | null>(null)
  const [headline, setHeadline] = useState(row?.is_headline ?? false)
  const [verified, setVerified] = useState(row?.status === 'verified')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      let proofPath = row?.proof_path && !isLink(row.proof_path) ? row.proof_path : null
      if (proofLink.trim()) proofPath = proofLink.trim()
      if (file) {
        const safe = file.name.replace(/[^\w.-]+/g, '-').slice(-80)
        const path = `${me.profileId}/${crypto.randomUUID()}-${safe}`
        const { error: upErr } = await supabase.storage.from('evidence').upload(path, file)
        if (upErr) throw upErr
        proofPath = path
      }
      const value = valueText.trim()
      // Editing a verified result without verify rights sends it back for checking (the database does this too)
      const status = !value ? 'needs_data' : verifier ? (verified ? 'verified' : 'submitted') : row?.status === 'verified' ? 'verified' : 'submitted'
      const fields = {
        measure: measure.trim(),
        value_text: value || null,
        value_number: value ? numberFrom(value) : null,
        unit: unit.trim() || null,
        measured_on: measuredOn,
        proof_label: proofLabel.trim() || (proofPath ? 'Proof' : null),
        proof_path: proofPath,
        is_headline: headline,
        status,
      }
      const { error } = row
        ? await supabase.from('impact_measures').update(fields).eq('id', row.id)
        : await supabase.from('impact_measures').insert({ ...fields, project_id: projectId })
      if (error) throw error
      onSaved()
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={row ? 'Edit measure' : 'Add a measure'} open={open} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Measure" hint="What was counted, for example “Students sensitised”">
          {(id) => <input id={id} required value={measure} onChange={(e) => setMeasure(e.target.value)} className={inputClass} />}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Value" hint="Leave empty if the data isn't in yet">
            {(id) => <input id={id} value={valueText} onChange={(e) => setValueText(e.target.value)} placeholder="1,176 or 17 of 41" className={inputClass} />}
          </Field>
          <Field label="Unit" hint="Use ₦ for money raised or in-kind">
            {(id) => <input id={id} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="students" className={inputClass} />}
          </Field>
          <Field label="Date measured">
            {(id) => <input id={id} type="date" required value={measuredOn} onChange={(e) => setMeasuredOn(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Proof name">
            {(id) => <input id={id} value={proofLabel} onChange={(e) => setProofLabel(e.target.value)} placeholder="Test sheet" className={inputClass} />}
          </Field>
        </div>
        <Field label="Proof link" hint="A link to the evidence, or upload a file below">
          {(id) => <input id={id} type="url" value={proofLink} onChange={(e) => setProofLink(e.target.value)} placeholder="https://" className={inputClass} />}
        </Field>
        <Field label="Proof file" hint={row?.proof_path && !isLink(row.proof_path) ? 'A file is attached. Choose another to replace it.' : 'Up to 20 MB'}>
          {(id) => <input id={id} type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[15px]" />}
        </Field>
        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={headline} onChange={(e) => setHeadline(e.target.checked)} className="size-5 accent-blue" />
          Show as a big number on the impact page (once verified)
        </label>
        {verifier ? (
          <label className="flex items-center gap-3 text-[15px]">
            <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="size-5 accent-blue" />
            Mark as verified
          </label>
        ) : (
          <p className="text-sm text-muted">An admin or the Impact Office checks the evidence and marks it verified.</p>
        )}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : row ? 'Save changes' : 'Add measure'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Marks a result verified. Only shown to admins and the Impact Office; the database checks too. */
export async function verifyImpact(id: string): Promise<void> {
  const { error } = await supabase.from('impact_measures').update({ status: 'verified' }).eq('id', id)
  if (error) throw error
}
