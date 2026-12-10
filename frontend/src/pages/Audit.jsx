import React, { useState, useEffect, useCallback } from 'react'
import { useWallet } from '../context/WalletContext'
import { useAuth } from '../context/AuthContext'
import { getContract, getAddresses, AUDIT_ACTION, shortenAddress, formatTs } from '../utils/contracts'
import { api, ApiError } from '../utils/api'
import Layout from '../components/Layout'
import SignInPrompt from '../components/SignInPrompt'

// Indexed by PlatformCore.AuditAction (see AUDIT_ACTION in utils/contracts.js).
const ACTION_ICON = [
  '🪪', '✏️', '❌', '🔑', '👥', '🙋', '♻️',
  '🛡️', '🚫', '↪️',
  '⏳', '↩️', '👑',
  '🎓', '🖼️',
  '📨', '✖️', '🔄', '⛔',
  '⏸️', '▶️'
]
const ACTION_COLOR = [
  'border-brand-700', 'border-blue-700', 'border-red-700', 'border-cyan-700', 'border-cyan-700', 'border-cyan-700', 'border-cyan-700',
  'border-green-700', 'border-orange-700', 'border-green-700',
  'border-yellow-700', 'border-yellow-700', 'border-yellow-700',
  'border-purple-700', 'border-purple-700',
  'border-indigo-700', 'border-indigo-700', 'border-indigo-700', 'border-red-900',
  'border-red-700', 'border-green-700'
]

const MAX_UINT256 = BigInt('115792089237316195423570985008687907853269984665640564039457584007913129639935')

const PAGE = 50

/** Reads AuditEntry straight from the chain: the fallback when the backend is down. */
async function loadFromChain(signer) {
  const core = getContract('PlatformCore', signer)
  const fromBlock = getAddresses()?.deployBlock ?? 0
  const events = await core.queryFilter(core.filters.AuditEntry(), fromBlock, 'latest')
  return events.map(e => ({
    entryId: Number(e.args.entryId),
    action: Number(e.args.action),
    actor: e.args.actor,
    subject: e.args.subject,
    tokenId: e.args.tokenId === MAX_UINT256 ? null : e.args.tokenId.toString(),
    did: e.args.did,
    details: e.args.details,
    timestamp: Number(e.args.timestamp),
    txHash: e.transactionHash,
    blockNumber: e.blockNumber,
    confirmed: null,
  })).reverse()
}

export default function Audit() {
  const { signer } = useWallet()
  const { signedIn, backendDown } = useAuth()
  const [filters, setFilters] = useState({ action: '', address: '', tokenId: '', q: '' })
  const [applied, setApplied] = useState(filters)
  const [page, setPage] = useState(0)
  const [result, setResult] = useState({ entries: [], total: 0, indexer: null, source: null })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const query = useCallback(() => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(applied)) if (v) p.set(k, v)
    return p
  }, [applied])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (signedIn) {
        const p = query()
        p.set('limit', PAGE)
        p.set('offset', page * PAGE)
        const data = await api(`/api/audit?${p}`)
        setResult({ ...data, source: 'indexer' })
      } else if (backendDown && signer) {
        const entries = await loadFromChain(signer)
        setResult({ entries, total: entries.length, indexer: null, source: 'chain' })
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && signer) {
        const entries = await loadFromChain(signer).catch(() => [])
        setResult({ entries, total: entries.length, indexer: null, source: 'chain' })
      } else {
        setError(e.message)
      }
    }
    setLoading(false)
  }, [signedIn, backendDown, signer, query, page])

  useEffect(() => { load() }, [load])

  // Live view: refresh every 5 seconds while the page is open.
  useEffect(() => {
    if (!signedIn) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [signedIn, load])

  if (!signedIn && !backendDown) {
    return <Layout><h1 className="text-2xl font-bold text-white mb-6">Audit Trail</h1><SignInPrompt what="the audit dashboard" /></Layout>
  }

  const { entries, total, indexer, source } = result
  // Without the backend, filter the chain copy in the browser.
  const shown = source === 'chain' && applied.q
    ? entries.filter(e => [AUDIT_ACTION[e.action], e.did, e.actor, e.details].some(x => x?.toLowerCase().includes(applied.q.toLowerCase())))
    : entries

  const submit = (e) => { e.preventDefault(); setPage(0); setApplied(filters) }

  return (
    <Layout>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-white">Audit Trail</h1>
        <div className="flex items-center gap-3 text-sm text-gray-400">
          <span>{total} events</span>
          {source === 'indexer' && (
            <a className="btn-secondary text-sm py-1" href={`/api/audit/export.csv?${query()}`}>Export CSV</a>
          )}
        </div>
      </div>

      {source === 'indexer' && indexer && (
        <p className="text-xs text-gray-500 mb-4">
          From the indexer: final up to block #{indexer.confirmedBlock}, chain head #{indexer.headBlock}.
          Events less than {indexer.confirmations} blocks deep are marked unconfirmed.
        </p>
      )}
      {source === 'chain' && (
        <p className="text-xs text-yellow-500 mb-4">
          Backend not running: reading events straight from the chain. Start it with <code>npm run backend</code> for filters, export and history.
        </p>
      )}

      <form onSubmit={submit} className="grid md:grid-cols-5 gap-2 mb-4">
        <select className="input" value={filters.action} disabled={source === 'chain'}
          onChange={e => setFilters(f => ({ ...f, action: e.target.value }))}>
          <option value="">All actions</option>
          {AUDIT_ACTION.map((a, i) => <option key={a} value={i}>{a}</option>)}
        </select>
        <input className="input" placeholder="Address (actor or subject)" value={filters.address} disabled={source === 'chain'}
          onChange={e => setFilters(f => ({ ...f, address: e.target.value.trim() }))} />
        <input className="input" placeholder="Token ID" value={filters.tokenId} disabled={source === 'chain'}
          onChange={e => setFilters(f => ({ ...f, tokenId: e.target.value.trim() }))} />
        <input className="input" placeholder="Text in DID or details" value={filters.q}
          onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} />
        <button className="btn-primary" type="submit">Filter</button>
      </form>

      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}

      {loading && entries.length === 0 ? (
        <div className="text-gray-400">Loading audit trail…</div>
      ) : shown.length === 0 ? (
        <div className="card text-center py-12 text-gray-500">No audit entries match.</div>
      ) : (
        <div className="space-y-3">
          {shown.map(e => (
            <div key={`${e.txHash}-${e.entryId}`} className={`card border-l-4 ${ACTION_COLOR[e.action] || 'border-gray-700'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="text-xl">{ACTION_ICON[e.action]}</span>
                  <div>
                    <div className="font-semibold text-white text-sm">
                      {AUDIT_ACTION[e.action] || `Action ${e.action}`}
                      {e.confirmed === false && <span className="badge bg-gray-800 text-gray-400 ml-2">unconfirmed</span>}
                    </div>
                    {e.did && <div className="font-mono text-xs text-brand-400 break-all mt-0.5">{e.did}</div>}
                    {e.details && <div className="text-xs text-gray-400 mt-0.5 break-all">{e.details}</div>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs text-gray-400">{formatTs(e.timestamp)}</div>
                  <div className="text-xs text-gray-600 mt-1">Block #{e.blockNumber}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500 border-t border-gray-800 pt-3">
                <span>Actor: <span className="font-mono text-gray-300">{shortenAddress(e.actor)}</span></span>
                {e.subject !== '0x0000000000000000000000000000000000000000' && (
                  <span>Subject: <span className="font-mono text-gray-300">{shortenAddress(e.subject)}</span></span>
                )}
                {e.tokenId !== null && (
                  <a href={`/verify/${e.tokenId}`} className="text-brand-400 hover:underline">Token #{e.tokenId}</a>
                )}
                <span className="font-mono text-gray-700">Tx: {e.txHash?.slice(0, 16)}…</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {source === 'indexer' && total > PAGE && (
        <div className="flex justify-center gap-3 mt-6">
          <button className="btn-secondary" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Newer</button>
          <span className="text-gray-400 text-sm self-center">Page {page + 1} of {Math.ceil(total / PAGE)}</span>
          <button className="btn-secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(p => p + 1)}>Older</button>
        </div>
      )}
    </Layout>
  )
}
