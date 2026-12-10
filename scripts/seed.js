const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const signers = await hre.ethers.getSigners();
  const [admin, manager, auditor, user1, user2] = signers;

  const addrs = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../frontend/src/abis/addresses.json"))
  );

  const DIDRegistry = await hre.ethers.getContractAt("DIDRegistry", addrs.DIDRegistry);
  const RBACManager = await hre.ethers.getContractAt("RBACManager", addrs.RBACManager);
  const PlatformCore = await hre.ethers.getContractAt("PlatformCore", addrs.PlatformCore);

  console.log("Seeding demo data...");

  for (const [signer, label] of [
    [admin, "admin"],
    [manager, "manager"],
    [auditor, "auditor"],
    [user1, "user1"],
    [user2, "user2"]
  ]) {
    const pubKey = `0x${signer.address.slice(2).padStart(128, "0")}`;
    await DIDRegistry.connect(signer).registerDID(pubKey, `https://example.com/${label}`);
    console.log(`DID registered: ${label} (${signer.address})`);
  }

  await RBACManager.connect(admin).assignRole(manager.address, 1);
  await RBACManager.connect(admin).assignRole(auditor.address, 2);
  await RBACManager.connect(admin).assignRole(user1.address, 3);
  await RBACManager.connect(admin).assignRole(user2.address, 3);
  console.log("Roles assigned");

  const assets = [
    { name: "Security Certificate Alpha", description: "Annual security certification", type: "Certificate", to: user1 },
    { name: "Access License Beta", description: "Level-2 access license", type: "License", to: user1 },
    { name: "Identity Document Gamma", description: "Verified identity document", type: "Document", to: user2 },
    { name: "Audit Token Delta", description: "Audit rights token", type: "Token", to: auditor }
  ];

  for (const asset of assets) {
    await PlatformCore.connect(admin).mintAndAllocateAsset(
      asset.to.address,
      asset.name,
      asset.description,
      asset.type,
      `ipfs://mock-metadata/${asset.name.toLowerCase().replace(/\s+/g, "-")}`
    );
    console.log(`Asset minted: ${asset.name} → ${asset.to.address}`);
  }

  console.log("\nSeed complete!");
  console.log("Demo accounts:");
  console.log("  Admin   :", admin.address);
  console.log("  Manager :", manager.address);
  console.log("  Auditor :", auditor.address);
  console.log("  User1   :", user1.address);
  console.log("  User2   :", user2.address);
}

main().catch((e) => { console.error(e); process.exit(1); });
