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
   * Asks MetaMask which account to use: opens MetaMask's account picker
   * (wallet_requestPermissions) every time, so the app never silently reuses whichever
   * account was selected before. Returns the picked address, or null if nothing was picked
   * (then `error` and `errorKind` say why). Only one request runs at a time: MetaMask itself
   * refuses a second one with "already pending" (-32002).
   */
  const chooseAccount = useCallback(async () => {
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
      await window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
      const accounts = await window.ethereum.request({ method: 'eth_accounts' })
      if (!accounts?.length) {
        throw new Error('MetaMask returned no account. In the picker, tick one account and click Connect.')
      }
      const prov = new ethers.BrowserProvider(window.ethereum)
      const sign = await prov.getSigner(accounts[0])
      const addr = await sign.getAddress()
      const network = await prov.getNetwork()

      await loadContractData()

      setProvider(prov)
      setSigner(sign)
      setAccount(addr)
      setChainId(Number(network.chainId))
      setContractsReady(true)
      return addr
    } catch (e) {
      const { kind, message } = explainWalletError(e)
      setError(message); setErrorKind(kind)
      return null
    } finally {
      pickingRef.current = false
      setLoading(false)
    }
  }, [])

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
        const prov = new ethers.BrowserProvider(window.ethereum)
        const sign = await prov.getSigner(accounts[0])
        setProvider(prov)
        setSigner(sign)
        setAccount(await sign.getAddress())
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
  }, [disconnect])

  return (
    <WalletContext.Provider value={{
      account, provider, signer, chainId,
      loading, error, errorKind, contractsReady,
      chooseAccount, disconnect, clearError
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
