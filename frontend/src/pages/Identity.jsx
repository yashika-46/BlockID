import React, { useState } from 'react'
import { useWallet } from '../context/WalletContext'
import { getContract, formatTs } from '../utils/contracts'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'

export default function Identity() {
  const { signer } = useWallet()
  const [form, setForm] = useState({ publicKey: '', endpoint: '' })
  const [txStatus, setTxStatus] = useState({ status: null, error: null, hash: null })
  const [lookup, setLookup] = useState({ address: '', doc: null, loading: false })

  async function handleRegister(e) {
    e.preventDefault()
    setTxStatus({ status: 'pending', error: null, hash: null })
    try {
      // Self-registration goes through PlatformCore so it lands in the audit trail.
      const core = getContract('PlatformCore', signer)
      const tx = await core.registerIdentity(form.publicKey || '0xpubkey', form.endpoint || '')
      await tx.wait()
      setTxStatus({ status: 'success', error: null, hash: tx.hash })
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  async function handleLookup(e) {
    e.preventDefault()
    setLookup(l => ({ ...l, loading: true, doc: null }))
    try {
      const did = getContract('DIDRegistry', signer)
      const doc = await did.getDIDDocument(lookup.address)
      setLookup(l => ({ ...l, doc, loading: false }))
    } catch {
      setLookup(l => ({ ...l, doc: null, loading: false }))
    }
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">Identity Management</h1>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="card">
          <h2 className="text-base font-semibold text-white mb-4">Register Your DID</h2>
          <p className="text-gray-400 text-sm mb-4">Register a Decentralized Identifier for your connected wallet address.</p>
          <form onSubmit={handleRegister} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Public Key (hex)</label>
              <input className="input" placeholder="0xabc123..." value={form.publicKey}
                onChange={e => setForm(f => ({ ...f, publicKey: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Service Endpoint (optional)</label>
              <input className="input" placeholder="https://example.com/did" value={form.endpoint}
                onChange={e => setForm(f => ({ ...f, endpoint: e.target.value }))} />
            </div>
            <button type="submit" className="btn-primary w-full">Register DID</button>
          </form>
          <TxStatus {...txStatus} txHash={txStatus.hash} />
        </div>

        <div className="card">
          <h2 className="text-base font-semibold text-white mb-4">Resolve DID</h2>
          <p className="text-gray-400 text-sm mb-4">Look up the DID document for any Ethereum address.</p>
          <form onSubmit={handleLookup} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Ethereum Address</label>
              <input className="input" placeholder="0x..." value={lookup.address}
                onChange={e => setLookup(l => ({ ...l, address: e.target.value }))} />
            </div>
            <button type="submit" className="btn-secondary w-full" disabled={lookup.loading}>
              {lookup.loading ? 'Looking up…' : 'Resolve'}
            </button>
          </form>
          {lookup.doc && lookup.doc.did && (
            <div className="mt-4 space-y-2 text-sm">
              <div><span className="text-gray-400">DID:</span> <span className="font-mono text-xs text-brand-300 break-all">{lookup.doc.did}</span></div>
              <div><span className="text-gray-400">Status:</span> <span className={lookup.doc.active ? 'text-green-400' : 'text-red-400'}>{lookup.doc.active ? 'Active' : 'Revoked'}</span></div>
              <div><span className="text-gray-400">Created:</span> {formatTs(lookup.doc.createdAt)}</div>
            </div>
          )}
        </div>
      </div>
    </Layout>
  )
}
