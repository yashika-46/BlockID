import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'

/**
 * Shows `children` only to a connected, signed-in wallet whose live (on-chain) role is in
 * `allowedRoles`. Without a session it sends the user to the role-first login page (/) and
 * back here after signing in. Include ROLE.NONE to admit wallets that hold no role yet.
 * This only shapes the UI; the contracts and the backend enforce the same rules on their own.
 */
export default function RoleGate({ allowedRoles, children }) {
  const { account } = useWallet()
  const { role, roleLoading } = useRole()
  const { signedIn, checking } = useAuth()
  const location = useLocation()
  if (!account || (!checking && !signedIn)) return <Navigate to="/" replace state={{ from: location.pathname }} />
  if (roleLoading || checking) return <div className="flex justify-center py-20 text-gray-400">Loading…</div>
  if (!allowedRoles.includes(role)) return <Navigate to="/dashboard" replace />
  return children
}
