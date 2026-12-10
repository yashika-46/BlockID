import React, { useState, useEffect } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { api } from '../utils/api'
import { shortenAddress, formatTs } from '../utils/contracts'

const STATUS = {
  valid: ['VALID', 'bg-green-900 text-green-200', 'border-green-600'],
  revoked: ['REVOKED', 'bg-red-900 text-red-200', 'border-red-600'],
  anchored: ['ANCHORED, NOT REVOKED', 'bg-green-900 text-green-200', 'border-green-600'],
  expired: ['EXPIRED', 'bg-gray-800 text-gray-200', 'border-gray-600'],
  'not-yet-valid': ['NOT YET VALID', 'bg-yellow-900 text-yellow-200', 'border-yellow-600'],
  'not-anchored': ['NOT ISSUED HERE', 'bg-red-900 text-red-200', 'border-red-600'],
  invalid: ['INVALID', 'bg-red-900 text-red-200', 'border-red-600'],
}

/**
 * Public check of a W3C Verifiable Credential. Paste or upload the JSON a holder gives you
 * (or open /verify/vc/<hash> for the on-chain status of a hash alone). No wallet, no login.
 */
export default function CredentialVerifier() {
  const { hash } = useParams()
  const location = useLocation()
  const passed = location.state?.credential
  const [text, setText] = useState(passed ? JSON.stringify(passed, null, 2) : '')
  const [state, setState] = useState({ loading: false, data: null, error: null })

  async function verify(raw) {
    let credential
    try { credential = JSON.parse(raw) } catch {
      setState({ loading: false, data: null, error: 'That is not valid JSON.' })
      return
    }
    setState({ loading: true, data: null, error: null })
    try {
      const data = await api('/api/public/credentials/verify', { method: 'POST', body: { credential } })
      setState({ loading: false, data: { ...data, credential }, error: null })
    } catch (e) { setState({ loading: false, data: null, error: e.message }) }
  }

  useEffect(() => {
    if (passed) verify(JSON.stringify(passed))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hash) return
    setState({ loading: true, data: null, error: null })
    api(`/api/public/credentials/${encodeURIComponent(hash)}`)
      .then(data => setState({ loading: false, data: { ...data, byHash: true }, error: null }))
      .catch(e => setState({ loading: false, data: null, error: e.message }))
  }, [hash])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const raw = await file.text()
    setText(raw)
    verify(raw)
  }

  const d = state.data
  return (
    <div>
      {!hash && (
        <>
          <p className="text-gray-400 text-sm mb-4">
            Paste the credential JSON the holder gave you, or upload the file. BlockID checks the issuer's signature, that the exact
            document was anchored on-chain, that it is not revoked and that it is inside its validity period.
          </p>
          <textarea className="input font-mono text-xs mb-3" rows={8} placeholder='{"@context": ["https://www.w3.org/ns/credentials/v2", …], …}'
            value={text} onChange={e => setText(e.target.value)} />
          <div className="flex gap-2 mb-8">
            <button className="btn-primary" onClick={() => verify(text)} disabled={!text.trim()}>Verify credential</button>
            <label className="btn-secondary cursor-pointer">Upload JSON
              <input type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
            </label>
          </div>
        </>
      )}

      {state.loading && <div className="text-gray-400">Checking…</div>}
      {state.error && <div className="card text-red-400">{state.error}</div>}

      {d && (
        <div className="space-y-6">
          <ResultCard d={d} />
          {d.checks && (
            <div className="card">
              <h2 className="text-base font-semibold text-white mb-4">Checks</h2>
              <ul className="space-y-2">
                {d.checks.map(c => (
                  <li key={c.id} className="flex gap-3 text-sm">
                    <span className={c.ok ? 'text-green-400' : 'text-red-400'}>{c.ok ? '✓' : '✗'}</span>
                    <div>
                      <div className="text-gray-200">{c.label}</div>
                      {c.detail && <div className="text-xs text-gray-500 font-mono break-all">{c.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <History history={d.history || []} />
        </div>
      )}
    </div>
  )
}

function ResultCard({ d }) {
  const [label, badge, border] = STATUS[d.status] || STATUS.invalid
  const subject = d.credential?.credentialSubject
  const claims = subject ? Object.entries(subject).filter(([k]) => k !== 'id') : []
  return (
    <div className={`card border-l-4 ${border}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs text-gray-500 uppercase">Verifiable Credential (W3C VC 2.0)</div>
          <div className="text-xl font-bold text-white mt-1">{d.credentialType || 'Credential status'}</div>
        </div>
        <span className={`badge ${badge} text-sm`}>{label}</span>
      </div>
      <dl className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
        {d.issuer && <Field label="Issuer DID" value={<span className="font-mono text-xs text-brand-300 break-all">{d.issuer}</span>} />}
        {d.subject && <Field label="Holder DID" value={<span className="font-mono text-xs text-brand-300 break-all">{d.subject}</span>} />}
        {d.credentialHash && <Field label="Credential hash (anchored on-chain)" value={<span className="font-mono text-xs break-all">{d.credentialHash}</span>} />}
        {(d.onChain?.anchoredAt || d.anchoredAt) && <Field label="Anchored" value={formatTs(d.onChain?.anchoredAt || d.anchoredAt)} />}
        {(d.onChain?.revokedAt || d.revokedAt) && (
          <Field label="Revoked" value={`${formatTs(d.onChain?.revokedAt || d.revokedAt)} by ${shortenAddress(d.onChain?.revokedBy || d.revokedBy)}`} />
        )}
        {d.credential?.validUntil && <Field label="Valid until" value={new Date(d.credential.validUntil).toLocaleString()} />}
        {d.issuerDidActive === false && <Field label="Note" value={<span className="text-yellow-400">The issuer's DID has since been revoked.</span>} />}
      </dl>
      {claims.length > 0 && (
        <div className="mt-4 bg-gray-950 rounded p-3 text-sm space-y-1">
          {claims.map(([k, v]) => (
            <div key={k}><span className="text-gray-500">{k}:</span> <span className="text-gray-200">{String(v)}</span></div>
          ))}
          <div className="text-xs text-gray-600 pt-1">Claims come from the document you supplied; nothing about them is stored on-chain.</div>
        </div>
      )}
      {d.byHash && <p className="text-xs text-gray-500 mt-4">Status by hash only. To check the issuer's signature and the claims, verify the full credential JSON.</p>}
    </div>
  )
}

function History({ history }) {
  return (
    <div className="card">
      <h2 className="text-base font-semibold text-white mb-4">History</h2>
      {history.length === 0 ? (
        <p className="text-gray-500 text-sm">No on-chain history for this credential yet (or the indexer has not caught up).</p>
      ) : (
        <ol className="space-y-3">
          {history.map(h => (
            <li key={`${h.txHash}-${h.action}`} className="border-l-2 border-gray-700 pl-3">
              <div className="text-sm text-white">
                {h.action === 'VC_ANCHORED' ? 'issued and anchored' : 'revoked'}
                {!h.confirmed && <span className="badge bg-gray-800 text-gray-400 ml-2">unconfirmed</span>}
              </div>
              <div className="text-xs text-gray-500">{formatTs(h.timestamp)} · block #{h.blockNumber} · by {shortenAddress(h.actor)}</div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Field({ label, value }) {
  return (
    <div>
      <dt className="text-gray-500 text-xs">{label}</dt>
      <dd className="text-gray-200">{value}</dd>
    </div>
  )
}
