import React, { useState, useEffect, useCallback } from 'react'
import { ethers } from 'ethers'
import { useNavigate, Link } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE, getContract, shortenAddress, formatTs } from '../utils/contracts'
import { api } from '../utils/api'
import Layout from '../components/Layout'
import SignInPrompt from '../components/SignInPrompt'

// Must match CREDENTIAL_TYPES in backend/src/vc.js. Each comes with suggested claims.
const TYPES = {
  EmploymentCredential: { label: 'Employment', claims: { employeeName: '', employeeId: '', department: '', jobTitle: '' } },
  SecurityClearanceCredential: { label: 'Security clearance', claims: { employeeName: '', clearanceLevel: '', scope: '' } },
  TrainingCertificateCredential: { label: 'Training certificate', claims: { employeeName: '', course: '', grade: '' } },
  AccessBadgeCredential: { label: 'Access badge', claims: { employeeName: '', building: '', accessZones: '' } },
}

const rowsFor = (type) => Object.keys(TYPES[type].claims).map(k => ({ key: k, value: '' }))
const typeLabel = (t) => TYPES[t]?.label || t

/** Status shown for a stored credential, from live on-chain state plus its dates. */
export function credentialState(c) {
  if (!c.anchored) return ['Not anchored', 'bg-yellow-900 text-yellow-300']
  if (c.revoked) return ['Revoked', 'bg-red-900 text-red-300']
  if (c.validUntil && Date.parse(c.validUntil) <= Date.now()) return ['Expired', 'bg-gray-800 text-gray-300']
  return ['Valid', 'bg-green-900 text-green-300']
}

function download(credential, hash) {
  const blob = new Blob([JSON.stringify(credential, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `credential-${hash.slice(2, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * W3C Verifiable Credentials (Phase 4). Managers and the Admin issue: the backend builds
 * the VC 2.0 document, the issuer signs it in MetaMask (EIP-712, no gas) and anchors its
 * hash on-chain through PlatformCore (one transaction, audited). Holders download their
 * credentials as JSON and present them to anyone, who checks them on the Verify page.
 */
export default function Credentials() {
  const { account, signer } = useWallet()
  const { role } = useRole()
  const { signedIn } = useAuth()
  const navigate = useNavigate()
  const isStaff = role === ROLE.ADMIN || role === ROLE.MANAGER

  const [mine, setMine] = useState([])
  const [issued, setIssued] = useState([])
  const [form, setForm] = useState({ subject: '', type: 'EmploymentCredential', rows: rowsFor('EmploymentCredential'), validUntil: '' })
  const [step, setStep] = useState(null)
  const [msg, setMsg] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)

  const load = useCallback(async () => {
    try {
      setMine((await api('/api/credentials/mine')).credentials)
      if (isStaff) setIssued((await api('/api/credentials/issued')).credentials)
    } catch (e) { setError(e.message) }
  }, [isStaff])

  useEffect(() => { if (signedIn) load() }, [signedIn, load, account])

  if (!signedIn) {
    return <Layout><h1 className="text-2xl font-bold text-white mb-6">Verifiable Credentials</h1><SignInPrompt what="your credentials" /></Layout>
  }

  const setType = (type) => setForm(f => ({ ...f, type, rows: rowsFor(type) }))
  const setRow = (i, patch) => setForm(f => ({ ...f, rows: f.rows.map((r, j) => j === i ? { ...r, ...patch } : r) }))

  async function anchor(hash, holder) {
    setStep('Confirm the anchoring transaction in MetaMask…')
    const core = getContract('PlatformCore', signer)
    const tx = await core.anchorCredential(hash, holder)
    setStep('Waiting for the transaction…')
    await tx.wait()
  }

  async function issue(e) {
    e.preventDefault()
    setError(null); setMsg(null)
    try {
      const claims = {}
      for (const { key, value } of form.rows) {
        const k = key.trim(), v = value.trim()
        if (!k || !v) continue
        // Numbers only when they round-trip exactly, so an ID like 00123 stays text.
        claims[k] = v !== '' && String(Number(v)) === v ? Number(v) : v === 'true' ? true : v === 'false' ? false : v
      }
      setStep('Building the credential…')
      const draft = await api('/api/credentials', {
        method: 'POST',
        body: {
          subject: form.subject.trim(),
          credentialType: form.type,
          claims,
          validUntil: form.validUntil ? new Date(`${form.validUntil}T23:59:59Z`).toISOString() : undefined,
        },
      })
      setStep('Sign the credential in MetaMask (EIP-712, no gas)…')
      // eslint-disable-next-line no-unused-vars
      const { EIP712Domain, ...types } = draft.typedData.types
      const signature = await signer.signTypedData(draft.typedData.domain, types, draft.typedData.message)
      setStep('Attaching the proof…')
      await api(`/api/credentials/${draft.credentialHash}/proof`, { method: 'POST', body: { signature } })
      await anchor(draft.credentialHash, draft.holder)
      setForm(f => ({ ...f, subject: '', rows: rowsFor(f.type), validUntil: '' }))
      await load()
      setMsg(`Issued and anchored. Hash ${draft.credentialHash.slice(0, 18)}…`)
    } catch (e) {
      setError(e.shortMessage || e.reason || e.message)
      await load()
    } finally {
      setStep(null)
    }
  }

  async function revoke(hash) {
    if (!window.confirm('Revoking is permanent: every verifier will see this credential as revoked. Continue?')) return
    setError(null); setMsg(null); setBusy(hash)
    try {
      const tx = await getContract('PlatformCore', signer).revokeCredential(hash)
      await tx.wait()
      await load()
      setMsg('Credential revoked on-chain.')
    } catch (e) { setError(e.shortMessage || e.reason || e.message) }
    setBusy(null)
  }

  async function retryAnchor(c) {
    setError(null); setMsg(null); setBusy(c.credentialHash)
    try {
      await anchor(c.credentialHash, c.subjectAddress)
      await load()
      setMsg('Credential anchored.')
    } catch (e) { setError(e.shortMessage || e.reason || e.message) }
    setStep(null); setBusy(null)
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-2">Verifiable Credentials</h1>
      <p className="text-gray-400 text-sm mb-6 max-w-3xl">
        W3C Verifiable Credentials (VC Data Model 2.0). The issuer signs each credential with their wallet (EIP-712), and only its hash
        goes on-chain, so the claims stay private while anyone can check that the credential is genuine and not revoked.
      </p>
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
      {msg && <p className="text-green-400 text-sm mb-4">{msg}</p>}

      <div className="grid md:grid-cols-2 gap-6">
        <div className="card">
          <h2 className="text-base font-semibold text-white mb-4">My credentials</h2>
          {mine.length === 0 ? (
            <p className="text-gray-500 text-sm">No credentials issued to you yet.</p>
          ) : (
            <div className="space-y-3">
              {mine.map(c => {
                const [label, cls] = credentialState(c)
                const claims = Object.entries(c.credential.credentialSubject).filter(([k]) => k !== 'id')
                return (
                  <div key={c.credentialHash} className="border border-gray-800 rounded-lg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-white text-sm font-medium">{typeLabel(c.credentialType)}</div>
                      <span className={`badge ${cls}`}>{label}</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                      Issued {new Date(c.validFrom).toLocaleDateString()}{c.validUntil && `, valid until ${new Date(c.validUntil).toLocaleDateString()}`}
                    </div>
                    <div className="text-xs text-gray-500 font-mono break-all">by {c.issuer}</div>
                    <dl className="mt-2 bg-gray-950 rounded p-2 text-sm space-y-0.5">
                      {claims.map(([k, v]) => (
                        <div key={k}><span className="text-gray-500">{k}:</span> <span className="text-gray-200">{String(v)}</span></div>
                      ))}
                    </dl>
                    <div className="flex gap-2 mt-3">
                      <button className="btn-secondary text-xs py-1" onClick={() => download(c.credential, c.credentialHash)}>Download JSON</button>
                      <button className="btn-secondary text-xs py-1" onClick={() => navigate('/verify/vc', { state: { credential: c.credential } })}>Verify</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {isStaff && (
          <div className="card">
            <h2 className="text-base font-semibold text-white mb-4">Issue a credential</h2>
            <form onSubmit={issue} className="space-y-3">
              <input className="input" placeholder="Holder wallet address (must have a DID)" required value={form.subject}
                onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} />
              <select className="input" value={form.type} onChange={e => setType(e.target.value)}>
                {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
              <div className="space-y-2">
                {form.rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-5 gap-2">
                    <input className="input col-span-2 font-mono text-xs" placeholder="claim" value={r.key}
                      onChange={e => setRow(i, { key: e.target.value })} />
                    <input className="input col-span-3" placeholder="value" value={r.value}
                      onChange={e => setRow(i, { value: e.target.value })} />
                  </div>
                ))}
                <button type="button" className="text-xs text-brand-400 hover:underline"
                  onClick={() => setForm(f => ({ ...f, rows: [...f.rows, { key: '', value: '' }] }))}>+ Add a claim</button>
              </div>
              <label className="block text-xs text-gray-400">Valid until (optional)
                <input className="input mt-1" type="date" value={form.validUntil}
                  onChange={e => setForm(f => ({ ...f, validUntil: e.target.value }))} />
              </label>
              <button className="btn-primary w-full" type="submit" disabled={!!step || !ethers.isAddress(form.subject.trim())}>
                Sign and issue
              </button>
              {step && <p className="text-yellow-300 text-sm">{step}</p>}
              <p className="text-gray-500 text-xs">You sign twice: the credential itself (free), then one transaction that anchors its hash.</p>
            </form>
          </div>
        )}

        {isStaff && (
          <div className="card md:col-span-2">
            <h2 className="text-base font-semibold text-white mb-4">Issued credentials</h2>
            <p className="text-gray-500 text-xs mb-3">Type, holder and status only. Claims are visible to the holder alone.</p>
            {issued.length === 0 ? (
              <p className="text-gray-500 text-sm">None yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-gray-500 text-xs text-left">
                    <tr><th className="py-2">Type</th><th>Holder</th><th>Issued by</th><th>Issued</th><th>Status</th><th>Hash</th><th></th></tr>
                  </thead>
                  <tbody>
                    {issued.map(c => {
                      const [label, cls] = c.signed ? credentialState(c) : ['Draft (unsigned)', 'bg-gray-800 text-gray-400']
                      return (
                        <tr key={c.credentialHash} className="border-t border-gray-800">
                          <td className="py-2 text-white">{typeLabel(c.credentialType)}</td>
                          <td className="font-mono text-xs">{shortenAddress(c.subjectAddress)}</td>
                          <td className="font-mono text-xs">{shortenAddress(c.issuedBy)}</td>
                          <td className="text-xs text-gray-400">{c.anchoredAt ? formatTs(c.anchoredAt) : new Date(c.createdAt).toLocaleString()}</td>
                          <td><span className={`badge ${cls}`}>{label}</span></td>
                          <td className="font-mono text-xs">
                            {c.anchored ? <Link className="text-brand-400 hover:underline" to={`/verify/vc/${c.credentialHash}`}>{c.credentialHash.slice(0, 10)}…</Link> : `${c.credentialHash.slice(0, 10)}…`}
                          </td>
                          <td className="text-right">
                            {c.anchored && !c.revoked && (
                              <button className="btn-danger text-xs py-1" disabled={busy === c.credentialHash} onClick={() => revoke(c.credentialHash)}>Revoke</button>
                            )}
                            {c.signed && !c.anchored && c.issuedBy.toLowerCase() === account.toLowerCase() && (
                              <button className="btn-secondary text-xs py-1" disabled={busy === c.credentialHash} onClick={() => retryAnchor(c)}>Anchor</button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Layout>
  )
}
