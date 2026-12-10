/**
 * Phase 2 gate demo: an admin action executed by the Safe with 2 of 3 owner signatures,
 * and the same action refused when the old deployer key tries it.
 *
 *   TARGET=0x... ROLE=USER npx hardhat run scripts/phase2/safe-admin-action.js --network sepolia
 *
 * TARGET must already have a DID. ROLE is MANAGER, AUDITOR or USER (default USER).
 */
const hre = require("hardhat");
const { execSafeTransaction } = require("../lib/safe");
const { loadPlatform, safeSigners, loadSafe, explorer } = require("../lib/phase2");

const ROLES = { MANAGER: 1, AUDITOR: 2, USER: 3 };

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const { platformCore, rbacManager } = await loadPlatform(hre);
  const safe = await loadSafe(hre, deployer);
  const target = process.env.TARGET;
  const roleName = (process.env.ROLE || "USER").toUpperCase();
  if (!target || !hre.ethers.isAddress(target)) throw new Error("Set TARGET to the address to grant a role to");
  if (!(roleName in ROLES)) throw new Error(`ROLE must be one of ${Object.keys(ROLES).join(", ")}`);

  console.log("Admin is the Safe:", (await rbacManager.admin()) === (await safe.getAddress()));

  try {
    await platformCore.connect(deployer).assignRole.staticCall(target, ROLES[roleName]);
    console.log("UNEXPECTED: the deployer key can still act as admin");
  } catch (e) {
    console.log("Deployer key alone is refused:", e.shortMessage || e.message);
  }

  const data = platformCore.interface.encodeFunctionData("assignRole", [target, ROLES[roleName]]);
  const r = await execSafeTransaction(safe, { to: await platformCore.getAddress(), data }, await safeSigners(hre), deployer);
  console.log(`Safe (2 of 3) assigned ${roleName} to ${target}:`, explorer(hre, r.hash));
  console.log("Role now:", await rbacManager.roleName(await rbacManager.getRole(target)));
}

main().catch((e) => { console.error(e); process.exit(1); });
