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

  const connect = useCallback(async () => {
    if (!window.ethereum) {
      setError('MetaMask not found. Please install it.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const prov = new ethers.BrowserProvider(window.ethereum)
      await prov.send('eth_requestAccounts', [])
      const sign = await prov.getSigner()
      const addr = await sign.getAddress()
      const network = await prov.getNetwork()

      await loadContractData()

      setProvider(prov)
      setSigner(sign)
      setAccount(addr)
      setChainId(Number(network.chainId))
      setContractsReady(true)
    } catch (e) {
      setError(e.message || 'Connection failed')
    } finally {
      setLoading(false)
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
      connect, disconnect
    }}>
      {children}
    </WalletContext.Provider>
  )
}

export const useWallet = () => useContext(WalletContext)
