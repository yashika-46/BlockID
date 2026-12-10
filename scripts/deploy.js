const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  const DIDRegistry = await hre.ethers.getContractFactory("DIDRegistry");
  const didRegistry = await DIDRegistry.deploy();
  await didRegistry.waitForDeployment();
  console.log("DIDRegistry:", await didRegistry.getAddress());

  const RBACManager = await hre.ethers.getContractFactory("RBACManager");
  const rbacManager = await RBACManager.deploy(await didRegistry.getAddress());
  await rbacManager.waitForDeployment();
  console.log("RBACManager:", await rbacManager.getAddress());

  const AssetNFT = await hre.ethers.getContractFactory("AssetNFT");
  const assetNFT = await AssetNFT.deploy(await rbacManager.getAddress());
  await assetNFT.waitForDeployment();
  console.log("AssetNFT:", await assetNFT.getAddress());

  const PlatformCore = await hre.ethers.getContractFactory("PlatformCore");
  const platformCore = await PlatformCore.deploy(
    await didRegistry.getAddress(),
    await rbacManager.getAddress(),
    await assetNFT.getAddress()
  );
  await platformCore.waitForDeployment();
  console.log("PlatformCore:", await platformCore.getAddress());

  // Authorize PlatformCore to call the three contracts directly (msg.sender bypass)
  const coreAddress = await platformCore.getAddress();
  await didRegistry.setRegistrar(coreAddress);
  console.log("PlatformCore authorized as DIDRegistry registrar");
  await rbacManager.setOrchestrator(coreAddress);
  console.log("PlatformCore authorized in RBACManager");
  await assetNFT.setOrchestrator(coreAddress);
  console.log("PlatformCore authorized as AssetNFT orchestrator");

  const addresses = {
    DIDRegistry: await didRegistry.getAddress(),
    RBACManager: await rbacManager.getAddress(),
    AssetNFT: await assetNFT.getAddress(),
    PlatformCore: await platformCore.getAddress(),
    deployer: deployer.address,
    network: hre.network.name,
    timestamp: new Date().toISOString()
  };

  const outPath = path.join(__dirname, "../frontend/src/abis/addresses.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(addresses, null, 2));
  console.log("Addresses saved to frontend/src/abis/addresses.json");

  const contracts = ["DIDRegistry", "RBACManager", "AssetNFT", "PlatformCore"];
  for (const name of contracts) {
    const artifact = await hre.artifacts.readArtifact(name);
    const abiPath = path.join(__dirname, `../frontend/src/abis/${name}.json`);
    fs.writeFileSync(abiPath, JSON.stringify(artifact.abi, null, 2));
    console.log(`ABI saved: frontend/src/abis/${name}.json`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
