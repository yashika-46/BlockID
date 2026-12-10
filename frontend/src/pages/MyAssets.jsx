import React, { useState, useEffect } from 'react'
import { useWallet } from '../context/WalletContext'
import { getContract, formatTs } from '../utils/contracts'
import Layout from '../components/Layout'

export default function MyAssets() {
  const { signer, account } = useWallet()
  const [assets, setAssets] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!signer || !account) return
    async function load() {
      setLoading(true)
      try {
        const nft = getContract('AssetNFT', signer)
        const ids = await nft.tokensOfOwner(account)
        const list = await Promise.all(
          ids.map(async id => {
            const meta = await nft.getAssetMetadata(id)
            const uri = await nft.tokenURI(id)
            return { tokenId: Number(id), meta, uri }
          })
        )
        setAssets(list)
      } catch {}
      setLoading(false)
    }
    load()
  }, [signer, account])

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">My Assets</h1>
      {loading ? (
        <div className="text-gray-400">Loading your assets…</div>
      ) : assets.length === 0 ? (
        <div className="card text-center py-12 text-gray-500">No assets assigned to your identity.</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {assets.map(a => (
            <div key={a.tokenId} className={`card flex flex-col ${a.meta.revoked ? 'opacity-50 border-red-800' : ''}`}>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs text-gray-500">Token #{a.tokenId}</span>
                <div className="flex gap-1">
                  <span className="badge bg-brand-900 text-brand-200">{a.meta.assetType}</span>
                  {a.meta.revoked && <span className="badge bg-red-900 text-red-300">Revoked</span>}
                </div>
              </div>
              <div className="text-4xl mb-3 text-center">
                {a.meta.assetType === 'Certificate' ? '🏆' :
                 a.meta.assetType === 'License' ? '📜' :
                 a.meta.assetType === 'Document' ? '📄' :
                 a.meta.assetType === 'Badge' ? '🏅' : '🪙'}
              </div>
              <h3 className="font-semibold text-white mb-1">{a.meta.name}</h3>
              <p className="text-gray-400 text-xs mb-3 flex-1">{a.meta.description}</p>
              <div className="text-xs text-gray-600 border-t border-gray-800 pt-3 space-y-1">
                <div>Minted: {formatTs(a.meta.mintedAt)}</div>
                <div className="break-all">DID: {a.meta.ownerDID}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Layout>
  )
}
