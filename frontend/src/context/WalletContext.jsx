import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { ethers } from 'ethers'
import { loadContractData } from '../utils/contracts'
import { explainWalletError } from '../utils/loginFlow'

const WalletContext = createContext(null)

export function WalletProvider({ children }) {
  const [account, setAccount] = useState(null)
  const [provider, setProvider] = useState(null)
  const [signer, setSigner] = useState(null)
  const [chainId, setChainId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [errorKind, setErrorKind] = useState(null) // pending | rejected | missing | other
  const pickingRef = useRef(false)
  const [contractsReady, setContractsReady] = useState(false)

  /**
   * Connects MetaMask. `pick: false` (connect) uses the account currently selected in
   * MetaMask, asking MetaMask to connect it if this site is not connected yet
   * (eth_requestAccounts). `pick: true` (chooseAccount) always opens MetaMask's account
   * picker (wallet_requestPermissions). Returns the address, or null if nothing was
   * connected (then `error` and `errorKind` say why). Only one request runs at a time:
   * MetaMask itself refuses a second one with "already pending" (-32002).
   *
   * Connecting never signs in: the login page checks the account against the DID the person
   * typed, and sign-in needs a signature.
   */
  /** Uses `address` from MetaMask: builds its signer and loads the contracts. */
  const adopt = useCallback(async (address) => {
    const prov = new ethers.BrowserProvider(window.ethereum)
    const sign = await prov.getSigner(address)
    const addr = await sign.getAddress()
    const network = await prov.getNetwork()
    await loadContractData()
    setProvider(prov)
    setSigner(sign)
    setAccount(addr)
    setChainId(Number(network.chainId))
    setContractsReady(true)
    return addr
  }, [])

  /**
   * Reads the account currently selected in MetaMask, if this site is already connected,
   * without opening MetaMask (eth_accounts). Returns it, or null.
   */
  const syncSelected = useCallback(async () => {
    if (!window.ethereum) return null
    try {
      const accounts = await window.ethereum.request({ method: 'eth_accounts' })
      return accounts?.length ? await adopt(accounts[0]) : null
    } catch {
      return null
    }
  }, [adopt])

  const open = useCallback(async ({ pick }) => {
    if (!window.ethereum) {
      const { kind, message } = explainWalletError('missing')
      setError(message); setErrorKind(kind)
      return null
    }
    if (pickingRef.current) {
      const { kind, message } = explainWalletError({ code: -32002 })
      setError(message); setErrorKind(kind)
      return null
    }
    pickingRef.current = true
    setLoading(true)
    setError(null); setErrorKind(null)
    try {
      let accounts
      if (pick) {
        await window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
        accounts = await window.ethereum.request({ method: 'eth_accounts' })
      } else {
        accounts = await window.ethereum.request({ method: 'eth_requestAccounts' })
      }
      if (!accounts?.length) {
        throw new Error('MetaMask returned no account. In MetaMask, tick one account and click Connect.')
      }
      return await adopt(accounts[0])
    } catch (e) {
      const { kind, message } = explainWalletError(e)
      setError(message); setErrorKind(kind)
      return null
    } finally {
      pickingRef.current = false
      setLoading(false)
    }
  }, [adopt])

  const connect = useCallback(() => open({ pick: false }), [open])
  const chooseAccount = useCallback(() => open({ pick: true }), [open])

  const clearError = useCallback(() => { setError(null); setErrorKind(null) }, [])

  const disconnect = useCallback(() => {
    setAccount(null)
    setProvider(null)
    setSigner(null)
    setChainId(null)
    setContractsReady(false)
  }, [])

  useEffect(() => {
    if (!window.ethereum) return
    // Rebuild the provider and signer on an account switch, so the next transaction is
    // signed by the new account and not the previous one (F10).
    const handleAccounts = async (accounts) => {
      if (accounts.length === 0) {
        disconnect()
        return
      }
      try {
        await adopt(accounts[0])
      } catch {
        disconnect()
      }
    }
    const handleChain = (id) => setChainId(parseInt(id, 16))
    window.ethereum.on('accountsChanged', handleAccounts)
    window.ethereum.on('chainChanged', handleChain)
    return () => {
      window.ethereum.removeListener('accountsChanged', handleAccounts)
      window.ethereum.removeListener('chainChanged', handleChain)
    }
  }, [disconnect, adopt])

  return (
    <WalletContext.Provider value={{
      account, provider, signer, chainId,
      loading, error, errorKind, contractsReady,
      connect, chooseAccount, syncSelected, disconnect, clearError
    }}>
      {children}
    </WalletContext.Provider>
  )
}

export const useWallet = () => useContext(WalletContext)

/** True when the user pressed Cancel/Reject in MetaMask (EIP-1193 code 4001). */
export function isUserRejection(e) {
  return e?.code === 4001 || e?.code === 'ACTION_REJECTED' || e?.info?.error?.code === 4001 || e?.error?.code === 4001
}
