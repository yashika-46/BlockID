import React, { useState } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { getContract, formatTs, ROLE } from '../utils/contracts'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'

export default function Identity() {
  const { signer } = useWallet()
  const { hasDID, role, refresh } = useRole()
  const [form, setForm] = useState({ publicKey: '', endpoint: '' })
  const [update, setUpdate] = useState({ publicKey: '', endpoint: '' })
  const [updateTx, setUpdateTx] = useState({})
  const [revokeTx, setRevokeTx] = useState({})
  const [txStatus, setTxStatus] = useState({ status: null, error: null, hash: null })
  const [lookup, setLookup] = useState({ address: '', doc: null, loading: false })

  // The wallet's real secp256k1 public key, recovered from a signature (no gas).
  async function deriveKey(setter) {
    try {
      const msg = 'BlockID: share my public key for my DID document'
      const sig = await signer.signMessage(msg)
      const key = ethers.SigningKey.recoverPublicKey(ethers.hashMessage(msg), sig)
      setter(f => ({ ...f, publicKey: key }))
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  async function handleRegister(e) {
    e.preventDefault()
    setTxStatus({ status: 'pending', error: null, hash: null })
    try {
      // Self-registration goes through PlatformCore so it lands in the audit trail.
      const core = getContract('PlatformCore', signer)
      const tx = await core.registerIdentity(form.publicKey, form.endpoint || '')
      await tx.wait()
      setTxStatus({ status: 'success', error: null, hash: tx.hash })
      refresh()
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  async function handleUpdate(e) {
    e.preventDefault()
    setUpdateTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.updateIdentity(update.publicKey, update.endpoint)
      await tx.wait()
      setUpdateTx({ status: 'success', hash: tx.hash })
      refresh()
    } catch (e) {
      setUpdateTx({ status: null, error: e.reason || e.message })
    }
  }

  async function handleRevoke() {
    if (!window.confirm('Revoking your DID is permanent and switches off your role. Continue?')) return
    setRevokeTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.revokeIdentity()
      await tx.wait()
      setRevokeTx({ status: 'success', hash: tx.hash })
      refresh()
    } catch (e) {
      setRevokeTx({ status: null, error: e.reason || e.message })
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
        {!hasDID && <div className="card">
          <h2 className="text-base font-semibold text-white mb-4">Register Your DID</h2>
          <p className="text-gray-400 text-sm mb-4">Register a Decentralized Identifier for your connected wallet address.</p>
          <form onSubmit={handleRegister} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Public Key (hex)</label>
              <div className="flex gap-2">
                <input className="input" placeholder="0x04…" value={form.publicKey} required
                  onChange={e => setForm(f => ({ ...f, publicKey: e.target.value }))} />
                <button type="button" className="btn-secondary text-xs whitespace-nowrap" onClick={() => deriveKey(setForm)}>
                  From wallet
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Service Endpoint (optional)</label>
              <input className="input" placeholder="https://example.com/did" value={form.endpoint}
                onChange={e => setForm(f => ({ ...f, endpoint: e.target.value }))} />
            </div>
            <button type="submit" className="btn-primary w-full">Register DID</button>
          </form>
          <TxStatus {...txStatus} txHash={txStatus.hash} />
        </div>}

        {hasDID && (
          <div className="card">
            <h2 className="text-base font-semibold text-white mb-4">Update Your DID</h2>
            <form onSubmit={handleUpdate} className="space-y-3">
              <input className="input" placeholder="New public key (hex)" value={update.publicKey} required
                onChange={e => setUpdate(u => ({ ...u, publicKey: e.target.value }))} />
              <input className="input" placeholder="Service endpoint (optional)" value={update.endpoint}
                onChange={e => setUpdate(u => ({ ...u, endpoint: e.target.value }))} />
              <button type="submit" className="btn-secondary w-full">Update DID</button>
            </form>
            <TxStatus {...updateTx} txHash={updateTx.hash} />
            {role !== ROLE.ADMIN && (
              <div className="mt-6 border-t border-gray-800 pt-4">
                <p className="text-gray-400 text-xs mb-3">Revoking is permanent. Your role stops counting at once.</p>
                <button onClick={handleRevoke} className="btn-danger w-full">Revoke My DID</button>
                <TxStatus {...revokeTx} txHash={revokeTx.hash} />
              </div>
            )}
          </div>
        )}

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
