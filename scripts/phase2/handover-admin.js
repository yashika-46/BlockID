/**
 * Hands the single ADMIN role from the deployer key to the Safe, in two delayed steps.
 *
 *   STEP=begin  npx hardhat run scripts/phase2/handover-admin.js --network sepolia
 *     (wait ADMIN_TRANSFER_DELAY_SECONDS, 1 hour by default)
 *   STEP=accept npx hardhat run scripts/phase2/handover-admin.js --network sepolia
 *   STEP=status npx hardhat run scripts/phase2/handover-admin.js --network sepolia
 *
 * begin  : the deployer calls PlatformCore.beginAdminTransfer(SAFE_ADDRESS).
 * accept : the Safe (2 owner signatures from SAFE_SIGNER_KEYS) registers its DID through
 *          PlatformCore if needed, then calls PlatformCore.acceptAdminTransfer().
 * Both steps go through PlatformCore (Phase 1), so each writes an AuditEntry.
 * On a local network, STEP=accept skips the wait by advancing time.
 */
const hre = require("hardhat");
const { execSafeTransaction } = require("../lib/safe");
const { isLocal, loadPlatform, safeSigners, loadSafe, explorer } = require("../lib/phase2");

async function status(rbacManager, didRegistry, safeAddress) {
  const pending = await rbacManager.pendingAdmin();
  const after = Number(await rbacManager.pendingAdminAcceptAfter());
  console.log("admin           :", await rbacManager.admin());
  console.log("pending admin   :", pending === hre.ethers.ZeroAddress ? "none" : pending);
  if (after) console.log("can accept after:", new Date(after * 1000).toISOString());
  console.log("Safe has a DID  :", await didRegistry.hasDID(safeAddress));
}

async function main() {
  const step = (process.env.STEP || "status").toLowerCase();
  const [deployer] = await hre.ethers.getSigners();
  const { rbacManager, didRegistry, platformCore } = await loadPlatform(hre);
  const safe = await loadSafe(hre, deployer);
  const safeAddress = await safe.getAddress();

  if (step === "begin") {
    const tx = await platformCore.connect(deployer).beginAdminTransfer(safeAddress);
    await tx.wait();
    console.log("Admin transfer started:", explorer(hre, tx.hash));
  } else if (step === "accept") {
    const signers = await safeSigners(hre);
    if (isLocal(hre)) {
      const after = Number(await rbacManager.pendingAdminAcceptAfter());
      const now = (await hre.ethers.provider.getBlock("latest")).timestamp;
      if (after > now) {
        await hre.network.provider.send("evm_increaseTime", [after - now]);
        await hre.network.provider.send("evm_mine");
        console.log(`(local) advanced time by ${after - now}s`);
      }
    }
    if (!(await didRegistry.hasDID(safeAddress))) {
      const data = platformCore.interface.encodeFunctionData("registerIdentity", [`safe:${safeAddress}`, ""]);
      const r = await execSafeTransaction(safe, { to: await platformCore.getAddress(), data }, signers, deployer);
      console.log("Safe registered its DID:", explorer(hre, r.hash));
    }
    const data = platformCore.interface.encodeFunctionData("acceptAdminTransfer");
    const r = await execSafeTransaction(safe, { to: await platformCore.getAddress(), data }, signers, deployer);
    console.log("Safe accepted the admin role:", explorer(hre, r.hash));
  } else if (step !== "status") {
    throw new Error(`Unknown STEP "${step}". Use begin, accept or status.`);
  }
  await status(rbacManager, didRegistry, safeAddress);
}

main().catch((e) => { console.error(e); process.exit(1); });
