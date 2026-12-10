import React, { useState, useEffect } from 'react'
import { useWallet } from '../context/WalletContext'
import { getContract, shortenAddress } from '../utils/contracts'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'

export default function Assets() {
  const { signer } = useWallet()
  const [form, setForm] = useState({ to: '', name: '', description: '', assetType: 'Certificate', tokenURI: '' })
  const [txStatus, setTxStatus] = useState({})
  const [assets, setAssets] = useState([])
  const [loadingAssets, setLoadingAssets] = useState(false)

  async function loadAllAssets() {
    setLoadingAssets(true)
    try {
      const nft = getContract('AssetNFT', signer)
      const total = Number(await nft.totalSupply())
      const list = []
      for (let i = 0; i < total; i++) {
        try {
          const [owner, meta] = await Promise.all([nft.ownerOf(i), nft.getAssetMetadata(i)])
          list.push({ tokenId: i, owner, meta })
        } catch {}
      }
      setAssets(list)
    } catch {}
    setLoadingAssets(false)
  }

  useEffect(() => { if (signer) loadAllAssets() }, [signer])

  async function handleMint(e) {
    e.preventDefault()
    setTxStatus({ status: 'pending' })
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.mintAndAllocateAsset(
        form.to, form.name, form.description, form.assetType,
        form.tokenURI || `ipfs://mock/${Date.now()}`
      )
      await tx.wait()
      setTxStatus({ status: 'success', hash: tx.hash })
      loadAllAssets()
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  async function handleRevoke(tokenId) {
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core.revokeAsset(tokenId)
      await tx.wait()
      loadAllAssets()
    } catch (e) {
      alert(e.reason || e.message)
    }
  }

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">Asset Management</h1>

      <div className="grid md:grid-cols-3 gap-6 mb-8">
        <div className="card md:col-span-1">
          <h2 className="font-semibold text-white mb-4">Mint New Asset</h2>
          <form onSubmit={handleMint} className="space-y-3">
            {[
              { key: 'to', label: 'Recipient Address', placeholder: '0x...' },
              { key: 'name', label: 'Asset Name', placeholder: 'Security Certificate' },
              { key: 'description', label: 'Description', placeholder: 'Annual cert...' },
              { key: 'tokenURI', label: 'Token URI (optional)', placeholder: 'ipfs://...' },
            ].map(f => (
              <div key={f.key}>
                <label className="text-xs text-gray-400 mb-1 block">{f.label}</label>
                <input className="input" placeholder={f.placeholder} value={form[f.key]}
                  onChange={e => setForm(x => ({ ...x, [f.key]: e.target.value }))}
                  required={f.key !== 'tokenURI'} />
              </div>
            ))}
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Asset Type</label>
              <select className="input" value={form.assetType}
                onChange={e => setForm(x => ({ ...x, assetType: e.target.value }))}>
                {['Certificate', 'License', 'Document', 'Token', 'Badge'].map(t => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-primary w-full">Mint &amp; Allocate</button>
          </form>
          <TxStatus status={txStatus.status} error={txStatus.error} txHash={txStatus.hash} />
        </div>

        <div className="md:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-white">All Assets ({assets.length})</h2>
            <button onClick={loadAllAssets} className="btn-secondary text-sm" disabled={loadingAssets}>
              {loadingAssets ? 'Loading…' : '↻ Refresh'}
            </button>
          </div>
          <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
            {assets.map(a => (
              <div key={a.tokenId} className={`card ${a.meta.revoked ? 'opacity-50' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold text-white text-sm">{a.meta.name}</span>
                      <span className="badge bg-brand-900 text-brand-200">{a.meta.assetType}</span>
                      {a.meta.revoked && <span className="badge bg-red-900 text-red-300">Revoked</span>}
                    </div>
                    <div className="text-xs text-gray-400 mb-1">{a.meta.description}</div>
                    <div className="text-xs text-gray-500 font-mono break-all">Token #{a.tokenId} · Owner: {shortenAddress(a.owner)}</div>
                    <div className="text-xs text-gray-600 mt-1 break-all">DID: {a.meta.ownerDID}</div>
                  </div>
                  {!a.meta.revoked && (
                    <button onClick={() => handleRevoke(a.tokenId)} className="btn-danger text-xs py-1 shrink-0">Revoke</button>
                  )}
                </div>
              </div>
            ))}
            {assets.length === 0 && !loadingAssets && (
              <div className="text-gray-500 text-sm text-center py-8">No assets minted yet.</div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  )
}
