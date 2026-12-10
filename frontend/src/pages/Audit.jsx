import React, { useState, useEffect } from 'react'
import { useWallet } from '../context/WalletContext'
import { getContract, getAddresses, AUDIT_ACTION, shortenAddress, formatTs } from '../utils/contracts'
import Layout from '../components/Layout'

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

export default function Audit() {
  const { signer } = useWallet()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterText, setFilterText] = useState('')

  useEffect(() => {
    if (!signer) return
    async function load() {
      setLoading(true)
      try {
        const core = getContract('PlatformCore', signer)
        const f = core.filters.AuditEntry()
        // Start at the deploy block: public RPCs (Sepolia) reject a 0-to-latest range.
        const fromBlock = getAddresses()?.deployBlock ?? 0
        const events = await core.queryFilter(f, fromBlock, 'latest')
        const parsed = events.map(e => ({
          entryId: Number(e.args.entryId),
          action: Number(e.args.action),
          actor: e.args.actor,
          subject: e.args.subject,
          tokenId: e.args.tokenId,
          did: e.args.did,
          details: e.args.details,
          timestamp: Number(e.args.timestamp),
          txHash: e.transactionHash,
          block: e.blockNumber,
        })).reverse()
        setEntries(parsed)
      } catch {}
      setLoading(false)
    }
    load()
  }, [signer])

  const filtered = filterText
    ? entries.filter(e =>
        AUDIT_ACTION[e.action]?.toLowerCase().includes(filterText.toLowerCase()) ||
        e.did?.toLowerCase().includes(filterText.toLowerCase()) ||
        e.actor?.toLowerCase().includes(filterText.toLowerCase()) ||
        e.details?.toLowerCase().includes(filterText.toLowerCase())
      )
    : entries

  return (
    <Layout>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">Audit Trail</h1>
        <span className="text-gray-400 text-sm">{entries.length} events</span>
      </div>

      <div className="mb-4">
        <input className="input max-w-sm" placeholder="Filter by action, DID, address…"
          value={filterText} onChange={e => setFilterText(e.target.value)} />
      </div>

      {loading ? (
        <div className="text-gray-400">Loading audit trail…</div>
      ) : filtered.length === 0 ? (
        <div className="card text-center py-12 text-gray-500">No audit entries yet. Interact with the platform to generate events.</div>
      ) : (
        <div className="space-y-3">
          {filtered.map(e => (
            <div key={e.entryId} className={`card border-l-4 ${ACTION_COLOR[e.action] || 'border-gray-700'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="text-xl">{ACTION_ICON[e.action]}</span>
                  <div>
                    <div className="font-semibold text-white text-sm">{AUDIT_ACTION[e.action] || `Action ${e.action}`}</div>
                    {e.did && <div className="font-mono text-xs text-brand-400 break-all mt-0.5">{e.did}</div>}
                    {e.details && <div className="text-xs text-gray-400 mt-0.5">{e.details}</div>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs text-gray-400">{formatTs(e.timestamp)}</div>
                  <div className="text-xs text-gray-600 mt-1">Block #{e.block}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500 border-t border-gray-800 pt-3">
                <span>Actor: <span className="font-mono text-gray-300">{shortenAddress(e.actor)}</span></span>
                {e.subject !== '0x0000000000000000000000000000000000000000' && (
                  <span>Subject: <span className="font-mono text-gray-300">{shortenAddress(e.subject)}</span></span>
                )}
                {e.tokenId !== MAX_UINT256 && (
                  <span>Token: <span className="text-gray-300">#{Number(e.tokenId)}</span></span>
                )}
                <span className="font-mono text-gray-700">Tx: {e.txHash?.slice(0, 16)}…</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Layout>
  )
}
