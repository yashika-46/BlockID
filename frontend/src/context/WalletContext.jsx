import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { ethers } from 'ethers'
import { loadContractData } from '../utils/contracts'

const WalletContext = createContext(null)

export function WalletProvider({ children }) {
  const [account, setAccount] = useState(null)
  const [provider, setProvider] = useState(null)
  const [signer, setSigner] = useState(null)
  const [chainId, setChainId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [contractsReady, setContractsReady] = useState(false)

  /**
   * Connects MetaMask. With { choose: true } MetaMask first shows its account picker
   * (wallet_requestPermissions), so the user picks which account, and so which role, to use
   * instead of whichever account was connected last.
   */
  const connect = useCallback(async ({ choose = false } = {}) => {
    if (!window.ethereum) {
      setError('MetaMask not found. Please install it.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const prov = new ethers.BrowserProvider(window.ethereum)
      if (choose) await prov.send('wallet_requestPermissions', [{ eth_accounts: {} }])
      const accounts = await prov.send('eth_requestAccounts', [])
      const sign = await prov.getSigner(accounts[0])
      const addr = await sign.getAddress()
      const network = await prov.getNetwork()

      await loadContractData()

      setProvider(prov)
      setSigner(sign)
      setAccount(addr)
      setChainId(Number(network.chainId))
      setContractsReady(true)
    } catch (e) {
      setError(isUserRejection(e) ? 'You closed the MetaMask request. Click Connect to try again.' : (e.shortMessage || e.message || 'Connection failed'))
    } finally {
      setLoading(false)
    }
  }, [])

  /**
   * Opens MetaMask's account picker so the user can choose another account (for example the
   * Manager or Auditor demo account). The app follows the account MetaMask then reports.
   * Returns the newly selected address, or null if the user closed the picker.
   */
  const switchAccount = useCallback(async () => {
    if (!window.ethereum) return null
    setError(null)
    try {
      await window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
      const accounts = await window.ethereum.request({ method: 'eth_accounts' })
      if (!accounts.length) return null
      const prov = new ethers.BrowserProvider(window.ethereum)
      const sign = await prov.getSigner(accounts[0])
      const addr = await sign.getAddress()
      setProvider(prov)
      setSigner(sign)
      setAccount(addr)
      return addr
    } catch (e) {
      if (!isUserRejection(e)) setError(e.message || 'Could not switch account')
      return null
    }
  }, [])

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
      loading, error, contractsReady,
      connect, disconnect, switchAccount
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
