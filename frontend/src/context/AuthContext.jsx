import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { buildSiweMessage } from '../utils/siwe'
import { useWallet, isUserRejection } from './WalletContext'
import { api, ApiError } from '../utils/api'

/**
 * Sign-In with Ethereum session with the backend. The wallet signs an EIP-4361 message
 * (no transaction, no gas); the backend answers with a 15-minute httpOnly cookie.
 * A session only counts for the wallet account that created it.
 *
 * The login page (pages/Login.jsx) asks for a role first and then has MetaMask pick the
 * account. The backend answers with the role it read from the chain; if that is not the role
 * the person asked for, the session is dropped at once. That check only keeps the UI honest:
 * authorization always uses the on-chain role, never the choice made on the login page.
 */
const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const { account, signer, chainId } = useWallet()
  const [session, setSession] = useState(null) // { address, role, roleName, hasDID }
  const [checking, setChecking] = useState(true) // true until the first /api/auth/me answers
  const [error, setError] = useState(null)
  const [backendDown, setBackendDown] = useState(false)
  const [signingIn, setSigningIn] = useState(false)

  const check = useCallback(async () => {
    setChecking(true)
    try {
      const me = await api('/api/auth/me')
      setSession(me)
      setBackendDown(false)
    } catch (e) {
      setSession(null)
      setBackendDown(e instanceof ApiError && e.status === 0)
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => { check() }, [check])

  // A session for another account does not count; drop it when the wallet switches.
  useEffect(() => {
    if (session && account && session.address.toLowerCase() !== account.toLowerCase()) {
      api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {})
      setSession(null)
    }
  }, [account, session])

  // A new account starts with a clean slate: an error about the previous one no longer applies.
  useEffect(() => { setError(null) }, [account])

  /**
   * Signs in as the account picked in MetaMask. With `expectRole` (a ROLE number) the sign-in
   * only counts if the chain reports that role for the account. Returns true on success.
   */
  const signIn = useCallback(async ({ expectRole } = {}) => {
    if (!signer || !account) return false
    setError(null)
    setSigningIn(true)
    try {
      const { nonce } = await api('/api/auth/nonce')
      const message = buildSiweMessage({
        domain: window.location.host,
        address: account,
        statement: 'Sign in to BlockID. This is not a transaction and costs no gas.',
        uri: window.location.origin,
        chainId,
        nonce,
        issuedAt: new Date().toISOString(),
        expirationTime: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      })
      const signature = await signer.signMessage(message)
      const me = await api('/api/auth/verify', { method: 'POST', body: { message, signature } })
      if (expectRole !== undefined && Number(me.role) !== Number(expectRole)) {
        await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {})
        setSession(null)
        setError(`The chain reports the ${me.roleName} role for this account, not the role you chose, so you were not signed in. Pick another account.`)
        return false
      }
      setSession(me)
      setBackendDown(false)
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setBackendDown(true)
      setError(explainSignInError(e, { account, chainId, host: window.location.host }))
      return false
    } finally {
      setSigningIn(false)
    }
  }, [signer, account, chainId])

  const signOut = useCallback(async () => {
    setError(null)
    await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {})
    setSession(null)
  }, [])

  const signedIn = Boolean(session && account && session.address.toLowerCase() === account.toLowerCase())

  return (
    <AuthContext.Provider value={{
      session, signedIn, checking, error, backendDown, signingIn, signIn, signOut, refreshSession: check,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

/** Turns a failed sign-in into a message that says what happened and what to do. */
export function explainSignInError(e, { account, chainId, host }) {
  const short = account ? `${account.slice(0, 6)}…${account.slice(-4)}` : 'this account'
  if (isUserRejection(e)) return 'You cancelled the signature in MetaMask. Nothing was sent; click Sign in again.'
  if (!(e instanceof ApiError)) return e?.shortMessage || e?.message || 'Sign-in failed'
  const msg = e.message || ''
  if (e.status === 0) return 'The backend is not running. In a new terminal run: npm run backend'
  if (/domain .* is not accepted/.test(msg)) {
    return `The backend does not accept sign-ins from ${host}. By default it accepts localhost and 127.0.0.1 on ports 3000 to 3010. ` +
      `Open the app on one of those, or add ${host} to SIWE_DOMAINS in backend/.env and restart the backend.`
  }
  if (/wrong chain/.test(msg)) return `MetaMask is on chain ${chainId}, which this backend does not use. Switch MetaMask to the Hardhat Local network (chain 31337).`
  if (/register a DID/.test(msg)) return `${short} has no active DID, so it cannot sign in. Choose New user to register it, or pick an account that has one.`
  if (/nonce/.test(msg)) return 'That login message expired or was already used. Click Sign in again.'
  if (/signature check failed/.test(msg)) return `The signature did not match ${short}. Make sure MetaMask signs with the account shown here, then try again.`
  return msg
}
