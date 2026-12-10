import React from 'react'
import { Navigate } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'

/**
 * Shows `children` only to a connected wallet whose live role is in `allowedRoles`.
 * Include ROLE.NONE to admit connected wallets that hold no role yet. This only shapes the
 * UI; the contracts and the backend enforce the same rules on their own.
 */
export default function RoleGate({ allowedRoles, children }) {
  const { account } = useWallet()
  const { role, roleLoading } = useRole()
  if (!account) return <Navigate to="/" replace />
  if (roleLoading) return <div className="flex justify-center py-20 text-gray-400">Loading…</div>
  if (!allowedRoles.includes(role)) return <Navigate to="/dashboard" replace />
  return children
}
