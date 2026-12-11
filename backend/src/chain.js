/**
 * Read-only access to the deployed contracts. The backend never holds a key and never
 * sends a transaction: it reads roles and DIDs live, and reads events for the indexer.
 */
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ABI_DIR = path.join(__dirname, "../../frontend/src/abis");

const Role = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 };
const ROLE_NAME = ["ADMIN", "MANAGER", "AUDITOR", "USER", "NONE"];

// Must match PlatformCore.AuditAction, in order.
const AUDIT_ACTIONS = [
  "DID_REGISTERED", "DID_UPDATED", "DID_REVOKED",
  "KEY_ROTATED", "GUARDIANS_SET", "RECOVERY_APPROVED", "DID_RECOVERED",
  "ROLE_ASSIGNED", "ROLE_REVOKED", "ROLE_MOVED",
  "ADMIN_TRANSFER_STARTED", "ADMIN_TRANSFER_CANCELED", "ADMIN_TRANSFERRED",
  "CREDENTIAL_MINTED", "ASSET_MINTED",
  "TRANSFER_REQUESTED", "TRANSFER_CANCELED", "TRANSFER_APPROVED", "TOKEN_REVOKED",
  "PLATFORM_PAUSED", "PLATFORM_UNPAUSED",
  "VC_ANCHORED", "VC_REVOKED"
];

const NO_TOKEN = ethers.MaxUint256;

/** Addresses and ABIs written by scripts/deploy.js into frontend/src/abis. */
function loadDeployment(abiDir = ABI_DIR) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(abiDir, `${name}.json`), "utf8"));
  return {
    addresses: read("addresses"),
    abis: {
      DIDRegistry: read("DIDRegistry"),
      RBACManager: read("RBACManager"),
      AssetNFT: read("AssetNFT"),
      CredentialRegistry: read("CredentialRegistry"),
      PlatformCore: read("PlatformCore")
    }
  };
}

/**
 * @param provider an ethers v6 provider (JsonRpcProvider for the server, the Hardhat
 *                 provider in tests)
 * @param deployment { addresses, abis }
 */
function createChain(provider, deployment) {
  const { addresses, abis } = deployment;
  const contract = (name) => new ethers.Contract(addresses[name], abis[name], provider);
  const didRegistry = contract("DIDRegistry");
  const rbacManager = contract("RBACManager");
  const assetNFT = contract("AssetNFT");
  const platformCore = contract("PlatformCore");
  const credentialRegistry = contract("CredentialRegistry");

  /** The caller's standing, read live from the chain (never trusted from a token). */
  async function standingOf(address) {
    const [role, hasDID, isAdmin] = await Promise.all([
      rbacManager.getRole(address),
      didRegistry.hasDID(address),
      rbacManager.isAdmin(address)
    ]);
    const r = Number(role);
    return { address, role: r, roleName: ROLE_NAME[r], hasDID, isAdmin };
  }

  /**
   * Resolves a DID string on-chain: { did, exists, active, controller }. DID strings are
   * stored in lowercase hex, so the lookup is exact; callers normalise first.
   */
  async function resolveDid(did) {
    const [controller, doc] = await didRegistry.resolveDID(did);
    const exists = Number(doc.createdAt) > 0;
    return {
      did,
      exists,
      active: exists && Boolean(doc.active),
      controller: exists ? ethers.getAddress(controller) : null
    };
  }

  /** The DID string `address` currently controls, or null. */
  async function didOf(address) {
    if (!(await didRegistry.hasDID(address))) return null;
    return (await didRegistry.getDIDDocument(address)).did;
  }

  async function chainId() {
    return Number((await provider.getNetwork()).chainId);
  }

  /** Time of the latest block: the clock credentials are judged by. */
  async function now() {
    const block = await provider.getBlock("latest");
    return new Date(Number(block.timestamp) * 1000);
  }

  return {
    provider,
    addresses,
    didRegistry,
    rbacManager,
    assetNFT,
    credentialRegistry,
    platformCore,
    standingOf,
    resolveDid,
    didOf,
    chainId,
    now,
    deployBlock: Number(addresses.deployBlock || 0)
  };
}

module.exports = { loadDeployment, createChain, Role, ROLE_NAME, AUDIT_ACTIONS, NO_TOKEN };
