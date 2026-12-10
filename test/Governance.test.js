const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { deployedPlatform, Role, AuditAction } = require("./helpers/fixtures");

const CID = "bafkreidemo";
const HASH = ethers.id("demo metadata");
const { createSafe, execSafeTransaction } = require("../scripts/lib/safe");

const NO_TOKEN = ethers.MaxUint256;

/**
 * Phase 2 gate, as automated tests: admin actions only via a Safe 2-of-3, and a lost key
 * recovered by 2 of 3 guardians.
 */
describe("Phase 2 governance", function () {
  async function safeAdminPlatform() {
    const ctx = await deployedPlatform();
    const signers = await ethers.getSigners();
    const [owner1, owner2, owner3, notOwner] = signers.slice(8, 12);
    const { safe } = await createSafe(ethers, ctx.admin, {
      owners: [owner1.address, owner2.address, owner3.address],
      threshold: 2,
      saltNonce: 1
    });
    const safeAddress = await safe.getAddress();
    const coreAddress = await ctx.platformCore.getAddress();

    // The Safe registers its own DID through PlatformCore (a 2-of-3 Safe transaction).
    await execSafeTransaction(
      safe,
      { to: coreAddress, data: ctx.platformCore.interface.encodeFunctionData("registerIdentity", ["safe-2-of-3", ""]) },
      [owner1, owner2],
      ctx.admin
    );

    // Step 1: the deployer starts the handover. Step 2: after the delay, the Safe accepts.
    await ctx.platformCore.connect(ctx.admin).beginAdminTransfer(safeAddress);
    await time.increase(ctx.adminTransferDelay);
    await execSafeTransaction(
      safe,
      { to: coreAddress, data: ctx.platformCore.interface.encodeFunctionData("acceptAdminTransfer") },
      [owner2, owner3],
      ctx.admin
    );

    // A user with a DID to act on.
    await ctx.platformCore.connect(ctx.user).registerIdentity("0xuserkey", "");

    return { ...ctx, safe, safeAddress, coreAddress, owner1, owner2, owner3, notOwner };
  }

  describe("admin held by a Safe 2-of-3 (F7)", function () {
    it("the Safe is the only admin after the handover", async function () {
      const { rbacManager, safeAddress, admin, didRegistry } = await loadFixture(safeAdminPlatform);
      expect(await rbacManager.admin()).to.equal(safeAddress);
      expect(await rbacManager.isAdmin(safeAddress)).to.be.true;
      expect(await rbacManager.isAdmin(admin.address)).to.be.false;
      expect(await didRegistry.hasDID(safeAddress)).to.be.true;
    });

    it("an admin action goes through with 2 owner signatures and is audited with the Safe as actor", async function () {
      const { safe, safeAddress, coreAddress, platformCore, rbacManager, user, owner1, owner3, outsider } =
        await loadFixture(safeAdminPlatform);
      const data = platformCore.interface.encodeFunctionData("assignRole", [user.address, Role.MANAGER]);

      const receipt = await execSafeTransaction(safe, { to: coreAddress, data }, [owner1, owner3], outsider);
      expect(await rbacManager.getRole(user.address)).to.equal(Role.MANAGER);

      const audit = receipt.logs
        .map((log) => {
          try {
            return platformCore.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((parsed) => parsed && parsed.name === "AuditEntry");
      expect(audit.args.action).to.equal(AuditAction.ROLE_ASSIGNED);
      expect(audit.args.actor).to.equal(safeAddress);
      expect(audit.args.subject).to.equal(user.address);
    });

    it("one owner signature is not enough", async function () {
      const { safe, coreAddress, platformCore, user, owner1, outsider } = await loadFixture(safeAdminPlatform);
      const data = platformCore.interface.encodeFunctionData("assignRole", [user.address, Role.MANAGER]);
      // GS020: signatures data too short for the threshold.
      await expect(execSafeTransaction(safe, { to: coreAddress, data }, [owner1], outsider)).to.be.revertedWith(
        "GS020"
      );
    });

    it("signatures from non-owners are rejected", async function () {
      const { safe, coreAddress, platformCore, user, owner1, notOwner, outsider } =
        await loadFixture(safeAdminPlatform);
      const data = platformCore.interface.encodeFunctionData("assignRole", [user.address, Role.MANAGER]);
      // GS026: invalid owner provided.
      await expect(
        execSafeTransaction(safe, { to: coreAddress, data }, [owner1, notOwner], outsider)
      ).to.be.revertedWith("GS026");
    });

    it("the former deployer key and the Safe owners alone can no longer act as admin", async function () {
      const { platformCore, rbacManager, admin, owner1, user } = await loadFixture(safeAdminPlatform);
      await expect(platformCore.connect(admin).assignRole(user.address, Role.USER)).to.be.revertedWith(
        "RBACManager: caller cannot grant this role"
      );
      await expect(platformCore.connect(owner1).assignRole(user.address, Role.USER)).to.be.revertedWith(
        "RBACManager: caller cannot grant this role"
      );
      await expect(platformCore.connect(admin).pause()).to.be.revertedWith("PlatformCore: caller is not ADMIN");
      await expect(platformCore.connect(admin).beginAdminTransfer(admin.address)).to.be.revertedWith(
        "RBACManager: caller is not the admin"
      );
    });

    it("the Safe can hand admin on again, but only through the same delayed two-step process", async function () {
      const { safe, rbacManager, owner1, owner2, outsider, didRegistry, platformCore } =
        await loadFixture(safeAdminPlatform);
      const coreAddress = await platformCore.getAddress();
      const { safe: safe2 } = await createSafe(ethers, outsider, {
        owners: [owner1.address, owner2.address, outsider.address],
        threshold: 2,
        saltNonce: 2
      });
      const safe2Address = await safe2.getAddress();
      await execSafeTransaction(
        safe2,
        { to: await platformCore.getAddress(), data: platformCore.interface.encodeFunctionData("registerIdentity", ["safe2", ""]) },
        [owner1, owner2],
        outsider
      );
      expect(await didRegistry.hasDID(safe2Address)).to.be.true;

      await execSafeTransaction(
        safe,
        { to: coreAddress, data: platformCore.interface.encodeFunctionData("beginAdminTransfer", [safe2Address]) },
        [owner1, owner2],
        outsider
      );
      const accept = { to: coreAddress, data: platformCore.interface.encodeFunctionData("acceptAdminTransfer") };
      // GS013: the inner call reverted (delay not over).
      await expect(execSafeTransaction(safe2, accept, [owner1, owner2], outsider)).to.be.revertedWith("GS013");
      await time.increase(await rbacManager.adminTransferDelay());
      await execSafeTransaction(safe2, accept, [owner1, owner2], outsider);
      expect(await rbacManager.admin()).to.equal(safe2Address);
    });
  });

  describe("lost key recovery by 2 of 3 guardians (workflow 7)", function () {
    async function recoveredManager() {
      const ctx = await deployedPlatform();
      const { platformCore, didRegistry, admin, manager } = ctx;
      const [g1, g2, g3, newWallet] = (await ethers.getSigners()).slice(12, 16);

      await platformCore.connect(manager).registerIdentity("0xmanagerkey", "");
      await platformCore.connect(admin).assignRole(manager.address, Role.MANAGER);
      await platformCore.connect(manager).setGuardians([g1.address, g2.address, g3.address]);

      // The manager loses their key. Two guardians move the DID to a new wallet.
      await platformCore.connect(g1).approveRecovery(manager.address, newWallet.address);
      await platformCore.connect(g2).approveRecovery(manager.address, newWallet.address);

      return { ...ctx, g1, g2, g3, newWallet };
    }

    it("the lost key loses its role at once, before anything else happens", async function () {
      const { platformCore, rbacManager, manager, user } = await loadFixture(recoveredManager);
      expect(await rbacManager.getRole(manager.address)).to.equal(Role.NONE);
      await platformCore.connect(user).registerIdentity("0xuserkey", "");
      await expect(
        platformCore.connect(manager).mintCredential(user.address, CID, HASH)
      ).to.be.revertedWith("PlatformCore: caller is not ADMIN or MANAGER");
    });

    it("the new wallet reclaims the role through PlatformCore, with an audit entry", async function () {
      const { platformCore, rbacManager, didRegistry, manager, newWallet } = await loadFixture(recoveredManager);
      const did = (await didRegistry.getDIDDocument(newWallet.address)).did;

      await expect(platformCore.connect(newWallet).reclaimRole(manager.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(
          anyValue,
          AuditAction.ROLE_MOVED,
          newWallet.address,
          newWallet.address,
          NO_TOKEN,
          did,
          "MANAGER moved from retired key",
          anyValue
        );
      expect(await rbacManager.getRole(newWallet.address)).to.equal(Role.MANAGER);
      expect(did).to.equal(`did:ethr:0x7a69:${manager.address.toLowerCase()}`);
    });

    it("the new wallet can act as manager; the old key still cannot", async function () {
      const { platformCore, manager, newWallet, user } = await loadFixture(recoveredManager);
      await platformCore.connect(newWallet).reclaimRole(manager.address);
      await platformCore.connect(user).registerIdentity("0xuserkey", "");
      await platformCore.connect(newWallet).mintCredential(user.address, CID, HASH);
      await expect(
        platformCore.connect(manager).mintCredential(user.address, CID, HASH)
      ).to.be.revertedWith("PlatformCore: caller is not ADMIN or MANAGER");
    });

    it("anyone may trigger the reclaim, but the role can only land on the DID's new controller", async function () {
      const { platformCore, rbacManager, manager, newWallet, outsider } = await loadFixture(recoveredManager);
      await platformCore.connect(outsider).reclaimRole(manager.address);
      expect(await rbacManager.getRole(newWallet.address)).to.equal(Role.MANAGER);
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.NONE);
    });

    it("cannot be reclaimed twice or for a key that was never retired", async function () {
      const { platformCore, manager, newWallet, user } = await loadFixture(recoveredManager);
      await platformCore.connect(newWallet).reclaimRole(manager.address);
      await expect(platformCore.reclaimRole(manager.address)).to.be.revertedWith(
        "RBACManager: source has no active role"
      );
      await expect(platformCore.reclaimRole(user.address)).to.be.revertedWith(
        "PlatformCore: not a retired controller"
      );
    });
  });
});
