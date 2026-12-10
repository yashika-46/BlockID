import React, { useState, useEffect } from 'react'
import { ethers } from 'ethers'
import { useWallet } from '../context/WalletContext'
import { getContract, shortenAddress, TOKEN_TYPE, TOKEN_TYPE_NAME } from '../utils/contracts'
import { prepareMetadata, loadMetadata, publishMetadata, METADATA_BADGE } from '../utils/metadata'
import Layout from '../components/Layout'
import TxStatus from '../components/TxStatus'

/** All tokens with their on-chain state and off-chain metadata. Shared with MyAssets. */
export async function loadTokens(signer, ids) {
  const nft = getContract('AssetNFT', signer)
  const core = getContract('PlatformCore', signer)
  const list = []
  for (const id of ids) {
    try {
      const [owner, info, pendingTo, ownerDID] = await Promise.all([
        nft.ownerOf(id), nft.getTokenInfo(id), nft.pendingTransfer(id), core.ownerDIDOf(id)
      ])
      const metadata = await loadMetadata(info.cid, info.contentHash)
      list.push({
        tokenId: Number(id),
        owner,
        ownerDID,
        tokenType: Number(info.tokenType),
        cid: info.cid,
        revoked: info.revoked,
        mintedAt: info.mintedAt,
        pendingTo: pendingTo === ethers.ZeroAddress ? null : pendingTo,
        metadata,
      })
    } catch {}
  }
  return list
}

export function TokenBadges({ t }) {
  const meta = METADATA_BADGE[t.metadata.status]
  return (
    <>
      <span className="badge bg-brand-900 text-brand-200">{TOKEN_TYPE_NAME[t.tokenType]}</span>
      {t.tokenType === TOKEN_TYPE.CREDENTIAL && <span className="badge bg-gray-800 text-gray-300">Soulbound</span>}
      {t.revoked && <span className="badge bg-red-900 text-red-300">Revoked</span>}
      {t.pendingTo && <span className="badge bg-yellow-900 text-yellow-300">Transfer pending</span>}
      <span className={meta.className}>{meta.label}</span>
    </>
  )
}

export default function Assets() {
  const { signer } = useWallet()
  const [form, setForm] = useState({ kind: 'CREDENTIAL', to: '', name: '', description: '', category: 'Certificate' })
  const [txStatus, setTxStatus] = useState({})
  const [tokens, setTokens] = useState([])
  const [loading, setLoading] = useState(false)

  async function refresh() {
    setLoading(true)
    try {
      const nft = getContract('AssetNFT', signer)
      const total = Number(await nft.totalSupply())
      setTokens(await loadTokens(signer, [...Array(total).keys()]))
    } catch {}
    setLoading(false)
  }

  useEffect(() => { if (signer) refresh() }, [signer])

  async function handleMint(e) {
    e.preventDefault()
    setTxStatus({ status: 'pending' })
    try {
      const { json, cid, contentHash } = prepareMetadata({
        name: form.name, description: form.description, category: form.category, tokenType: form.kind
      })
      // Publish the public metadata to the backend's content-addressed store, so the
      // verifier and other browsers can read it. Needs a signed-in Manager or Admin.
      const stored = await publishMetadata(json)
      if (stored.cid !== cid) throw new Error('Backend computed a different CID; not minting')
      const core = getContract('PlatformCore', signer)
      const fn = form.kind === 'CREDENTIAL' ? 'mintCredential' : 'mintAsset'
      const tx = await core[fn](form.to, cid, contentHash)
      await tx.wait()
      setTxStatus({ status: 'success', hash: tx.hash })
      refresh()
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  async function act(fn, tokenId) {
    try {
      const core = getContract('PlatformCore', signer)
      const tx = await core[fn](tokenId)
      await tx.wait()
      refresh()
    } catch (e) {
      setTxStatus({ status: null, error: e.reason || e.message })
    }
  }

  const pending = tokens.filter(t => t.pendingTo && !t.revoked)

  return (
    <Layout>
      <h1 className="text-2xl font-bold text-white mb-6">Credentials and Assets</h1>

      <div className="grid md:grid-cols-3 gap-6 mb-8">
        <div className="card md:col-span-1">
          <h2 className="font-semibold text-white mb-1">Issue a Token</h2>
          <p className="text-xs text-gray-500 mb-4">
            Credentials are soulbound and never move. Assets move only when the owner asks and a Manager approves.
            Only the metadata CID and hash go on-chain.
          </p>
          <form onSubmit={handleMint} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Kind</label>
              <select className="input" value={form.kind}
                onChange={e => setForm(x => ({ ...x, kind: e.target.value }))}>
                <option value="CREDENTIAL">Credential (soulbound)</option>
                <option value="ASSET">Asset (transferable with approval)</option>
              </select>
            </div>
            {[
              { key: 'to', label: 'Recipient Address', placeholder: '0x...' },
              { key: 'name', label: 'Name (off-chain)', placeholder: 'Security Clearance' },
              { key: 'description', label: 'Description (off-chain)', placeholder: 'Annual cert...' },
            ].map(f => (
              <div key={f.key}>
                <label className="text-xs text-gray-400 mb-1 block">{f.label}</label>
                <input className="input" placeholder={f.placeholder} value={form[f.key]}
                  onChange={e => setForm(x => ({ ...x, [f.key]: e.target.value }))}
                  required={f.key !== 'description'} />
              </div>
            ))}
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Category</label>
              <select className="input" value={form.category}
                onChange={e => setForm(x => ({ ...x, category: e.target.value }))}>
                {['Certificate', 'License', 'Document', 'Badge', 'Hardware', 'Software'].map(t => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-primary w-full">Mint</button>
          </form>
          <TxStatus status={txStatus.status} error={txStatus.error} txHash={txStatus.hash} />
        </div>

        <div className="md:col-span-2">
          {pending.length > 0 && (
            <div className="card mb-6">
              <h2 className="font-semibold text-white mb-3">Transfer Requests ({pending.length})</h2>
              <div className="space-y-2">
                {pending.map(t => (
                  <div key={t.tokenId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-gray-300">
                      #{t.tokenId} {t.metadata.data?.name || ''}: {shortenAddress(t.owner)} → {shortenAddress(t.pendingTo)}
                    </span>
                    <button onClick={() => act('approveTransfer', t.tokenId)} className="btn-primary text-xs py-1">Approve</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-white">All Tokens ({tokens.length})</h2>
            <button onClick={refresh} className="btn-secondary text-sm" disabled={loading}>
              {loading ? 'Loading…' : '↻ Refresh'}
            </button>
          </div>
          <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
            {tokens.map(t => (
              <div key={t.tokenId} className={`card ${t.revoked ? 'opacity-50' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-semibold text-white text-sm">{t.metadata.data?.name || `Token #${t.tokenId}`}</span>
                      <TokenBadges t={t} />
                    </div>
                    {t.metadata.data?.description && <div className="text-xs text-gray-400 mb-1">{t.metadata.data.description}</div>}
                    <div className="text-xs text-gray-500 font-mono break-all">Token #{t.tokenId} · Owner: {shortenAddress(t.owner)}</div>
                    <div className="text-xs text-gray-600 mt-1 break-all">DID: {t.ownerDID}</div>
                    <div className="text-xs text-gray-600 mt-1 break-all">ipfs://{t.cid}</div>
                  </div>
                  {!t.revoked && (
                    <button onClick={() => act('revokeToken', t.tokenId)} className="btn-danger text-xs py-1 shrink-0">Revoke</button>
                  )}
                </div>
              </div>
            ))}
            {tokens.length === 0 && !loading && (
              <div className="text-gray-500 text-sm text-center py-8">No tokens minted yet.</div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  )
}
