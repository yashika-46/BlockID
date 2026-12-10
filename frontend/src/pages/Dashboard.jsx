import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { getContract, ROLE, ROLE_NAME, ROLE_BADGE, formatTs } from '../utils/contracts'
import Layout from '../components/Layout'

export default function Dashboard() {
  const { signer, account } = useWallet()
  const { role, hasDID, didDoc } = useRole()
  const [stats, setStats] = useState({ myAssets: 0, totalAssets: 0 })

  useEffect(() => {
    if (!signer) return
    async function load() {
      try {
        const nft = getContract('AssetNFT', signer)
        const [total, myBal] = await Promise.all([
          nft.totalSupply(),
          nft.balanceOf(account)
        ])
        setStats({ totalAssets: Number(total), myAssets: Number(myBal) })
      } catch {}
    }
    load()
  }, [signer, account])

  const cards = [
    { icon: '🪪', label: 'Your Role', value: ROLE_NAME[role] },
    { icon: '🔗', label: 'DID Status', value: hasDID ? 'Registered' : 'Not Registered', color: hasDID ? 'text-green-400' : 'text-yellow-400' },
    { icon: '🖼️', label: 'Your Assets', value: stats.myAssets },
    { icon: '📦', label: 'Total Assets', value: stats.totalAssets },
  ]

  const quickLinks = [
    { to: '/profile', icon: '👤', label: 'View Profile', color: 'bg-brand-700 hover:bg-brand-600' },
    ...(role === ROLE.ADMIN ? [
      { to: '/identity', icon: '🪪', label: 'Manage Identities', color: 'bg-purple-800 hover:bg-purple-700' },
      { to: '/access-control', icon: '🛡️', label: 'Access Control', color: 'bg-indigo-800 hover:bg-indigo-700' },
      { to: '/audit', icon: '📋', label: 'Audit Trail', color: 'bg-gray-700 hover:bg-gray-600' },
    ] : []),
    ...(role === ROLE.MANAGER ? [
      { to: '/assets', icon: '🖼️', label: 'Manage Assets', color: 'bg-blue-800 hover:bg-blue-700' },
      { to: '/access-control', icon: '🛡️', label: 'Manage Users', color: 'bg-indigo-800 hover:bg-indigo-700' },
      { to: '/my-assets', icon: '🎓', label: 'My Tokens', color: 'bg-green-800 hover:bg-green-700' },
    ] : []),
    ...(role === ROLE.AUDITOR ? [
      { to: '/audit', icon: '📋', label: 'Audit Trail', color: 'bg-yellow-800 hover:bg-yellow-700' },
      { to: '/my-assets', icon: '🖼️', label: 'View Assets', color: 'bg-blue-800 hover:bg-blue-700' },
    ] : []),
    ...(role === ROLE.USER ? [
      { to: '/my-assets', icon: '🖼️', label: 'My Assets', color: 'bg-green-800 hover:bg-green-700' },
    ] : []),
  ]

  return (
    <Layout>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white mb-1">Dashboard</h1>
        <p className="text-gray-400 text-sm font-mono">{account}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {cards.map(c => (
          <div key={c.label} className="card">
            <div className="text-2xl mb-2">{c.icon}</div>
            <div className="text-gray-400 text-xs mb-1">{c.label}</div>
            <div className={`font-bold text-lg ${c.color || 'text-white'}`}>{c.value}</div>
          </div>
        ))}
      </div>

      {didDoc && (
        <div className="card mb-8">
          <h2 className="text-sm font-semibold text-gray-400 mb-3">Your DID Document</h2>
          <div className="font-mono text-xs text-brand-300 break-all">{didDoc.did}</div>
          <div className="mt-2 text-xs text-gray-500">Registered: {formatTs(didDoc.createdAt)}</div>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold text-gray-400 mb-3">Quick Actions</h2>
        <div className="flex flex-wrap gap-3">
          {quickLinks.map(l => (
            <Link key={l.to} to={l.to} className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm text-white transition-colors ${l.color}`}>
              <span>{l.icon}</span> {l.label}
            </Link>
          ))}
        </div>
      </div>
    </Layout>
  )
}
