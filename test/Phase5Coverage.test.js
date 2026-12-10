const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform, Role } = require("./helpers/fixtures");
const { prepareMetadata } = require("../scripts/lib/metadata");

/** Views that no earlier test reached, found by solidity-coverage in Phase 5. */
describe("Phase 5 coverage gaps (views)", function () {
  it("RBACManager.getRoleMemberCount counts members and rejects NONE", async function () {
    const { rbacManager } = await loadFixture(seededPlatform);
    expect(await rbacManager.getRoleMemberCount(Role.ADMIN)).to.equal(1n);
    expect(await rbacManager.getRoleMemberCount(Role.USER)).to.equal(2n);
    await expect(rbacManager.getRoleMemberCount(Role.NONE)).to.be.revertedWith("RBACManager: NONE has no members");
    expect(await rbacManager.roleName(Role.NONE)).to.equal("NONE");
  });

  it("DIDRegistry.recoveryRound moves on when guardians change", async function () {
    const { platformCore, didRegistry, user, other, outsider, admin } = await loadFixture(seededPlatform);
    expect(await didRegistry.recoveryRound(user.address)).to.equal(0n);
    await platformCore.connect(user).setGuardians([other.address, outsider.address, admin.address]);
    expect(await didRegistry.recoveryRound(user.address)).to.equal(1n);
  });

  it("PlatformCore.getAssetsByOwner lists a holder's tokens", async function () {
    const { platformCore, manager, user } = await loadFixture(seededPlatform);
    const m = prepareMetadata({ name: "Laptop", tokenType: "ASSET" });
    await platformCore.connect(manager).mintAsset(user.address, m.cid, m.contentHash);
    await platformCore.connect(manager).mintCredential(user.address, m.cid, m.contentHash);
    expect(await platformCore.getAssetsByOwner(user.address)).to.deep.equal([0n, 1n]);
  });
});
