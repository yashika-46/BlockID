import React, { useState, useEffect } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { getContract, formatTs, shortenAddress, TOKEN_TYPE } from '../utils/contracts'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'
import { loadTokens, TokenBadges } from './Assets'

const ICON = { Certificate: '🏆', License: '📜', Document: '📄', Badge: '🏅', Hardware: '💻', Software: '💿' }

export default function MyAssets() {
  const { signer, account } = useWallet()
  const [tokens, setTokens] = useState([])
  const [loading, setLoading] = useState(true)
  const [recipient, setRecipient] = useState({})
  const [txStatus, setTxStatus] = useState({})

  async function refresh() {
    setLoading(true)
    try {
      const nft = getContract('AssetNFT', signer)
      setTokens(await loadTokens(signer, await nft.tokensOfOwner(account)))
    } catch {}
    setLoading(false)
  }

  useEffect(() => { if (signer && account) refresh() }, [signer, account])

  async function send(fn, args) {
    setTxStatus({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core[fn](...args)
      await tx.wait()
      setTxStatus({ status: 'success', hash: tx.hash })
      refresh()
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  function requestTransfer(tokenId) {
    const to = recipient[tokenId] || ''
    if (!ethers.isAddress(to)) {
      setTxStatus({ status: null, error: 'Please enter a valid Ethereum address' })
      return
    }
    send('requestTransfer', [tokenId, to])
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">My Credentials and Assets</h1>
      <TxStatus status={txStatus.status} error={txStatus.error} txHash={txStatus.hash} />
      {loading ? (
        <div className="text-gray-400">Loading your tokens…</div>
      ) : tokens.length === 0 ? (
        <div className="card text-center py-12 text-gray-500">No tokens assigned to your identity.</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
          {tokens.map(t => (
            <div key={t.tokenId} className={`card flex flex-col ${t.revoked ? 'opacity-50 border-red-800' : ''}`}>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs text-gray-500">Token #{t.tokenId}</span>
              </div>
              <div className="flex flex-wrap gap-1 mb-3"><TokenBadges t={t} /></div>
              <div className="text-4xl mb-3 text-center">{ICON[t.metadata.data?.category] || '🪙'}</div>
              <h3 className="font-semibold text-white mb-1">{t.metadata.data?.name || `Token #${t.tokenId}`}</h3>
              <p className="text-gray-400 text-xs mb-3 flex-1">{t.metadata.data?.description}</p>

              {t.tokenType === TOKEN_TYPE.ASSET && !t.revoked && (
                t.pendingTo ? (
                  <div className="text-xs text-yellow-300 mb-3 space-y-2">
                    <div>Waiting for a Manager to approve the move to {shortenAddress(t.pendingTo)}.</div>
                    <button onClick={() => send('cancelTransfer', [t.tokenId])} className="btn-secondary text-xs py-1 w-full">Cancel request</button>
                  </div>
                ) : (
                  <div className="flex gap-2 mb-3">
                    <input className="input text-xs" placeholder="Recipient 0x..." value={recipient[t.tokenId] || ''}
                      onChange={e => setRecipient(r => ({ ...r, [t.tokenId]: e.target.value }))} />
                    <button onClick={() => requestTransfer(t.tokenId)} className="btn-primary text-xs py-1 shrink-0">Request transfer</button>
                  </div>
                )
              )}

              <div className="text-xs text-gray-600 border-t border-gray-800 pt-3 space-y-1">
                <div>Minted: {formatTs(t.mintedAt)}</div>
                <div className="break-all">DID: {t.ownerDID}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Layout>
  )
}
