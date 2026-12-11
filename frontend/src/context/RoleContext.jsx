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

  useEffect(() => {
    if (!account || !signer || !contractsReady) {
      setRole(ROLE.NONE)
      setHasDID(false)
      setDidDoc(null)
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
    <RoleContext.Provider value={{ role, hasDID, didDoc, roleLoading, refresh }}>
      {children}
    </RoleContext.Provider>
  )
}

export const useRole = () => useContext(RoleContext)
