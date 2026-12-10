import React, { useState, useEffect } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { getContract, ROLE, ROLE_NAME, ROLE_BADGE } from '../utils/contracts'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'

const ALL_ROLES = [
  { value: ROLE.MANAGER, label: 'MANAGER' },
  { value: ROLE.AUDITOR, label: 'AUDITOR' },
  { value: ROLE.USER, label: 'USER' },
]

export default function AccessControl() {
  const { signer } = useWallet()
  const { role } = useRole()
  const isAdmin = role === ROLE.ADMIN
  // Permission matrix: the admin manages Manager, Auditor and User; a manager only User.
  const ROLES = isAdmin ? ALL_ROLES : ALL_ROLES.filter(r => r.value === ROLE.USER)
  const [paused, setPaused] = useState(null)
  const [pauseTx, setPauseTx] = useState({})

  async function loadPaused() {
    try { setPaused(await getContract('PlatformCore', signer).paused()) } catch {}
  }
  useEffect(() => { if (signer) loadPaused() }, [signer])

  async function togglePause() {
    setPauseTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = paused ? await core.unpause() : await core.pause()
      await tx.wait()
      setPauseTx({ status: 'success', hash: tx.hash })
      loadPaused()
    } catch (e) {
      setPauseTx({ status: null, error: e.reason || e.message })
    }
  }
  const [assign, setAssign] = useState({ address: '', role: ROLE.USER })
  const [revoke, setRevoke] = useState({ address: '' })
  const [check, setCheck] = useState({ address: '', roleValue: null })
  const [assignTx, setAssignTx] = useState({})
  const [revokeTx, setRevokeTx] = useState({})
  const [onboard, setOnboard] = useState({ address: '', role: ROLE.USER, publicKey: '', endpoint: '' })
  const [onboardTx, setOnboardTx] = useState({})

  async function handleAssign(e) {
    e.preventDefault()
    setAssignTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.assignRole(assign.address, assign.role)
      await tx.wait()
      setAssignTx({ status: 'success', hash: tx.hash })
    } catch (e) {
      setAssignTx({ status: null, error: e.reason || e.message })
    }
  }

  async function handleRevoke(e) {
    e.preventDefault()
    setRevokeTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.revokeRole(revoke.address)
      await tx.wait()
      setRevokeTx({ status: 'success', hash: tx.hash })
    } catch (e) {
      setRevokeTx({ status: null, error: e.reason || e.message })
    }
  }

  async function handleOnboard(e) {
    e.preventDefault()
    if (!ethers.isAddress(onboard.address)) {
      setOnboardTx({ status: null, error: 'Please enter a valid Ethereum address' })
      return
    }
    setOnboardTx({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const pubKey = onboard.publicKey || `0x${onboard.address.slice(2).padStart(128, '0')}`
      const tx = await core.onboardUser(onboard.address, onboard.role, pubKey, onboard.endpoint)
      await tx.wait()
      setOnboardTx({ status: 'success', hash: tx.hash })
    } catch (e) {
      setOnboardTx({ status: null, error: e.reason || e.message })
    }
  }

  async function handleCheckRole(e) {
    e.preventDefault()
    try {
      const rbac = getContract('RBACManager', signer)
      const r = await rbac.getRole(check.address)
      setCheck(c => ({ ...c, roleValue: Number(r) }))
    } catch {}
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">Access Control</h1>

      {isAdmin && (
        <div className="card mb-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-semibold text-white">Platform {paused ? 'paused' : 'running'}</h2>
              <p className="text-gray-400 text-sm">Pausing stops onboarding, role grants, minting and transfers. While paused, only the Admin can revoke roles, tokens and credentials, so a compromised key can be cleaned up before unpausing. Key recovery and the admin handover keep working.</p>
            </div>
            <button onClick={togglePause} className={paused ? 'btn-primary shrink-0' : 'btn-danger shrink-0'} disabled={paused === null}>
              {paused ? 'Unpause' : 'Pause'}
            </button>
          </div>
          <TxStatus status={pauseTx.status} error={pauseTx.error} txHash={pauseTx.hash} />
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6 mb-6">
        <div className="card">
          <h2 className="font-semibold text-white mb-4">Assign Role</h2>
          <form onSubmit={handleAssign} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Ethereum Address</label>
              <input className="input" placeholder="0x..." value={assign.address}
                onChange={e => setAssign(a => ({ ...a, address: e.target.value }))} required />
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Role</label>
              <select className="input" value={assign.role}
                onChange={e => setAssign(a => ({ ...a, role: Number(e.target.value) }))}>
                {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
            <button type="submit" className="btn-primary w-full">Assign Role</button>
          </form>
          <TxStatus status={assignTx.status} error={assignTx.error} txHash={assignTx.hash} />
        </div>

        <div className="card">
          <h2 className="font-semibold text-white mb-4">Revoke Role</h2>
          <form onSubmit={handleRevoke} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Ethereum Address</label>
              <input className="input" placeholder="0x..." value={revoke.address}
                onChange={e => setRevoke({ address: e.target.value })} required />
            </div>
            <button type="submit" className="btn-danger w-full">Revoke Role</button>
          </form>
          <TxStatus status={revokeTx.status} error={revokeTx.error} txHash={revokeTx.hash} />
        </div>
      </div>

      <div className="card mb-6">
        <h2 className="font-semibold text-white mb-2">Add New User</h2>
        <p className="text-gray-400 text-sm mb-4">
          One transaction registers a DID for the address (if it has none) and assigns its role, with one audit entry for each.
        </p>
        <form onSubmit={handleOnboard} className="grid md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Ethereum Address</label>
            <input className="input" placeholder="0x..." value={onboard.address}
              onChange={e => setOnboard(o => ({ ...o, address: e.target.value }))} required />
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Role</label>
            <select className="input" value={onboard.role}
              onChange={e => setOnboard(o => ({ ...o, role: Number(e.target.value) }))}>
              {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Public Key (optional)</label>
            <input className="input" placeholder="Leave blank to derive from address" value={onboard.publicKey}
              onChange={e => setOnboard(o => ({ ...o, publicKey: e.target.value }))} />
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Service Endpoint (optional)</label>
            <input className="input" placeholder="https://example.com/user" value={onboard.endpoint}
              onChange={e => setOnboard(o => ({ ...o, endpoint: e.target.value }))} />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className="btn-primary w-full">Add User</button>
          </div>
        </form>
        <TxStatus status={onboardTx.status} error={onboardTx.error} txHash={onboardTx.hash} />
      </div>

      <div className="card max-w-md">
        <h2 className="font-semibold text-white mb-4">Check Role</h2>
        <form onSubmit={handleCheckRole} className="flex gap-2">
          <input className="input" placeholder="0x address..." value={check.address}
            onChange={e => setCheck(c => ({ ...c, address: e.target.value, roleValue: null }))} />
          <button type="submit" className="btn-secondary shrink-0">Check</button>
        </form>
        {check.roleValue !== null && (
          <div className="mt-3 flex items-center gap-2">
            <span className="text-gray-400 text-sm">Role:</span>
            <span className={ROLE_BADGE[check.roleValue]}>{ROLE_NAME[check.roleValue]}</span>
          </div>
        )}
      </div>
    </Layout>
  )
}
