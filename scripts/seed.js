const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { prepareMetadata } = require("./lib/metadata");

async function main() {
  const signers = await hre.ethers.getSigners();
  const [admin, manager, auditor, user1, user2] = signers;

  const addrs = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../frontend/src/abis/addresses.json"))
  );

  const DIDRegistry = await hre.ethers.getContractAt("DIDRegistry", addrs.DIDRegistry);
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
    if (await DIDRegistry.hasDID(signer.address)) {
      console.log(`DID already registered: ${label} (${signer.address})`);
      continue;
    }
    // Self-registration through PlatformCore, so each DID is created for the caller
    // and recorded in the AuditEntry trail.
    await (
      await PlatformCore.connect(signer).registerIdentity(pubKey, `https://example.com/${label}`)
    ).wait();
    console.log(`DID registered: ${label} (${signer.address})`);
  }

  // Roles go through PlatformCore so they are audited.
  await (await PlatformCore.connect(admin).assignRole(manager.address, 1)).wait();
  await (await PlatformCore.connect(admin).assignRole(auditor.address, 2)).wait();
  // A manager grants USER (permission matrix); MANAGER and AUDITOR need the admin.
  await (await PlatformCore.connect(manager).assignRole(user1.address, 3)).wait();
  await (await PlatformCore.connect(manager).assignRole(user2.address, 3)).wait();
  console.log("Roles assigned");

  // Token metadata stays off-chain (F9): the JSON is written to frontend/public/ipfs/<cid>.json,
  // which the frontend serves locally, and only its CID and keccak256 hash go on-chain.
  const ipfsDir = path.join(__dirname, "../frontend/public/ipfs");
  fs.mkdirSync(ipfsDir, { recursive: true });
  const tokens = [
    { kind: "CREDENTIAL", name: "Security Clearance Level 2", description: "Annual security certification", category: "Certificate", to: user1 },
    { kind: "CREDENTIAL", name: "Auditor Accreditation", description: "Internal audit accreditation", category: "License", to: auditor },
    { kind: "ASSET", name: "Laptop BLK-0042", description: "Company laptop", category: "Hardware", to: user1 },
    { kind: "ASSET", name: "Design Tool Licence", description: "Seat licence, transferable between staff", category: "Software", to: user2 }
  ];

  for (const t of tokens) {
    const { json, cid, contentHash } = prepareMetadata({
      name: t.name,
      description: t.description,
      category: t.category,
      tokenType: t.kind
    });
    fs.writeFileSync(path.join(ipfsDir, `${cid}.json`), json);
    const fn = t.kind === "CREDENTIAL" ? "mintCredential" : "mintAsset";
    // Minted by the manager, as in the permission matrix.
    await (await PlatformCore.connect(manager)[fn](t.to.address, cid, contentHash)).wait();
    console.log(`${t.kind} minted: ${t.name} → ${t.to.address} (ipfs://${cid})`);
  }

  // Demo asset transfer (workflow 4): user1 asks to move the laptop to user2, the manager approves.
  const user1Tokens = await PlatformCore.getAssetsByOwner(user1.address);
  const AssetNFT = await hre.ethers.getContractAt("AssetNFT", addrs.AssetNFT);
  let laptop = null;
  for (const id of user1Tokens) {
    if (!(await AssetNFT.locked(id))) laptop = id;
  }
  await (await PlatformCore.connect(user1).requestTransfer(laptop, user2.address)).wait();
  await (await PlatformCore.connect(manager).approveTransfer(laptop)).wait();
  console.log(`Asset ${laptop} transferred with manager approval: user1 → user2 (${user2.address})`);

  console.log("\nSeed complete!");
  console.log("Demo accounts:");
  console.log("  Admin   :", admin.address);
  console.log("  Manager :", manager.address);
  console.log("  Auditor :", auditor.address);
  console.log("  User1   :", user1.address);
  console.log("  User2   :", user2.address);
}

main().catch((e) => { console.error(e); process.exit(1); });
