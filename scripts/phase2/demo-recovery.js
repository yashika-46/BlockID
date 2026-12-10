/**
 * Phase 2 gate demo: a lost key recovered by 2 of 3 guardians, then the role re-pointed.
 *
 *   npx hardhat run scripts/phase2/demo-recovery.js --network sepolia
 *
 * Accounts (getSigners order): #0 deployer, #1 user, #2-#4 guardians, #5 new wallet.
 * On a local node, Hardhat accounts #11-#15 are used instead so the seeded demo
 * accounts are left alone. On Sepolia these are PRIVATE_KEY followed by the five
 * DEMO_PRIVATE_KEYS, each funded
 * with a little Sepolia ETH. The user's role is granted by whoever is admin: the deployer
 * before the Safe handover, or the Safe (SAFE_ADDRESS + SAFE_SIGNER_KEYS) after it.
 */
const hre = require("hardhat");
const { execSafeTransaction, safeAt } = require("../lib/safe");
const { isLocal, loadPlatform, safeSigners, explorer } = require("../lib/phase2");

async function main() {
  const all = await hre.ethers.getSigners();
  const signers = isLocal(hre) ? [all[0], ...all.slice(11, 16)] : all;
  if (signers.length < 6) {
    throw new Error(`Need 6 accounts (deployer, user, 3 guardians, new wallet); have ${signers.length}. Fill DEMO_PRIVATE_KEYS.`);
  }
  const [deployer, user, g1, g2, g3, newWallet] = signers;
  const { platformCore, didRegistry, rbacManager } = await loadPlatform(hre);
  const log = (label, tx) => console.log(label.padEnd(36), explorer(hre, tx.hash));

  if (!(await didRegistry.hasDID(user.address))) {
    log("1. user registers DID", await (await platformCore.connect(user).registerIdentity("demo-user", "")).wait());
  }
  if ((await rbacManager.getRole(user.address)) === 4n) {
    const admin = await rbacManager.admin();
    if (admin === deployer.address) {
      log("2. admin grants USER", await (await platformCore.connect(deployer).assignRole(user.address, 3)).wait());
    } else {
      const safe = safeAt(hre.ethers, admin, deployer);
      const data = platformCore.interface.encodeFunctionData("assignRole", [user.address, 3]);
      log("2. Safe (2 of 3) grants USER", await execSafeTransaction(safe, { to: await platformCore.getAddress(), data }, await safeSigners(hre), deployer));
    }
  }
  const did = (await didRegistry.getDIDDocument(user.address)).did;
  console.log("   DID:", did);

  log("3. user sets 3 guardians", await (await platformCore.connect(user).setGuardians([g1.address, g2.address, g3.address])).wait());
  console.log("   ... the user loses their key ...");
  log("4. guardian 1 approves recovery", await (await platformCore.connect(g1).approveRecovery(user.address, newWallet.address)).wait());
  log("5. guardian 2 approves (executes)", await (await platformCore.connect(g2).approveRecovery(user.address, newWallet.address)).wait());
  console.log("   old key role now:", await rbacManager.roleName(await rbacManager.getRole(user.address)));
  log("6. new wallet reclaims role", await (await platformCore.connect(newWallet).reclaimRole(user.address)).wait());

  const doc = await didRegistry.getDIDDocument(newWallet.address);
  console.log("\nDID", doc.did, "now controlled by", doc.controller);
  console.log("new wallet role:", await rbacManager.roleName(await rbacManager.getRole(newWallet.address)));
  console.log("old key retired:", await didRegistry.isRetired(user.address));
}

main().catch((e) => { console.error(e); process.exit(1); });
