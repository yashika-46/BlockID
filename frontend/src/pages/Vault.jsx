import React, { useState, useEffect, useCallback } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE, shortenAddress } from '../utils/contracts'
import { api } from '../utils/api'
import Layout from '../components/Layout'
import SignInPrompt from '../components/SignInPrompt'

const EMPTY_FORM = { subject: '', label: 'HR record', fullName: '', employeeId: '', department: '', notes: '' }

/**
 * Personal-data vault. Records are encrypted by the backend (AES-256-GCM, one key per
 * record). Managers and the Admin write records for employees and can list them; only the
 * employee can open their own. Erasing deletes the key, so the data is gone for good.
 */
export default function Vault() {
  const { account } = useWallet()
  const { role } = useRole()
  const { signedIn } = useAuth()
  const isStaff = role === ROLE.ADMIN || role === ROLE.MANAGER

  const [mine, setMine] = useState([])
  const [opened, setOpened] = useState({}) // id -> decrypted record
  const [form, setForm] = useState(EMPTY_FORM)
  const [lookup, setLookup] = useState({ subject: '', records: null })
  const [msg, setMsg] = useState(null)
  const [error, setError] = useState(null)

  const loadMine = useCallback(async () => {
    try {
      const { records } = await api('/api/vault/records')
      setMine(records)
    } catch (e) { setError(e.message) }
  }, [])

  useEffect(() => { if (signedIn) loadMine() }, [signedIn, loadMine, account])

  if (!signedIn) {
    return <Layout><h1 className="text-2xl font-bold text-white mb-6">Personal Data Vault</h1><SignInPrompt what="your vault" /></Layout>
  }

  async function open(id) {
    setError(null)
    try {
      const rec = await api(`/api/vault/records/${id}`)
      setOpened(o => ({ ...o, [id]: rec }))
    } catch (e) { setError(e.message) }
  }

  async function erase(id, after) {
    if (!window.confirm('Erasing deletes the encryption key. The record can never be read again. Continue?')) return
    setError(null)
    try {
      await api(`/api/vault/records/${id}`, { method: 'DELETE' })
      setOpened(o => { const n = { ...o }; delete n[id]; return n })
      await after()
    } catch (e) { setError(e.message) }
  }

  async function create(e) {
    e.preventDefault()
    setError(null); setMsg(null)
    try {
      const data = {}
      for (const k of ['fullName', 'employeeId', 'department', 'notes']) if (form[k].trim()) data[k] = form[k].trim()
      const rec = await api('/api/vault/records', { method: 'POST', body: { subject: form.subject.trim(), label: form.label, data } })
      setMsg(`Stored for ${shortenAddress(rec.subject)}. Commitment ${rec.commitment.slice(0, 18)}…`)
      setForm(EMPTY_FORM)
      if (rec.subject.toLowerCase() === account.toLowerCase()) loadMine()
    } catch (e) { setError(e.message) }
  }

  async function findRecords(e) {
    e?.preventDefault()
    setError(null)
    try {
      const { records } = await api(`/api/vault/records?subject=${lookup.subject.trim()}`)
      setLookup(l => ({ ...l, records }))
    } catch (e) { setError(e.message) }
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-2">Personal Data Vault</h1>
      <p className="text-gray-400 text-sm mb-6 max-w-3xl">
        Personal data never goes on-chain. It is encrypted here with its own key; only a salted hash (the commitment) can be shared.
        Erasing a record deletes its key, so the hash can no longer be linked to anyone.
      </p>
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
      {msg && <p className="text-green-400 text-sm mb-4">{msg}</p>}

      <div className="grid md:grid-cols-2 gap-6">
        {role !== ROLE.AUDITOR && (
          <div className="card">
            <h2 className="text-base font-semibold text-white mb-4">My records</h2>
            {mine.length === 0 ? (
              <p className="text-gray-500 text-sm">No records stored for you.</p>
            ) : (
              <div className="space-y-3">
                {mine.map(r => (
                  <RecordRow key={r.id} r={r} opened={opened[r.id]} onOpen={() => open(r.id)} onErase={() => erase(r.id, loadMine)} canOpen />
                ))}
              </div>
            )}
          </div>
        )}

        {isStaff && (
          <div className="card">
            <h2 className="text-base font-semibold text-white mb-4">Store an employee record</h2>
            <form onSubmit={create} className="space-y-3">
              <input className="input" placeholder="Employee wallet address (must have a DID)" required value={form.subject}
                onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} />
              <input className="input" placeholder="Label" required maxLength={100} value={form.label}
                onChange={e => setForm(f => ({ ...f, label: e.target.value }))} />
              <div className="grid grid-cols-2 gap-3">
                <input className="input" placeholder="Full name" value={form.fullName}
                  onChange={e => setForm(f => ({ ...f, fullName: e.target.value }))} />
                <input className="input" placeholder="Employee ID" value={form.employeeId}
                  onChange={e => setForm(f => ({ ...f, employeeId: e.target.value }))} />
              </div>
              <input className="input" placeholder="Department" value={form.department}
                onChange={e => setForm(f => ({ ...f, department: e.target.value }))} />
              <textarea className="input" rows={3} placeholder="Notes" value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
              <button className="btn-primary w-full" type="submit"
                disabled={!ethers.isAddress(form.subject.trim())}>Encrypt and store</button>
            </form>
          </div>
        )}

        {isStaff && (
          <div className="card md:col-span-2">
            <h2 className="text-base font-semibold text-white mb-4">An employee's records</h2>
            <p className="text-gray-500 text-xs mb-3">You see labels and commitments only. Contents open for the employee alone.</p>
            <form onSubmit={findRecords} className="flex gap-2 mb-4">
              <input className="input" placeholder="Employee wallet address" value={lookup.subject}
                onChange={e => setLookup({ subject: e.target.value, records: null })} />
              <button className="btn-secondary" type="submit">List</button>
            </form>
            {lookup.records && (lookup.records.length === 0 ? (
              <p className="text-gray-500 text-sm">No records.</p>
            ) : (
              <div className="space-y-3">
                {lookup.records.map(r => (
                  <RecordRow key={r.id} r={r} onErase={() => erase(r.id, findRecords)} />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  )
}

function RecordRow({ r, opened, onOpen, onErase, canOpen }) {
  return (
    <div className="border border-gray-800 rounded-lg p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-white text-sm font-medium">{r.label}</div>
          <div className="text-xs text-gray-500">{new Date(r.createdAt).toLocaleString()} · by {shortenAddress(r.createdBy)}</div>
        </div>
        {r.erased ? (
          <span className="badge bg-gray-800 text-gray-400">Erased</span>
        ) : (
          <div className="flex gap-2">
            {canOpen && !opened && <button className="btn-secondary text-xs py-1" onClick={onOpen}>Open</button>}
            <button className="btn-danger text-xs py-1" onClick={onErase}>Erase</button>
          </div>
        )}
      </div>
      <div className="font-mono text-xs text-gray-600 break-all mt-2">commitment {r.commitment}</div>
      {opened && (
        <div className="mt-3 bg-gray-950 rounded p-3 text-sm space-y-1">
          {Object.entries(opened.data).map(([k, v]) => (
            <div key={k}><span className="text-gray-500">{k}:</span> <span className="text-gray-200">{String(v)}</span></div>
          ))}
          <div className="font-mono text-xs text-gray-600 break-all pt-2">salt {opened.salt}</div>
        </div>
      )}
    </div>
  )
}
