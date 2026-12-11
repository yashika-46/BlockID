import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRole } from '../context/RoleContext'

/** Shown by pages that need a backend session. */
export default function SignInPrompt({ what }) {
  const { error, backendDown } = useAuth()
  const location = useLocation()
  const { hasDID } = useRole()
  return (
    <div className="card max-w-lg">
      <h2 className="text-base font-semibold text-white mb-2">Sign in to see {what}</h2>
      <p className="text-gray-400 text-sm mb-4">
        Enter your DID on the login page; the MetaMask account that controls it signs a one-time login message. It is not a transaction and costs no gas.
      </p>
      {!hasDID && (
        <p className="text-yellow-400 text-sm mb-4">This account has no DID yet: on the login page choose Register a DID.</p>
      )}
      <Link to="/" state={{ from: location.pathname }} className="btn-primary inline-block">Go to the login page</Link>
      {backendDown && (
        <p className="mt-3 text-yellow-400 text-sm">
          The backend is not running. In a new terminal run <code className="font-mono">npm run backend</code>.
        </p>
      )}
      {error && !backendDown && <p className="mt-3 text-red-400 text-sm">{error}</p>}
    </div>
  )
}
