import React, { useEffect } from 'react'
import { Navigate, Link, useLocation, useNavigate } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE, ROLE_NAME, ROLE_BADGE } from '../utils/contracts'
import DemoAccounts, { demoAccountOf } from '../components/DemoAccounts'

/**
 * The login page, shown after MetaMask is connected and before any other page. It shows the
 * connected account's DID and role, both read from the chain, and signs in with that DID:
 * MetaMask is asked to sign a Sign-In with Ethereum message, which proves the user holds
 * the account's key. A role cannot be chosen here; to use another role, switch to the
 * account that holds it.
 */
export default function Login() {
  const { account, chainId, switchAccount, disconnect, error: walletError } = useWallet()
  const { role, hasDID, didDoc, roleLoading } = useRole()
  const { signedIn, checking, signIn, signingIn, signOut, error, backendDown } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const from = location.state?.from || '/dashboard'

  useEffect(() => { if (signedIn) navigate(from, { replace: true }) }, [signedIn, from, navigate])

  if (!account) return <Navigate to="/" replace />

  const demo = chainId === 31337 && demoAccountOf(account)
  const canSignIn = hasDID || role === ROLE.ADMIN
  const did = hasDID ? didDoc?.did : null

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center px-4 py-12">
      <div className="w-full max-w-xl">
        <div className="text-center mb-8">
          <div className="text-5xl mb-3">🔐</div>
          <h1 className="text-3xl font-bold text-white">Sign in to BlockID</h1>
          <p className="text-gray-400 text-sm mt-2">
            Sign in with the DID of the account connected in MetaMask. MetaMask will ask you to sign a login
            message: it is not a transaction and costs no gas.
          </p>
        </div>

        <div className="card mb-4">
          <div className="text-xs text-gray-500 mb-2">Connected account</div>
          <div className="font-mono text-sm text-white break-all">{account}</div>
          {demo && <div className="text-xs text-gray-500 mt-1">Hardhat account #{demo.n} ({demo.label} in the demo)</div>}

          <div className="grid grid-cols-[6rem_1fr] gap-y-2 text-sm mt-4">
            <div className="text-gray-500">Role</div>
            <div>{roleLoading ? <span className="text-gray-400">reading from chain…</span> : <span className={ROLE_BADGE[role]}>{ROLE_NAME[role]}</span>}</div>
            <div className="text-gray-500">DID</div>
            <div className="font-mono text-xs break-all">
              {roleLoading ? <span className="text-gray-400">…</span>
                : did ? <span className="text-brand-300">{did}</span>
                : <span className="text-yellow-400 font-sans text-sm">not registered</span>}
            </div>
          </div>
        </div>

        {!roleLoading && !canSignIn && (
          <div className="card mb-4 border-yellow-800">
            <p className="text-yellow-300 text-sm mb-3">
              This account has no DID yet, so it cannot sign in. Register a DID for it first (one transaction), then come
              back here and sign in. Or switch to an account that already has one.
            </p>
            <Link to="/identity" className="btn-primary inline-block">Register a DID</Link>
          </div>
        )}

        <div className="flex flex-wrap gap-3 mb-2">
          <button onClick={signIn} disabled={signingIn || roleLoading || checking || !canSignIn}
            className="btn-primary text-base px-6 py-2.5 disabled:opacity-50">
            {signingIn ? 'Confirm in MetaMask…' : `Sign in as this DID${roleLoading ? '' : ` (${ROLE_NAME[role]})`}`}
          </button>
          <button onClick={switchAccount} disabled={signingIn} className="btn-secondary" title="Opens MetaMask's account picker">
            🦊 Switch account
          </button>
          <button onClick={() => { signOut(); disconnect() }} className="btn-secondary">Disconnect</button>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Want another role? Click Switch account, tick that role's account in MetaMask (untick the others) and click
          Connect. This page follows the account MetaMask reports, also when you change it in MetaMask itself.
        </p>

        {(error || walletError) && <p className="text-red-400 text-sm mb-4" role="alert">{error || walletError}</p>}
        {backendDown && !error && (
          <p className="text-yellow-400 text-sm mb-4">The backend is not running. In a new terminal run <code className="font-mono">npm run backend</code>.</p>
        )}

        <div className="card mb-6"><DemoAccounts /></div>

        <p className="text-center text-sm text-gray-500">
          Checking someone's credential? <Link to="/verify" className="text-brand-400 hover:underline">Verify a token</Link> without signing in.
        </p>
      </div>
    </div>
  )
}
