const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { deployPlatform } = require("./lib/deployPlatform");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  const { didRegistry, rbacManager, assetNFT, platformCore } = await deployPlatform(hre.ethers, {
    log: console.log
  });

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
