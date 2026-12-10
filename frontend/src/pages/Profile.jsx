import React from 'react'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { ROLE_NAME, ROLE_BADGE, formatTs } from '../utils/contracts'
import Layout from '../components/Layout'

export default function Profile() {
  const { account, chainId } = useWallet()
  const { role, hasDID, didDoc, roleLoading, refresh } = useRole()

  return (
    <Layout>
      <div className="max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-white">Profile</h1>
          <button onClick={refresh} className="btn-secondary text-sm" disabled={roleLoading}>
            {roleLoading ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>

        <div className="card mb-4">
          <h2 className="text-xs font-semibold text-gray-500 uppercase mb-4">Wallet</h2>
          <div className="space-y-3">
            <Row label="Address" value={<span className="font-mono text-xs text-brand-300 break-all">{account}</span>} />
            <Row label="Chain ID" value={chainId} />
            <Row label="Role" value={<span className={ROLE_BADGE[role]}>{ROLE_NAME[role]}</span>} />
          </div>
        </div>

        <div className="card">
          <h2 className="text-xs font-semibold text-gray-500 uppercase mb-4">DID Document</h2>
          {!hasDID ? (
            <p className="text-yellow-400 text-sm">No DID registered. Go to Identity page or use PlatformCore to register.</p>
          ) : didDoc ? (
            <div className="space-y-3">
              <Row label="DID" value={<span className="font-mono text-xs text-brand-300 break-all">{didDoc.did}</span>} />
              <Row label="Public Key" value={<span className="font-mono text-xs text-gray-300 break-all">{String(didDoc.publicKey).slice(0, 40)}…</span>} />
              <Row label="Service Endpoint" value={didDoc.serviceEndpoint || <span className="text-gray-500">—</span>} />
              <Row label="Status" value={<span className={didDoc.active ? 'text-green-400' : 'text-red-400'}>{didDoc.active ? 'Active' : 'Revoked'}</span>} />
              <Row label="Registered" value={formatTs(didDoc.createdAt)} />
              <Row label="Updated" value={formatTs(didDoc.updatedAt)} />
            </div>
          ) : (
            <p className="text-gray-500 text-sm">Loading…</p>
          )}
        </div>
      </div>
    </Layout>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between items-start gap-4">
      <span className="text-gray-400 text-sm shrink-0">{label}</span>
      <span className="text-sm text-right">{value}</span>
    </div>
  )
}
