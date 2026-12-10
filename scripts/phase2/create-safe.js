/**
 * Creates the Safe 2-of-3 multisig that will hold ADMIN.
 *
 *   npx hardhat run scripts/phase2/create-safe.js --network sepolia
 *
 * Owners come from SAFE_OWNERS (three addresses). On Sepolia the canonical Safe v1.4.1
 * factory is used, so the Safe also shows up in the Safe web app (app.safe.global).
 * Put the printed address in .env as SAFE_ADDRESS.
 */
const hre = require("hardhat");
const { createSafe } = require("../lib/safe");
const { safeOwners, explorer } = require("../lib/phase2");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const owners = await safeOwners(hre);
  if (owners.length !== 3) throw new Error(`Expected 3 Safe owners, got ${owners.length}`);

  const { safe, receipt, canonical } = await createSafe(hre.ethers, deployer, { owners, threshold: 2 });
  const address = await safe.getAddress();
  console.log(`Safe created${canonical ? " (canonical v1.4.1 factory)" : " (local Safe deployment)"}`);
  console.log("  address  :", address);
  console.log("  owners   :", (await safe.getOwners()).join(", "));
  console.log("  threshold:", (await safe.getThreshold()).toString());
  console.log("  tx       :", explorer(hre, receipt.hash));
  console.log(`\nAdd to .env:  SAFE_ADDRESS=${address}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
