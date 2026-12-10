import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { ROLE, ROLE_NAME, ROLE_BADGE, shortenAddress } from '../utils/contracts'

const NAV = [
  { to: '/dashboard', label: 'Dashboard', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER] },
  { to: '/identity', label: 'Identity', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER] },
  { to: '/assets', label: 'Assets', roles: [ROLE.ADMIN, ROLE.MANAGER] },
  { to: '/my-assets', label: 'My Assets', roles: [ROLE.MANAGER, ROLE.USER, ROLE.AUDITOR] },
  { to: '/access-control', label: 'Access Control', roles: [ROLE.ADMIN, ROLE.MANAGER] },
  { to: '/audit', label: 'Audit Trail', roles: [ROLE.ADMIN, ROLE.AUDITOR] },
  { to: '/profile', label: 'Profile', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER] },
]

export default function Navbar() {
  const { account, disconnect } = useWallet()
  const { role } = useRole()
  const { pathname } = useLocation()

  const links = NAV.filter(n => n.roles.includes(role))

  return (
    <nav className="bg-gray-900 border-b border-gray-800 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 flex items-center h-16 gap-6">
        <Link to="/dashboard" className="flex items-center gap-2 font-bold text-lg text-brand-400">
          🔐 BlockID
        </Link>
        <div className="flex gap-1 flex-1 overflow-x-auto">
          {links.map(n => (
            <Link
              key={n.to}
              to={n.to}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                pathname.startsWith(n.to)
                  ? 'bg-brand-700 text-white'
                  : 'text-gray-400 hover:text-white hover:bg-gray-800'
              }`}
            >
              {n.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={ROLE_BADGE[role]}>{ROLE_NAME[role]}</span>
          <span className="text-gray-400 text-sm font-mono">{shortenAddress(account)}</span>
          <button onClick={disconnect} className="btn-secondary text-sm py-1">Disconnect</button>
        </div>
      </div>
    </nav>
  )
}
