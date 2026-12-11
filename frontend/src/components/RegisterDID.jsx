import React, { useState } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { getContract } from '../utils/contracts'
import TxStatus from './TxStatus'

/**
 * Registers a DID for the account picked in MetaMask, from the login page, so a new user
 * can get one before signing in. MetaMask is asked twice: a free signature that reveals the
 * wallet's public key, then the registerIdentity transaction (through PlatformCore, so it
 * lands in the audit trail).
 */
export default function RegisterDID({ onDone }) {
  const { signer } = useWallet()
  const { refresh } = useRole()
  const [endpoint, setEndpoint] = useState('')
  const [tx, setTx] = useState({ status: null, error: null, hash: null })
  const busy = tx.status === 'pending'

  async function register(e) {
    e.preventDefault()
    setTx({ status: 'pending', error: null, hash: null })
    try {
      const msg = 'BlockID: share my public key for my DID document'
      const sig = await signer.signMessage(msg)
      const publicKey = ethers.SigningKey.recoverPublicKey(ethers.hashMessage(msg), sig)
      const core = getContract('PlatformCore', signer)
      const sent = await core.registerIdentity(publicKey, endpoint)
      await sent.wait()
      setTx({ status: 'success', error: null, hash: sent.hash })
      await refresh()
      onDone?.()
    } catch (err) {
      setTx({ status: null, error: err.code === 'ACTION_REJECTED' ? 'You rejected the request in MetaMask. Nothing was registered.' : (err.reason || err.shortMessage || err.message), hash: null })
    }
  }

  return (
    <form onSubmit={register} className="space-y-3">
      <div>
        <label className="text-xs text-gray-400 mb-1 block">Service endpoint (optional)</label>
        <input className="input" placeholder="https://example.com/did" value={endpoint} disabled={busy}
          onChange={e => setEndpoint(e.target.value)} />
      </div>
      <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-50">
        {busy ? 'Confirm in MetaMask…' : 'Register my DID'}
      </button>
      <p className="text-xs text-gray-500">
        MetaMask asks for a signature (free, shares your public key) and then one transaction.
      </p>
      <TxStatus {...tx} txHash={tx.hash} />
    </form>
  )
}
