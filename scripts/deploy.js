const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { deployPlatform } = require("./lib/deployPlatform");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const { chainId } = await hre.ethers.provider.getNetwork();
  console.log(`Deploying to ${hre.network.name} (chain ${chainId}) with: ${deployer.address}`);

  const { didRegistry, rbacManager, assetNFT, credentialRegistry, platformCore, deployBlock, adminTransferDelay, constructorArgs } =
    await deployPlatform(hre.ethers, { log: console.log });

  const addresses = {
    DIDRegistry: await didRegistry.getAddress(),
    RBACManager: await rbacManager.getAddress(),
    AssetNFT: await assetNFT.getAddress(),
    CredentialRegistry: await credentialRegistry.getAddress(),
    PlatformCore: await platformCore.getAddress(),
    deployer: deployer.address,
    network: hre.network.name,
    chainId: Number(chainId),
    // The Audit page reads events from this block instead of block 0, which public
    // RPCs such as Sepolia's reject for large ranges.
    deployBlock,
    didPrefix: await didRegistry.didPrefix(),
    adminTransferDelay,
    timestamp: new Date().toISOString()
  };

  const outPath = path.join(__dirname, "../frontend/src/abis/addresses.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(addresses, null, 2));
  console.log("Addresses saved to frontend/src/abis/addresses.json");

  // A per-network record, kept for scripts/verify.js and the Safe scripts.
  const deploymentsDir = path.join(__dirname, "../deployments");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  const deploymentPath = path.join(deploymentsDir, `${hre.network.name}.json`);
  fs.writeFileSync(deploymentPath, JSON.stringify({ ...addresses, constructorArgs }, null, 2));
  console.log(`Deployment record saved to deployments/${hre.network.name}.json`);

  const contracts = ["DIDRegistry", "RBACManager", "AssetNFT", "CredentialRegistry", "PlatformCore"];
  for (const name of contracts) {
    const artifact = await hre.artifacts.readArtifact(name);
    const abiPath = path.join(__dirname, `../frontend/src/abis/${name}.json`);
    fs.writeFileSync(abiPath, JSON.stringify(artifact.abi, null, 2));
    console.log(`ABI saved: frontend/src/abis/${name}.json`);
  }

  if (hre.network.name === "sepolia") {
    console.log("\nNext: npx hardhat run scripts/verify.js --network sepolia");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
