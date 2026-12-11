import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'

/**
 * Shows `children` only to a connected, signed-in wallet whose live role is in
 * `allowedRoles`. Without a session it sends the user to the login page (and back here
 * after signing in). `allowWithoutDID` lets a wallet that has no DID yet in without a
 * session, which only the Identity page uses, so a new user can register before signing in.
 * Include ROLE.NONE to admit wallets that hold no role yet. This only shapes the UI; the
 * contracts and the backend enforce the same rules on their own.
 */
const ROLE_ADMIN = 0

export default function RoleGate({ allowedRoles, allowWithoutDID = false, children }) {
  const { account } = useWallet()
  const { role, hasDID, roleLoading } = useRole()
  const { signedIn, checking } = useAuth()
  const location = useLocation()
  if (!account) return <Navigate to="/" replace />
  if (roleLoading || checking) return <div className="flex justify-center py-20 text-gray-400">Loading…</div>
  if (!signedIn) {
    const registering = allowWithoutDID && !hasDID && role !== ROLE_ADMIN
    if (!registering) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (!allowedRoles.includes(role)) return <Navigate to="/dashboard" replace />
  return children
}
