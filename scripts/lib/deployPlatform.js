/**
 * Deploys and wires the five BlockID contracts. Shared by scripts/deploy.js and the
 * test fixture, so tests run against exactly the configuration that gets deployed.
 *
 * Wiring: PlatformCore is set once as `core` on DIDRegistry, RBACManager, AssetNFT and
 * CredentialRegistry. Those four accept state changes only from it, so every action goes through
 * PlatformCore and its AuditEntry trail. PlatformCore is NOT given any RBAC role or DID.
 */
const DEFAULT_ADMIN_TRANSFER_DELAY = 60 * 60; // 1 hour

function adminTransferDelayFromEnv() {
  const raw = process.env.ADMIN_TRANSFER_DELAY_SECONDS;
  if (raw === undefined || raw === "") return DEFAULT_ADMIN_TRANSFER_DELAY;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`ADMIN_TRANSFER_DELAY_SECONDS must be a whole number of seconds, got "${raw}"`);
  }
  return value;
}

async function deployPlatform(
  ethers,
  { log = () => {}, adminTransferDelay = adminTransferDelayFromEnv() } = {}
) {
  const [deployer] = await ethers.getSigners();

  const didRegistry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
  await didRegistry.waitForDeployment();
  // First block of the deployment, so the frontend can read events from here instead of 0.
  const deployBlock = (await didRegistry.deploymentTransaction().wait()).blockNumber;
  const didAddr = await didRegistry.getAddress();
  log("DIDRegistry:", didAddr);

  const rbacManager = await (await ethers.getContractFactory("RBACManager")).deploy(
    didAddr,
    adminTransferDelay
  );
  await rbacManager.waitForDeployment();
  const rbacAddr = await rbacManager.getAddress();
  log("RBACManager:", rbacAddr, `(admin transfer delay ${adminTransferDelay}s)`);

  const assetNFT = await (await ethers.getContractFactory("AssetNFT")).deploy();
  await assetNFT.waitForDeployment();
  const nftAddr = await assetNFT.getAddress();
  log("AssetNFT:", nftAddr);

  const credentialRegistry = await (await ethers.getContractFactory("CredentialRegistry")).deploy();
  await credentialRegistry.waitForDeployment();
  const vcAddr = await credentialRegistry.getAddress();
  log("CredentialRegistry:", vcAddr);

  const platformCore = await (await ethers.getContractFactory("PlatformCore")).deploy(
    didAddr,
    rbacAddr,
    nftAddr,
    vcAddr
  );
  await platformCore.waitForDeployment();
  const coreAddr = await platformCore.getAddress();
  log("PlatformCore:", coreAddr);

  await (await didRegistry.setCore(coreAddr)).wait();
  await (await rbacManager.setCore(coreAddr)).wait();
  await (await assetNFT.setCore(coreAddr)).wait();
  await (await credentialRegistry.setCore(coreAddr)).wait();
  log("PlatformCore set as the only writer of DIDRegistry, RBACManager, AssetNFT and CredentialRegistry");

  // Fail loudly if the wiring did not land as expected (for example, if someone
  // front-ran a setter on a public network).
  const checks = [
    ["DIDRegistry.core", await didRegistry.core()],
    ["RBACManager.core", await rbacManager.core()],
    ["AssetNFT.core", await assetNFT.core()],
    ["CredentialRegistry.core", await credentialRegistry.core()]
  ];
  for (const [label, value] of checks) {
    if (value.toLowerCase() !== coreAddr.toLowerCase()) {
      throw new Error(`Wiring check failed: ${label} is ${value}, expected ${coreAddr}`);
    }
  }
  if (await rbacManager.isAdmin(coreAddr)) {
    throw new Error("Wiring check failed: PlatformCore must not hold the ADMIN role");
  }

  return {
    deployer,
    didRegistry,
    rbacManager,
    assetNFT,
    credentialRegistry,
    platformCore,
    deployBlock,
    adminTransferDelay,
    constructorArgs: {
      DIDRegistry: [],
      RBACManager: [didAddr, adminTransferDelay],
      AssetNFT: [],
      CredentialRegistry: [],
      PlatformCore: [didAddr, rbacAddr, nftAddr, vcAddr]
    }
  };
}

module.exports = { deployPlatform, DEFAULT_ADMIN_TRANSFER_DELAY };
