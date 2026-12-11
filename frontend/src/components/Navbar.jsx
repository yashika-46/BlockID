import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE, ROLE_NAME, ROLE_BADGE, shortenAddress } from '../utils/contracts'

const ALL = [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER, ROLE.NONE]
const NAV = [
  { to: '/dashboard', label: 'Dashboard', roles: ALL },
  { to: '/identity', label: 'Identity', roles: ALL },
  { to: '/assets', label: 'Assets', roles: [ROLE.ADMIN, ROLE.MANAGER] },
  { to: '/my-assets', label: 'My Assets', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.USER, ROLE.AUDITOR] },
  { to: '/access-control', label: 'Access Control', roles: [ROLE.ADMIN, ROLE.MANAGER] },
  { to: '/audit', label: 'Audit Trail', roles: [ROLE.ADMIN, ROLE.AUDITOR] },
  { to: '/credentials', label: 'Credentials', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER] },
  { to: '/vault', label: 'Vault', roles: [ROLE.ADMIN, ROLE.MANAGER, ROLE.USER] },
  { to: '/verify', label: 'Verify', roles: ALL },
  { to: '/profile', label: 'Profile', roles: ALL },
]

export default function Navbar() {
  const { account, disconnect } = useWallet()
  const { role } = useRole()
  const { signedIn, signOut, session } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // Before sign-in only the public Verify page is reachable.
  const links = account && signedIn
    ? NAV.filter(n => n.roles.includes(role))
    : NAV.filter(n => n.to === '/verify')

  // Signing out also lets go of the wallet and returns to the login page, so the next
  // login starts again from "enter your DID".
  const logOut = async () => { await signOut(); disconnect(); navigate('/', { replace: true }) }

  return (
    <nav className="bg-gray-900 border-b border-gray-800 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 flex items-center h-16 gap-6">
        <Link to={signedIn ? '/dashboard' : '/'} className="flex items-center gap-2 font-bold text-lg text-brand-400">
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
        {account && signedIn ? (
          <div className="flex items-center gap-3 shrink-0">
            <span className={ROLE_BADGE[role]}>{ROLE_NAME[role]}</span>
            <span className="text-gray-400 text-sm font-mono" title={session?.did || account}>{shortenAddress(account)}</span>
            <button onClick={logOut} className="btn-secondary text-sm py-1" title="End the session and go back to the login page">Sign out</button>
          </div>
        ) : (
          <Link to="/" className="btn-primary text-sm py-1">Log in</Link>
        )}
      </div>
    </nav>
  )
}
