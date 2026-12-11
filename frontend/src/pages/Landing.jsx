import React from 'react'
import { Navigate, Link } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'

export default function Landing() {
  const { account, connect, loading, error } = useWallet()
  if (account) return <Navigate to="/login" replace />

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center justify-center px-4">
      <div className="text-center max-w-2xl">
        <div className="text-7xl mb-6">🔐</div>
        <h1 className="text-4xl font-bold text-white mb-4">BlockID Platform</h1>
        <p className="text-gray-400 text-lg mb-2">
          Blockchain-Based Secure Platform for Identity, Access Control &amp; Digital Asset Management
        </p>
        <p className="text-gray-500 text-sm mb-8">
          Decentralized identifiers · NFT-based assets · Role-based access · On-chain audit trail
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10 text-sm">
          {[
            { icon: '🪪', title: 'Self-Sovereign Identity', desc: 'W3C DID standard' },
            { icon: '🖼️', title: 'NFT Assets', desc: 'ERC-721 ownership' },
            { icon: '🛡️', title: 'RBAC', desc: 'Smart contract enforced' },
            { icon: '📋', title: 'Audit Trail', desc: 'Immutable on-chain log' },
          ].map(f => (
            <div key={f.title} className="card text-center">
              <div className="text-3xl mb-2">{f.icon}</div>
              <div className="font-semibold text-white text-xs">{f.title}</div>
              <div className="text-gray-500 text-xs">{f.desc}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button onClick={() => connect()} disabled={loading} className="btn-primary text-lg px-8 py-3">
            {loading ? 'Connecting…' : '🦊 Connect MetaMask'}
          </button>
          <button onClick={() => connect({ choose: true })} disabled={loading} className="btn-secondary px-5 py-3"
            title="Opens MetaMask's account picker">
            Choose account…
          </button>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Connect uses the account selected in MetaMask. To use another role (Manager, Auditor, User), click
          Choose account and pick that role's account. The next page shows the account's DID and role before you sign in.
        </p>
        {error && <p className="mt-4 text-red-400 text-sm">{error}</p>}
        <p className="mt-6 text-sm text-gray-500">
          Checking someone's credential? <Link to="/verify" className="text-brand-400 hover:underline">Verify a token</Link> with no wallet.
        </p>
      </div>
    </div>
  )
}
