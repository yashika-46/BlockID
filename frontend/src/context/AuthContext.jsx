import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { buildSiweMessage } from '../utils/siwe'
import { useWallet } from './WalletContext'
import { api, ApiError } from '../utils/api'

/**
 * Sign-In with Ethereum session with the backend. The wallet signs an EIP-4361 message
 * (no transaction, no gas); the backend answers with a 15-minute httpOnly cookie.
 * A session only counts for the wallet account that created it.
 */
const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const { account, signer, chainId } = useWallet()
  const [session, setSession] = useState(null) // { address, role, roleName, hasDID }
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState(null)
  const [backendDown, setBackendDown] = useState(false)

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

  const signIn = useCallback(async () => {
    if (!signer || !account) return
    setError(null)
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
      setSession(me)
      setBackendDown(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setBackendDown(true)
      setError(e.shortMessage || e.message)
    }
  }, [signer, account, chainId])

  const signOut = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {})
    setSession(null)
  }, [])

  const signedIn = Boolean(session && account && session.address.toLowerCase() === account.toLowerCase())

  return (
    <AuthContext.Provider value={{ session, signedIn, checking, error, backendDown, signIn, signOut, refreshSession: check }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
