/**
 * Deploys and wires the four BlockID contracts. Shared by scripts/deploy.js and the
 * test fixture, so tests run against exactly the configuration that gets deployed.
 *
 * Wiring: PlatformCore becomes the DIDRegistry registrar, the RBACManager orchestrator
 * and the AssetNFT orchestrator. PlatformCore is NOT given any RBAC role or DID.
 */
async function deployPlatform(ethers, { log = () => {} } = {}) {
  const [deployer] = await ethers.getSigners();

  const didRegistry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
  await didRegistry.waitForDeployment();
  const didAddr = await didRegistry.getAddress();
  log("DIDRegistry:", didAddr);

  const rbacManager = await (await ethers.getContractFactory("RBACManager")).deploy(didAddr);
  await rbacManager.waitForDeployment();
  const rbacAddr = await rbacManager.getAddress();
  log("RBACManager:", rbacAddr);

  const assetNFT = await (await ethers.getContractFactory("AssetNFT")).deploy(rbacAddr);
  await assetNFT.waitForDeployment();
  const nftAddr = await assetNFT.getAddress();
  log("AssetNFT:", nftAddr);

  const platformCore = await (await ethers.getContractFactory("PlatformCore")).deploy(
    didAddr,
    rbacAddr,
    nftAddr
  );
  await platformCore.waitForDeployment();
  const coreAddr = await platformCore.getAddress();
  log("PlatformCore:", coreAddr);

  await (await didRegistry.setRegistrar(coreAddr)).wait();
  log("PlatformCore authorized as DIDRegistry registrar");
  await (await rbacManager.setOrchestrator(coreAddr)).wait();
  log("PlatformCore authorized as RBACManager orchestrator");
  await (await assetNFT.setOrchestrator(coreAddr)).wait();
  log("PlatformCore authorized as AssetNFT orchestrator");

  // Fail loudly if the wiring did not land as expected (for example, if someone
  // front-ran a setter on a public network).
  const checks = [
    ["DIDRegistry.registrar", await didRegistry.registrar()],
    ["RBACManager.authorizedOrchestrator", await rbacManager.authorizedOrchestrator()],
    ["AssetNFT.authorizedOrchestrator", await assetNFT.authorizedOrchestrator()]
  ];
  for (const [label, value] of checks) {
    if (value.toLowerCase() !== coreAddr.toLowerCase()) {
      throw new Error(`Wiring check failed: ${label} is ${value}, expected ${coreAddr}`);
    }
  }
  if (await rbacManager.isAdmin(coreAddr)) {
    throw new Error("Wiring check failed: PlatformCore must not hold the ADMIN role");
  }

  return { deployer, didRegistry, rbacManager, assetNFT, platformCore };
}

module.exports = { deployPlatform };
