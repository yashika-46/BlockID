/**
 * Read-only DID lookups for the login page. They go through MetaMask's provider but need no
 * connected account and ask the person nothing: they are plain eth_call reads.
 */
import { ethers } from 'ethers'
import { loadContractData, getContract, getAddresses } from './contracts'

/** An error the login page explains in plain words. */
export class ChainError extends Error {
  constructor(kind, message) { super(message); this.kind = kind }
}

/**
 * The chain this deployment lives on: { provider, chainId, prefix }. Throws a ChainError
 * when MetaMask is missing, the contracts are not deployed, or MetaMask is on another network.
 */
export async function readChain() {
  if (!window.ethereum) throw new ChainError('missing', 'MetaMask was not found in this browser. Install the MetaMask extension, then reload this page.')
  try {
    await loadContractData()
  } catch {
    throw new ChainError('abis', 'The contracts are not deployed yet. Run the deploy script first (README Step 5).')
  }
  const { chainId: expected, didPrefix } = getAddresses()
  const provider = new ethers.BrowserProvider(window.ethereum)
  const chainId = Number((await provider.getNetwork()).chainId)
  if (expected && chainId !== Number(expected)) {
    throw new ChainError('chain', `MetaMask is on chain ${chainId}, but BlockID is deployed on chain ${expected}. ` +
      `Switch MetaMask to the ${expected === 31337 ? 'Hardhat Local' : 'right'} network; this page updates by itself.`)
  }
  const prefix = didPrefix || await getContract('DIDRegistry', provider).didPrefix()
  return { provider, chainId, prefix }
}

/**
 * Resolves `did` (already normalised) on-chain:
 * { did, active, controller, role } where role is the controller's RBAC role.
 */
export async function resolveDid(provider, did) {
  const [controller, doc] = await getContract('DIDRegistry', provider).resolveDID(did)
  if (Number(doc.createdAt) === 0 || !doc.active) return { did, active: false, controller: null, role: null }
  const role = Number(await getContract('RBACManager', provider).getRole(controller))
  return { did, active: true, controller: ethers.getAddress(controller), role }
}
