import React, { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE_BADGE, ROLE_NAME } from '../utils/contracts'
import { LOGIN_CHOICES, checkRoleChoice } from '../utils/loginFlow'
import DemoAccounts, { demoAccountOf } from '../components/DemoAccounts'
import RegisterDID from '../components/RegisterDID'

/**
 * The first screen of the app, and the only one besides the public /verify page that works
 * before sign-in. It is role-first:
 *
 *   1. "Log in as which role?" Admin, Manager, Auditor, User, or New user.
 *   2. Only then MetaMask is asked to show its account picker, so the person chooses the
 *      account for that role. The previously selected account is never used on its own.
 *   3. The page shows that account's DID and its role read from the chain. "Sign in as
 *      <ROLE>" is enabled only when the chain agrees with the chosen role; otherwise it says
 *      which role the account holds and offers to pick another account.
 *   4. Sign-in is a Sign-In with Ethereum signature. The backend reads the role from the
 *      chain again, and so does every API route: the choice made here never authorizes.
 */
export default function Login() {
  const { account, chainId, chooseAccount, disconnect, loading: picking, error: walletError, errorKind, clearError } = useWallet()
  const { role, hasDID, didDoc, roleLoading } = useRole()
  const { signedIn, checking, signIn, signingIn, signOut, error: authError, backendDown } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [choice, setChoice] = useState(null)
  const from = location.state?.from && location.state.from !== '/' ? location.state.from : '/dashboard'

  useEffect(() => { if (signedIn && choice) navigate(from, { replace: true }) }, [signedIn, choice, from, navigate])

  // Already signed in (for example the logo was clicked): go to the app instead.
  if (signedIn && !choice) return <Navigate to="/dashboard" replace />

  async function pick(c) {
    // Start clean: drop any earlier session (also one left in a cookie from before a reload)
    // and the wallet, then let MetaMask ask which account to use.
    await signOut()
    disconnect()
    clearError()
    setChoice(c)
    await chooseAccount()
  }

  async function pickAnother() {
    await signOut()
    await chooseAccount()
  }

  function backToRoles() {
    signOut(); disconnect(); clearError(); setChoice(null)
  }

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="text-center mb-8">
          <div className="text-5xl mb-3">🔐</div>
          <h1 className="text-3xl font-bold text-white">BlockID</h1>
          <p className="text-gray-400 text-sm mt-1">Identity, access control and digital assets on the blockchain</p>
        </div>

        {!choice
          ? <RoleChooser onPick={pick} busy={picking} walletError={walletError} errorKind={errorKind} />
          : (
            <AccountStep
              choice={choice} account={account} chainId={chainId} picking={picking}
              role={role} hasDID={hasDID} didDoc={didDoc} roleLoading={roleLoading}
              walletError={walletError} errorKind={errorKind}
              authError={authError} backendDown={backendDown} checking={checking} signingIn={signingIn}
              onPick={() => (account ? pickAnother() : chooseAccount())}
              onBack={backToRoles}
              onSignIn={() => signIn({ expectRole: choice.role })}
            />
          )}

        <p className="text-center text-sm text-gray-500 mt-8">
          Checking someone's credential? <Link to="/verify" className="text-brand-400 hover:underline">Verify a token</Link> without signing in.
        </p>
      </div>
    </div>
  )
}

function RoleChooser({ onPick, busy, walletError, errorKind }) {
  return (
    <div>
      <h2 className="text-xl font-semibold text-white text-center mb-1">Log in as which role?</h2>
      <p className="text-gray-400 text-sm text-center mb-6">
        Choose a role. MetaMask then opens so you can pick the account that holds it.
      </p>
      <div className="grid sm:grid-cols-2 gap-3" role="list">
        {LOGIN_CHOICES.map(c => (
          <button key={c.key} role="listitem" onClick={() => onPick(c)} disabled={busy}
            className={`card text-left hover:border-brand-500 transition-colors disabled:opacity-50 ${c.key === 'NEW' ? 'sm:col-span-2 border-dashed' : ''}`}>
            <div className="flex items-center gap-3">
              <span className="text-2xl">{c.icon}</span>
              <div>
                <div className="font-semibold text-white">{c.key === 'NEW' ? 'New user: register a DID' : c.title}</div>
                <div className="text-xs text-gray-400">{c.desc}</div>
              </div>
            </div>
          </button>
        ))}
      </div>
      {walletError && <WalletError message={walletError} kind={errorKind} />}
    </div>
  )
}

function AccountStep({
  choice, account, chainId, picking, role, hasDID, didDoc, roleLoading,
  walletError, errorKind, authError, backendDown, checking, signingIn, onPick, onBack, onSignIn,
}) {
  const header = (
    <div className="flex items-center justify-between mb-4">
      <div className="text-sm text-gray-400">
        Logging in as <span className="text-white font-semibold">{choice.icon} {choice.title}</span>
      </div>
      <button onClick={onBack} disabled={picking || signingIn} className="text-sm text-brand-400 hover:underline disabled:opacity-50">
        ← Choose another role
      </button>
    </div>
  )

  // Waiting for MetaMask, or MetaMask did not give an account.
  if (!account) {
    return (
      <div>
        {header}
        <div className="card">
          {picking ? (
            <p className="text-gray-300 text-sm">
              🦊 MetaMask is open. Pick the account that holds the <b>{choice.title}</b> role
              {choice.key === 'NEW' ? ' (or the new account you want to register)' : ''} and click Connect.
            </p>
          ) : (
            <p className="text-gray-300 text-sm">No account picked yet.</p>
          )}
          {walletError && <WalletError message={walletError} kind={errorKind} />}
          {!picking && (
            <button onClick={onPick} className="btn-primary mt-4">🦊 {walletError ? 'Try again' : 'Open MetaMask'}</button>
          )}
        </div>
      </div>
    )
  }

  const check = roleLoading ? null : checkRoleChoice({ choice, role, hasDID, account })
  const demo = chainId === 31337 && demoAccountOf(account)
  const did = hasDID ? didDoc?.did : null
  const signLabel = choice.key === 'NEW' ? 'Sign in as new user' : `Sign in as ${ROLE_NAME[choice.role]}`

  return (
    <div>
      {header}
      <div className="card mb-4">
        <div className="text-xs text-gray-500 mb-2">Account picked in MetaMask</div>
        <div className="font-mono text-sm text-white break-all" data-testid="picked-account">{account}</div>
        {demo && <div className="text-xs text-gray-500 mt-1">Hardhat account #{demo.n} ({demo.label} in the demo)</div>}
        <div className="grid grid-cols-[7rem_1fr] gap-y-2 text-sm mt-4">
          <div className="text-gray-500">On-chain role</div>
          <div>{roleLoading ? <span className="text-gray-400">reading from chain…</span> : <span className={ROLE_BADGE[role]}>{ROLE_NAME[role]}</span>}</div>
          <div className="text-gray-500">DID</div>
          <div className="font-mono text-xs break-all">
            {roleLoading ? <span className="text-gray-400">…</span>
              : did ? <span className="text-brand-300">{did}</span>
              : <span className="text-yellow-400 font-sans text-sm">not registered</span>}
          </div>
        </div>
      </div>

      {check && (
        <div className={`card mb-4 ${check.status === 'match' ? 'border-green-800' : 'border-yellow-800'}`} role="status" data-testid="role-check">
          <p className={`text-sm ${check.status === 'match' ? 'text-green-300' : 'text-yellow-300'}`}>
            {check.status === 'match' ? '✅ ' : '⚠️ '}{check.message}
          </p>
          {check.status === 'register' && <div className="mt-4"><RegisterDID /></div>}
        </div>
      )}

      <div className="flex flex-wrap gap-3 mb-3">
        <button onClick={onSignIn} disabled={!check || check.status !== 'match' || signingIn || checking || picking}
          className="btn-primary text-base px-6 py-2.5 disabled:opacity-50">
          {signingIn ? 'Confirm in MetaMask…' : signLabel}
        </button>
        <button onClick={onPick} disabled={picking || signingIn} className="btn-secondary disabled:opacity-50" title="Opens MetaMask's account picker">
          {picking ? 'MetaMask is open…' : '🦊 Pick another account'}
        </button>
      </div>
      {check?.status === 'match' && (
        <p className="text-xs text-gray-500 mb-3">
          MetaMask will ask you to sign a login message. It is not a transaction and costs no gas.
        </p>
      )}

      {walletError && <WalletError message={walletError} kind={errorKind} />}
      {authError && <p className="text-red-400 text-sm mb-3" role="alert">{authError}</p>}
      {backendDown && !authError && (
        <p className="text-yellow-400 text-sm mb-3">The backend is not running. In a new terminal run <code className="font-mono">npm run backend</code>.</p>
      )}

      {chainId === 31337 && <div className="card mt-4"><DemoAccounts /></div>}
    </div>
  )
}

function WalletError({ message, kind }) {
  return (
    <p className={`text-sm mt-4 ${kind === 'pending' ? 'text-yellow-300' : 'text-red-400'}`} role="alert">{message}</p>
  )
}
