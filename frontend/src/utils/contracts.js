import { ethers } from 'ethers'

let _addresses = null
let _abis = {}

export async function loadContractData() {
  if (_addresses) return
  try {
    const [addrMod, didMod, rbacMod, nftMod, coreMod] = await Promise.all([
      import('../abis/addresses.json'),
      import('../abis/DIDRegistry.json'),
      import('../abis/RBACManager.json'),
      import('../abis/AssetNFT.json'),
      import('../abis/PlatformCore.json'),
    ])
    _addresses = addrMod.default
    _abis = {
      DIDRegistry: didMod.default,
      RBACManager: rbacMod.default,
      AssetNFT: nftMod.default,
      PlatformCore: coreMod.default,
    }
  } catch {
    throw new Error('Contract ABIs not found. Run deploy first.')
  }
}

export function getAddresses() { return _addresses }

export function getContract(name, signerOrProvider) {
  if (!_addresses || !_abis[name]) throw new Error('Contracts not loaded')
  return new ethers.Contract(_addresses[name], _abis[name], signerOrProvider)
}

export const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 }
export const ROLE_NAME = { 0: 'ADMIN', 1: 'MANAGER', 2: 'AUDITOR', 3: 'USER', 4: 'NONE' }
export const ROLE_BADGE = { 0: 'badge-admin', 1: 'badge-manager', 2: 'badge-auditor', 3: 'badge-user', 4: 'badge-none' }

export const AUDIT_ACTION = [
  'DID Registered', 'DID Updated', 'DID Revoked',
  'Role Assigned', 'Role Revoked',
  'Asset Minted', 'Asset Allocated', 'Asset Transferred', 'Asset Revoked',
  'Role Moved'
]

export function shortenAddress(addr) {
  if (!addr) return ''
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export function formatTs(ts) {
  return new Date(Number(ts) * 1000).toLocaleString()
}
