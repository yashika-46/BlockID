// BlockID viva demo: rotate a DID's key to a new wallet and move its role along.
// Save as scripts/demo-rotate.js and run: npx hardhat run scripts/demo-rotate.js --network localhost
const { ethers } = require("hardhat");
const a = require("../frontend/src/abis/addresses.json");
const NAMES = ["ADMIN", "MANAGER", "AUDITOR", "USER", "NONE"];

async function main() {
  const s = await ethers.getSigners();
  const manager = s[1];
  const oldKey = s[Number(process.env.OLD || 6)];
  const newKey = s[Number(process.env.NEW || 7)];
  const core = await ethers.getContractAt("PlatformCore", a.PlatformCore);
  const rbac = await ethers.getContractAt("RBACManager", a.RBACManager);
  const did = await ethers.getContractAt("DIDRegistry", a.DIDRegistry);
  const role = async (x) => NAMES[Number(await rbac.getRole(x.address))];
  const pub = (w) => "0x" + w.address.slice(2).padStart(128, "0");

  let tx = await core.connect(manager).onboardUser(oldKey.address, 3, pub(oldKey), "");
  await tx.wait();
  console.log("1. Manager onboards employee (old key)    ", oldKey.address, "role:", await role(oldKey));

  tx = await core.connect(oldKey).rotateKey(newKey.address, pub(newKey));
  await tx.wait();
  console.log("2. Employee rotates DID key to new wallet ", newKey.address, "tx", tx.hash);
  console.log("   old key role:", await role(oldKey), " new key role:", await role(newKey));

  tx = await core.connect(newKey).reclaimRole(oldKey.address);
  await tx.wait();
  console.log("3. New wallet reclaims the role           ", "new key role:", await role(newKey));

  try {
    await (await core.connect(oldKey).registerIdentity(pub(oldKey), "")).wait();
    console.log("4. Old key registered again (should not happen)");
  } catch (e) {
    console.log("4. Old key tries to come back: REFUSED ->", (e.shortMessage || e.message).replace(/^.*reason string '|'$/g, ""));
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
