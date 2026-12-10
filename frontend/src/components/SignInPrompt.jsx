import React from 'react'
import { useAuth } from '../context/AuthContext'
import { useRole } from '../context/RoleContext'

/** Shown by pages that need a backend session. */
export default function SignInPrompt({ what }) {
  const { signIn, error, backendDown } = useAuth()
  const { hasDID, role } = useRole()
  return (
    <div className="card max-w-lg">
      <h2 className="text-base font-semibold text-white mb-2">Sign in to see {what}</h2>
      <p className="text-gray-400 text-sm mb-4">
        Your wallet signs a one-time login message (Sign-In with Ethereum). It is not a transaction and costs no gas.
      </p>
      {!hasDID && role !== 0 && (
        <p className="text-yellow-400 text-sm mb-4">Register your DID on the Identity page first.</p>
      )}
      <button onClick={signIn} className="btn-primary">Sign in with Ethereum</button>
      {backendDown && (
        <p className="mt-3 text-yellow-400 text-sm">
          The backend is not running. In a new terminal run <code className="font-mono">npm run backend</code>.
        </p>
      )}
      {error && !backendDown && <p className="mt-3 text-red-400 text-sm">{error}</p>}
    </div>
  )
}
