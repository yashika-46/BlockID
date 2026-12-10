import { ethers } from 'ethers'

/**
 * Token metadata stays off-chain (finding F9). AssetNFT stores only the IPFS CID of the
 * metadata JSON and its keccak256 hash.
 *
 * Browser copy of scripts/lib/metadata.js; keep them in step. The CID is the one IPFS gives
 * a small raw file (CIDv1, raw codec, sha2-256, base32), computed locally, so minting needs
 * no IPFS node or API key. The JSON is published to the backend's content-addressed store
 * (served at /ipfs/<cid>, like an IPFS gateway); seed.js also writes it to
 * frontend/public/ipfs/<cid>.json. The same bytes can be pinned to IPFS later and keep the CID.
 */
import { api } from './api'

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'
const STORE_PREFIX = 'blockid:ipfs:'

function base32(bytes) {
  let out = ''
  let bits = 0
  let value = 0
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

export function buildMetadata({ name, description = '', category = '', tokenType }) {
  if (!name) throw new Error('Name is required')
  return JSON.stringify({ name, description, category, tokenType })
}

export function cidFor(bytes) {
  const digest = ethers.getBytes(ethers.sha256(bytes))
  return 'b' + base32(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...digest]))
}

/** { json, cid, contentHash } for minting; also keeps the JSON in this browser. */
export function prepareMetadata(fields) {
  const json = buildMetadata(fields)
  const bytes = ethers.toUtf8Bytes(json)
  const cid = cidFor(bytes)
  try { localStorage.setItem(STORE_PREFIX + cid, json) } catch {}
  return { json, cid, contentHash: ethers.keccak256(bytes) }
}

/** Uploads metadata JSON to the backend store; returns { cid, contentHash }. */
export async function publishMetadata(json) {
  return api('/api/metadata', { method: 'POST', body: { json } })
}

/**
 * Loads a token's metadata and checks it against the on-chain hash.
 * status: 'verified' (hash matches), 'tampered' (found but hash differs) or 'unavailable'.
 */
export async function loadMetadata(cid, contentHash) {
  let json = null
  try { json = localStorage.getItem(STORE_PREFIX + cid) } catch {}
  if (json === null) {
    try {
      const res = await fetch(`/ipfs/${cid}.json`)
      // The dev server answers unknown paths with index.html, so insist on JSON.
      if (res.ok && (res.headers.get('content-type') || '').includes('json')) json = await res.text()
    } catch {}
  }
  if (json === null) return { data: null, status: 'unavailable' }
  const ok = ethers.keccak256(ethers.toUtf8Bytes(json)) === contentHash
  let data = null
  try { data = JSON.parse(json) } catch {}
  return { data, status: ok ? 'verified' : 'tampered' }
}

export const METADATA_BADGE = {
  verified: { label: 'Metadata verified', className: 'badge bg-green-900 text-green-300' },
  tampered: { label: 'Metadata hash mismatch', className: 'badge bg-red-900 text-red-300' },
  unavailable: { label: 'Metadata not available', className: 'badge bg-gray-800 text-gray-400' },
}
