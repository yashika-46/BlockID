// BlockID viva demo: every forbidden action below must be REFUSED by the contracts.
// Save as scripts/demo-rbac.js and run: npx hardhat run scripts/demo-rbac.js --network localhost
const { ethers } = require("hardhat");
const a = require("../frontend/src/abis/addresses.json");

async function attempt(label, send) {
  try {
    const tx = await send();
    await tx.wait();
    console.log("ALLOWED  " + label);
  } catch (e) {
    const why = (e.shortMessage || e.reason || e.message).replace(/^.*reason string '|'$/g, "");
    console.log("REFUSED  " + label + "\n         -> " + why);
  }
}

async function main() {
  const [admin, manager, auditor, user1, user2] = await ethers.getSigners();
  const core = await ethers.getContractAt("PlatformCore", a.PlatformCore);
  const rbac = await ethers.getContractAt("RBACManager", a.RBACManager);
  const nft = await ethers.getContractAt("AssetNFT", a.AssetNFT);
  const h = ethers.id("demo");

  console.log("\n1. Going around PlatformCore (audit bypass)");
  await attempt("Admin calls RBACManager.assignRole directly", () => rbac.connect(admin).assignRole(admin.address, user1.address, 1));
  await attempt("Admin calls AssetNFT.mint directly", () => nft.connect(admin).mint(admin.address, 1, "x", h, admin.address));

  console.log("\n2. Doing more than your role allows");
  await attempt("Manager makes User2 an AUDITOR", () => core.connect(manager).assignRole(user2.address, 2));
  await attempt("Auditor revokes User1's role", () => core.connect(auditor).revokeRole(user1.address));
  await attempt("User1 mints an asset for themself", () => core.connect(user1).mintAsset(user1.address, "x", h));
  await attempt("User2 approves a transfer (only Managers may)", () => core.connect(user2).approveTransfer(3));

  console.log("\n3. Moving a soulbound credential");
  await attempt("User1 sends credential #0 with standard ERC-721 transferFrom", () => nft.connect(user1).transferFrom(user1.address, user2.address, 0));
  console.log("   credential #0 locked():", await nft.locked(0));
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
