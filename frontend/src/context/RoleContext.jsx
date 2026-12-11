import React, { createContext, useContext, useState, useEffect } from 'react'
import { useWallet } from './WalletContext'
import { getContract, ROLE } from '../utils/contracts'

const RoleContext = createContext(null)

export function RoleProvider({ children }) {
  const { account, signer, contractsReady } = useWallet()
  const [role, setRole] = useState(ROLE.NONE)
  const [hasDID, setHasDID] = useState(false)
  const [didDoc, setDidDoc] = useState(null)
  const [roleLoading, setRoleLoading] = useState(false)
  const [loadedFor, setLoadedFor] = useState(null) // the account the answers above belong to

  useEffect(() => {
    if (!account || !signer || !contractsReady) {
      setRole(ROLE.NONE)
      setHasDID(false)
      setDidDoc(null)
      setLoadedFor(null)
      return
    }
    let cancelled = false
    async function fetch() {
      // Forget the previous account's answers before reading the new one's.
      setRole(ROLE.NONE)
      setHasDID(false)
      setDidDoc(null)
      setRoleLoading(true)
      try {
        const rbac = getContract('RBACManager', signer)
        const did = getContract('DIDRegistry', signer)
        const [r, has] = await Promise.all([
          rbac.getRole(account),
          did.hasDID(account)
        ])
        if (cancelled) return
        setLoadedFor(account)
        setRole(Number(r))
        setHasDID(has)
        if (has) {
          const doc = await did.getDIDDocument(account)
          if (!cancelled) setDidDoc(doc)
        } else {
          setDidDoc(null)
        }
      } catch {
        // contracts not deployed yet
        if (!cancelled) setLoadedFor(account)
      } finally {
        if (!cancelled) setRoleLoading(false)
      }
    }
    fetch()
    return () => { cancelled = true }
  }, [account, signer, contractsReady])

  const refresh = async () => {
    if (!account || !signer || !contractsReady) return
    setRoleLoading(true)
    try {
      const rbac = getContract('RBACManager', signer)
      const did = getContract('DIDRegistry', signer)
      const [r, has] = await Promise.all([rbac.getRole(account), did.hasDID(account)])
      setRole(Number(r))
      setHasDID(has)
      setDidDoc(has ? await did.getDIDDocument(account) : null)
    } catch {}
    setRoleLoading(false)
  }

  return (
    <RoleContext.Provider value={{
      role, hasDID, didDoc, refresh,
      // Also "loading" in the render between an account switch and the effect above starting,
      // so nobody acts on the previous account's role.
      roleLoading: roleLoading || Boolean(account && loadedFor !== account),
    }}>
      {children}
    </RoleContext.Provider>
  )
}

export const useRole = () => useContext(RoleContext)
