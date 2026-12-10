import React, { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { api } from '../utils/api'
import { useWallet } from '../context/WalletContext'
import Navbar from '../components/Navbar'
import { shortenAddress, formatTs } from '../utils/contracts'
import CredentialVerifier from '../components/CredentialVerifier'

const METADATA_LABEL = {
  verified: ['Metadata matches the on-chain hash', 'text-green-400'],
  tampered: ['Metadata does NOT match the on-chain hash', 'text-red-400'],
  unavailable: ['Metadata not available', 'text-gray-400'],
}

/**
 * Public verifier: anyone can check a token or a W3C Verifiable Credential, with no wallet
 * and no login. mode="vc" shows the credential checker (/verify/vc, /verify/vc/:hash).
 */
export default function Verify({ mode = 'token' }) {
  const { tokenId } = useParams()
  const navigate = useNavigate()
  const { account } = useWallet()
  const [input, setInput] = useState(tokenId || '')
  const [state, setState] = useState({ loading: false, data: null, error: null })

  useEffect(() => {
    if (mode !== 'token' || tokenId === undefined) return
    setInput(tokenId)
    setState({ loading: true, data: null, error: null })
    api(`/api/public/tokens/${encodeURIComponent(tokenId)}`)
      .then(data => setState({ loading: false, data, error: null }))
      .catch(e => setState({ loading: false, data: null, error: e.message }))
  }, [tokenId, mode])

  const submit = (e) => {
    e.preventDefault()
    if (input.trim()) navigate(`/verify/${input.trim()}`)
  }

  const d = state.data
  return (
    <div className="min-h-screen bg-gray-950">
      {account ? <Navbar /> : (
        <div className="max-w-3xl mx-auto px-4 pt-6"><Link to="/" className="font-bold text-lg text-brand-400">🔐 BlockID</Link></div>
      )}
      <main className="max-w-3xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold text-white mb-2">Verify a credential or asset</h1>
        <div className="flex gap-1 mb-6 border-b border-gray-800">
          {[['token', '/verify', 'Token ID'], ['vc', '/verify/vc', 'Verifiable Credential (JSON)']].map(([m, to, label]) => (
            <Link key={m} to={to} className={`px-3 py-2 text-sm -mb-px border-b-2 ${
              mode === m ? 'border-brand-500 text-white' : 'border-transparent text-gray-400 hover:text-white'}`}>{label}</Link>
          ))}
        </div>
        {mode === 'vc' ? <CredentialVerifier /> : (<>
        <p className="text-gray-400 text-sm mb-6">Enter a token ID to see who holds it, whether it is still valid, and its full history. No login needed.</p>
        <form onSubmit={submit} className="flex gap-2 mb-8">
          <input className="input" inputMode="numeric" placeholder="Token ID, for example 0" value={input}
            onChange={e => setInput(e.target.value)} />
          <button className="btn-primary" type="submit">Verify</button>
        </form>

        {state.loading && <div className="text-gray-400">Checking…</div>}
        {state.error && <div className="card text-red-400">{state.error}</div>}

        {d && (
          <div className="space-y-6">
            <div className={`card border-l-4 ${d.revoked ? 'border-red-600' : 'border-green-600'}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-gray-500 uppercase">{d.tokenType === 'CREDENTIAL' ? 'Credential (soulbound)' : 'Asset'} · #{d.tokenId}</div>
                  <div className="text-xl font-bold text-white mt-1">{d.metadata?.name || `Token #${d.tokenId}`}</div>
                  {d.metadata?.description && <div className="text-gray-400 text-sm mt-1">{d.metadata.description}</div>}
                </div>
                <span className={`badge ${d.revoked ? 'bg-red-900 text-red-200' : 'bg-green-900 text-green-200'} text-sm`}>
                  {d.revoked ? 'REVOKED' : 'VALID'}
                </span>
              </div>
              <dl className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <Field label="Holder DID" value={<span className="font-mono text-xs text-brand-300 break-all">{d.ownerDID || 'none (holder has no active DID)'}</span>} />
                <Field label="Holder address" value={<span className="font-mono text-xs">{d.owner}</span>} />
                <Field label="Issued" value={`${formatTs(d.mintedAt)} by ${shortenAddress(d.mintedBy)}`} />
                <Field label="Metadata" value={<span className={METADATA_LABEL[d.metadataStatus][1]}>{METADATA_LABEL[d.metadataStatus][0]}</span>} />
                <Field label="IPFS CID" value={<span className="font-mono text-xs break-all">{d.cid}</span>} />
                {d.pendingTransferTo && <Field label="Pending transfer to" value={<span className="font-mono text-xs">{d.pendingTransferTo}</span>} />}
              </dl>
            </div>

            <div className="card">
              <h2 className="text-base font-semibold text-white mb-4">History</h2>
              {d.history.length === 0 ? (
                <p className="text-gray-500 text-sm">The indexer has not caught up with this token yet.</p>
              ) : (
                <ol className="space-y-3">
                  {d.history.map(h => (
                    <li key={`${h.txHash}-${h.action}`} className="border-l-2 border-gray-700 pl-3">
                      <div className="text-sm text-white">
                        {h.action.replaceAll('_', ' ').toLowerCase()}
                        {!h.confirmed && <span className="badge bg-gray-800 text-gray-400 ml-2">unconfirmed</span>}
                      </div>
                      <div className="text-xs text-gray-500">
                        {formatTs(h.timestamp)} · block #{h.blockNumber} · by {shortenAddress(h.actor)}
                        {h.subject && ` → ${shortenAddress(h.subject)}`}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
        </>)}
      </main>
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
