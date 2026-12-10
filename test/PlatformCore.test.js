const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { deployedPlatform, seededPlatform, Role, AuditAction } = require("./helpers/fixtures");
const { prepareMetadata } = require("../scripts/lib/metadata");

const NO_TOKEN = ethers.MaxUint256;
// Hardhat's chain ID is 31337 (0x7a69); did:ethr names non-mainnet chains by hex chain ID.
const didOf = (addr) => `did:ethr:0x7a69:${addr.toLowerCase()}`;
const meta = (name, tokenType = "ASSET") => prepareMetadata({ name, tokenType });

/** Seeded platform plus an auditor, a credential (id 0) and an asset (id 1) owned by `user`. */
async function withTokens() {
  const ctx = await seededPlatform();
  const { platformCore, admin, manager, user, outsider } = ctx;
  await platformCore.connect(outsider).registerIdentity("0xauditor", "");
  await platformCore.connect(admin).assignRole(outsider.address, Role.AUDITOR);
  const c = meta("Clearance", "CREDENTIAL");
  const a = meta("Laptop");
  await platformCore.connect(manager).mintCredential(user.address, c.cid, c.contentHash);
  await platformCore.connect(manager).mintAsset(user.address, a.cid, a.contentHash);
  return { ...ctx, auditor: outsider, credentialId: 0n, assetId: 1n };
}

describe("PlatformCore", function () {
  describe("deployment wiring", function () {
    it("gives PlatformCore no RBAC role and no DID", async function () {
      const { platformCore, rbacManager, didRegistry } = await loadFixture(deployedPlatform);
      const coreAddr = await platformCore.getAddress();
      expect(await rbacManager.getRole(coreAddr)).to.equal(Role.NONE);
      expect(await rbacManager.isAdmin(coreAddr)).to.be.false;
      expect(await didRegistry.hasDID(coreAddr)).to.be.false;
    });

    it("sets PlatformCore as core on all three base contracts, and it cannot be changed", async function () {
      const { platformCore, didRegistry, rbacManager, assetNFT, admin } = await loadFixture(deployedPlatform);
      const coreAddr = await platformCore.getAddress();
      expect(await didRegistry.core()).to.equal(coreAddr);
      expect(await rbacManager.core()).to.equal(coreAddr);
      expect(await assetNFT.core()).to.equal(coreAddr);
      await expect(didRegistry.connect(admin).setCore(admin.address)).to.be.revertedWith("DIDRegistry: core already set");
      await expect(rbacManager.connect(admin).setCore(admin.address)).to.be.revertedWith("RBACManager: core already set");
      await expect(assetNFT.connect(admin).setCore(admin.address)).to.be.revertedWith("AssetNFT: core already set");
    });
  });

  describe("identity", function () {
    it("registerIdentity creates the DID for the caller and writes DID_REGISTERED", async function () {
      const { platformCore, didRegistry, user } = await loadFixture(deployedPlatform);
      await expect(platformCore.connect(user).registerIdentity("0xuserkey", "https://user.example.com"))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.DID_REGISTERED, user.address, user.address, NO_TOKEN, didOf(user.address), "Identity registered", anyValue);
      const doc = await didRegistry.getDIDDocument(user.address);
      expect(doc.active).to.be.true;
      expect(doc.publicKey).to.equal("0xuserkey");
      expect(await didRegistry.hasDID(await platformCore.getAddress())).to.be.false;
    });

    it("reverts on a second registration or an empty key", async function () {
      const { platformCore, user, other } = await loadFixture(deployedPlatform);
      await platformCore.connect(user).registerIdentity("0xk", "");
      await expect(platformCore.connect(user).registerIdentity("0xk2", "")).to.be.revertedWith(
        "DIDRegistry: DID already registered"
      );
      await expect(platformCore.connect(other).registerIdentity("", "")).to.be.revertedWith(
        "DIDRegistry: empty public key"
      );
    });

    it("updateIdentity changes the caller's document and writes DID_UPDATED (F4)", async function () {
      const { platformCore, didRegistry, user } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(user).updateIdentity("0xnewkey", "https://new"))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.DID_UPDATED, user.address, user.address, NO_TOKEN, didOf(user.address), anyValue, anyValue);
      expect((await didRegistry.getDIDDocument(user.address)).publicKey).to.equal("0xnewkey");
    });

    it("revokeIdentity revokes the caller's DID and writes DID_REVOKED (F4)", async function () {
      const { platformCore, didRegistry, user } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(user).revokeIdentity())
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.DID_REVOKED, user.address, user.address, NO_TOKEN, didOf(user.address), "Identity revoked", anyValue);
      expect(await didRegistry.hasDID(user.address)).to.be.false;
    });

    it("the admin cannot revoke its own DID, so the admin seat is never stranded", async function () {
      const { platformCore, admin } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(admin).revokeIdentity()).to.be.revertedWith(
        "PlatformCore: admin must hand over before revoking its DID"
      );
    });

    it("an address with no DID cannot update or revoke", async function () {
      const { platformCore, outsider } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(outsider).updateIdentity("0xk", "")).to.be.revertedWith("DIDRegistry: no active DID");
      await expect(platformCore.connect(outsider).revokeIdentity()).to.be.revertedWith("DIDRegistry: no active DID");
    });

    it("key rotation and guardian changes go through PlatformCore with an audit entry", async function () {
      const { platformCore, user } = await loadFixture(seededPlatform);
      const [g1, g2, g3, newKey] = (await ethers.getSigners()).slice(12, 16);
      await expect(platformCore.connect(user).setGuardians([g1.address, g2.address, g3.address]))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.GUARDIANS_SET, user.address, user.address, NO_TOKEN, didOf(user.address), anyValue, anyValue);
      await expect(platformCore.connect(user).rotateKey(newKey.address, "0xnew"))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.KEY_ROTATED, user.address, newKey.address, NO_TOKEN, didOf(user.address), anyValue, anyValue);
    });

    it("guardian recovery writes RECOVERY_APPROVED, then DID_RECOVERED", async function () {
      const { platformCore, user } = await loadFixture(seededPlatform);
      const [g1, g2, g3, newKey] = (await ethers.getSigners()).slice(12, 16);
      await platformCore.connect(user).setGuardians([g1.address, g2.address, g3.address]);
      await expect(platformCore.connect(g1).approveRecovery(user.address, newKey.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.RECOVERY_APPROVED, g1.address, newKey.address, NO_TOKEN, didOf(user.address), anyValue, anyValue);
      await expect(platformCore.connect(g2).approveRecovery(user.address, newKey.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.DID_RECOVERED, g2.address, newKey.address, NO_TOKEN, didOf(user.address), anyValue, anyValue);
    });
  });

  describe("roles and the permission matrix", function () {
    it("the admin grants and revokes Manager, Auditor and User", async function () {
      const { platformCore, rbacManager, admin, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(outsider).registerIdentity("0xk", "");
      for (const role of [Role.MANAGER, Role.AUDITOR, Role.USER]) {
        await platformCore.connect(admin).assignRole(outsider.address, role);
        expect(await rbacManager.getRole(outsider.address)).to.equal(role);
      }
      await expect(platformCore.connect(admin).revokeRole(outsider.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ROLE_REVOKED, admin.address, outsider.address, NO_TOKEN, didOf(outsider.address), "USER revoked", anyValue);
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.NONE);
    });

    it("a manager grants and revokes User", async function () {
      const { platformCore, rbacManager, manager, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(outsider).registerIdentity("0xk", "");
      await expect(platformCore.connect(manager).assignRole(outsider.address, Role.USER))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ROLE_ASSIGNED, manager.address, outsider.address, NO_TOKEN, didOf(outsider.address), "USER", anyValue);
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.USER);
      await platformCore.connect(manager).revokeRole(outsider.address);
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.NONE);
    });

    it("a manager cannot grant Manager or Auditor", async function () {
      const { platformCore, manager, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(outsider).registerIdentity("0xk", "");
      for (const role of [Role.MANAGER, Role.AUDITOR, Role.ADMIN]) {
        await expect(platformCore.connect(manager).assignRole(outsider.address, role)).to.be.reverted;
      }
      await expect(platformCore.connect(manager).assignRole(outsider.address, Role.AUDITOR)).to.be.revertedWith(
        "RBACManager: caller cannot grant this role"
      );
    });

    it("a manager cannot demote or revoke another manager or an auditor", async function () {
      const { platformCore, admin, manager, other, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).assignRole(other.address, Role.MANAGER);
      await platformCore.connect(outsider).registerIdentity("0xk", "");
      await platformCore.connect(admin).assignRole(outsider.address, Role.AUDITOR);
      await expect(platformCore.connect(manager).assignRole(other.address, Role.USER)).to.be.revertedWith(
        "RBACManager: caller cannot change this account's role"
      );
      await expect(platformCore.connect(manager).revokeRole(other.address)).to.be.revertedWith(
        "RBACManager: caller cannot revoke this role"
      );
      await expect(platformCore.connect(manager).revokeRole(outsider.address)).to.be.revertedWith(
        "RBACManager: caller cannot revoke this role"
      );
      await expect(platformCore.connect(manager).assignRole(manager.address, Role.USER)).to.be.revertedWith(
        "RBACManager: caller cannot change this account's role"
      );
    });

    it("users and auditors cannot grant anything", async function () {
      const { platformCore, admin, user, other, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(outsider).registerIdentity("0xk", "");
      await platformCore.connect(admin).assignRole(outsider.address, Role.AUDITOR);
      await expect(platformCore.connect(user).assignRole(other.address, Role.USER)).to.be.revertedWith(
        "RBACManager: caller cannot grant this role"
      );
      await expect(platformCore.connect(outsider).revokeRole(user.address)).to.be.revertedWith(
        "RBACManager: caller cannot revoke this role"
      );
    });

    it("onboardUser registers and assigns in one transaction, for admin or manager", async function () {
      const { platformCore, didRegistry, rbacManager, manager, outsider } = await loadFixture(seededPlatform);
      const tx = platformCore.connect(manager).onboardUser(outsider.address, Role.USER, "0xnewkey", "");
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.DID_REGISTERED, manager.address, outsider.address, NO_TOKEN, didOf(outsider.address), anyValue, anyValue);
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ROLE_ASSIGNED, manager.address, outsider.address, NO_TOKEN, didOf(outsider.address), "USER", anyValue);
      expect(await didRegistry.hasDID(outsider.address)).to.be.true;
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.USER);
    });

    it("onboardUser refuses a role the caller cannot grant", async function () {
      const { platformCore, manager, user, outsider } = await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(manager).onboardUser(outsider.address, Role.MANAGER, "0xk", "")
      ).to.be.revertedWith("PlatformCore: caller cannot grant this role");
      await expect(
        platformCore.connect(user).onboardUser(outsider.address, Role.USER, "0xk", "")
      ).to.be.revertedWith("PlatformCore: caller cannot grant this role");
    });

    it("getRoleMembers lists the holders of each role", async function () {
      const { rbacManager, admin, manager, user, other } = await loadFixture(seededPlatform);
      expect(await rbacManager.getRoleMembers(Role.ADMIN)).to.deep.equal([admin.address]);
      expect(await rbacManager.getRoleMembers(Role.MANAGER)).to.deep.equal([manager.address]);
      expect([...(await rbacManager.getRoleMembers(Role.USER))]).to.have.members([user.address, other.address]);
    });
  });

  describe("revoking a DID switches its role off (F8)", function () {
    it("hasActiveRole and getRole drop to NONE as soon as the DID is revoked", async function () {
      const { platformCore, rbacManager, manager } = await loadFixture(seededPlatform);
      expect(await rbacManager.hasActiveRole(manager.address, Role.MANAGER)).to.be.true;
      await platformCore.connect(manager).revokeIdentity();
      expect(await rbacManager.hasActiveRole(manager.address, Role.MANAGER)).to.be.false;
      expect(await rbacManager.getRole(manager.address)).to.equal(Role.NONE);
    });

    it("a manager whose DID is revoked can no longer mint or grant", async function () {
      const { platformCore, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(manager).revokeIdentity();
      const m = meta("x");
      await expect(platformCore.connect(manager).mintAsset(user.address, m.cid, m.contentHash)).to.be.revertedWith(
        "PlatformCore: caller is not ADMIN or MANAGER"
      );
    });

    it("a revoked DID cannot receive tokens", async function () {
      const { platformCore, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(user).revokeIdentity();
      const m = meta("x");
      await expect(platformCore.connect(manager).mintAsset(user.address, m.cid, m.contentHash)).to.be.revertedWith(
        "PlatformCore: recipient must have a DID"
      );
    });
  });

  describe("minting", function () {
    it("a manager mints a credential and an asset, one audit entry each", async function () {
      const { platformCore, assetNFT, manager, user } = await loadFixture(seededPlatform);
      const c = meta("Clearance", "CREDENTIAL");
      await expect(platformCore.connect(manager).mintCredential(user.address, c.cid, c.contentHash))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.CREDENTIAL_MINTED, manager.address, user.address, 0, didOf(user.address), c.cid, anyValue);
      const a = meta("Laptop");
      await expect(platformCore.connect(manager).mintAsset(user.address, a.cid, a.contentHash))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ASSET_MINTED, manager.address, user.address, 1, didOf(user.address), a.cid, anyValue);
      expect(await assetNFT.balanceOf(user.address)).to.equal(2);
    });

    it("the admin can mint", async function () {
      const { platformCore, assetNFT, admin, user } = await loadFixture(seededPlatform);
      const m = meta("x");
      await platformCore.connect(admin).mintAsset(user.address, m.cid, m.contentHash);
      expect(await assetNFT.ownerOf(0)).to.equal(user.address);
    });

    it("users and auditors cannot mint", async function () {
      const { platformCore, user, auditor } = await loadFixture(withTokens);
      const m = meta("x");
      for (const signer of [user, auditor]) {
        await expect(platformCore.connect(signer).mintCredential(user.address, m.cid, m.contentHash)).to.be.revertedWith(
          "PlatformCore: caller is not ADMIN or MANAGER"
        );
      }
    });

    it("the recipient must have a DID", async function () {
      const { platformCore, manager, outsider } = await loadFixture(seededPlatform);
      const m = meta("x");
      await expect(platformCore.connect(manager).mintAsset(outsider.address, m.cid, m.contentHash)).to.be.revertedWith(
        "PlatformCore: recipient must have a DID"
      );
    });

    it("ownerDIDOf reads the owner's DID live", async function () {
      const { platformCore, user, assetId } = await loadFixture(withTokens);
      expect(await platformCore.ownerDIDOf(assetId)).to.equal(didOf(user.address));
    });
  });

  describe("asset transfer with manager approval (workflow 4)", function () {
    it("owner requests, manager approves, token moves; one audit entry per step", async function () {
      const { platformCore, assetNFT, manager, user, other, assetId } = await loadFixture(withTokens);
      await expect(platformCore.connect(user).requestTransfer(assetId, other.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.TRANSFER_REQUESTED, user.address, other.address, assetId, didOf(other.address), anyValue, anyValue);
      expect(await assetNFT.pendingTransfer(assetId)).to.equal(other.address);
      expect(await assetNFT.ownerOf(assetId)).to.equal(user.address);

      const tx = platformCore.connect(manager).approveTransfer(assetId);
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.TRANSFER_APPROVED, manager.address, other.address, assetId, didOf(other.address), anyValue, anyValue);
      await expect(tx).to.emit(assetNFT, "Transfer").withArgs(user.address, other.address, assetId);
      expect(await assetNFT.ownerOf(assetId)).to.equal(other.address);
      expect(await assetNFT.pendingTransfer(assetId)).to.equal(ethers.ZeroAddress);
      expect(await platformCore.ownerDIDOf(assetId)).to.equal(didOf(other.address));
    });

    it("a credential can never be requested for transfer (soulbound)", async function () {
      const { platformCore, user, other, credentialId } = await loadFixture(withTokens);
      await expect(platformCore.connect(user).requestTransfer(credentialId, other.address)).to.be.revertedWith(
        "AssetNFT: credentials are soulbound"
      );
    });

    it("only the owner can request or cancel", async function () {
      const { platformCore, manager, user, other, assetId } = await loadFixture(withTokens);
      await expect(platformCore.connect(other).requestTransfer(assetId, other.address)).to.be.revertedWith(
        "AssetNFT: caller is not the token owner"
      );
      await expect(platformCore.connect(manager).requestTransfer(assetId, manager.address)).to.be.revertedWith(
        "AssetNFT: caller is not the token owner"
      );
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      await expect(platformCore.connect(other).cancelTransfer(assetId)).to.be.revertedWith(
        "AssetNFT: caller is not the token owner"
      );
    });

    it("the recipient must have a DID, at request and at approval", async function () {
      const { platformCore, manager, user, other, assetId } = await loadFixture(withTokens);
      const [noDid] = (await ethers.getSigners()).slice(10, 11);
      await expect(platformCore.connect(user).requestTransfer(assetId, noDid.address)).to.be.revertedWith(
        "PlatformCore: recipient must have a DID"
      );
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      await platformCore.connect(other).revokeIdentity();
      await expect(platformCore.connect(manager).approveTransfer(assetId)).to.be.revertedWith(
        "PlatformCore: recipient must have a DID"
      );
    });

    it("users and auditors cannot approve; nobody approves their own request", async function () {
      const { platformCore, manager, user, other, auditor, assetId } = await loadFixture(withTokens);
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      for (const signer of [user, other, auditor]) {
        await expect(platformCore.connect(signer).approveTransfer(assetId)).to.be.revertedWith(
          "PlatformCore: caller is not ADMIN or MANAGER"
        );
      }
      // A manager who owns an asset cannot approve its own transfer.
      const m = meta("Manager's asset");
      await platformCore.connect(manager).mintAsset(manager.address, m.cid, m.contentHash);
      await platformCore.connect(manager).requestTransfer(2, user.address);
      await expect(platformCore.connect(manager).approveTransfer(2)).to.be.revertedWith(
        "PlatformCore: cannot approve own transfer"
      );
    });

    it("approve without a request reverts; a canceled request cannot be approved", async function () {
      const { platformCore, manager, user, other, assetId } = await loadFixture(withTokens);
      await expect(platformCore.connect(manager).approveTransfer(assetId)).to.be.revertedWith(
        "PlatformCore: no pending transfer"
      );
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      await expect(platformCore.connect(user).cancelTransfer(assetId))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.TRANSFER_CANCELED, user.address, other.address, assetId, anyValue, anyValue, anyValue);
      await expect(platformCore.connect(manager).approveTransfer(assetId)).to.be.revertedWith(
        "PlatformCore: no pending transfer"
      );
    });

    it("a revoked asset cannot be requested, and revoking clears a pending request", async function () {
      const { platformCore, assetNFT, manager, user, other, assetId } = await loadFixture(withTokens);
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      await platformCore.connect(manager).revokeToken(assetId);
      expect(await assetNFT.pendingTransfer(assetId)).to.equal(ethers.ZeroAddress);
      await expect(platformCore.connect(manager).approveTransfer(assetId)).to.be.revertedWith(
        "PlatformCore: no pending transfer"
      );
      await expect(platformCore.connect(user).requestTransfer(assetId, other.address)).to.be.revertedWith(
        "AssetNFT: token is revoked"
      );
    });
  });

  describe("revokeToken", function () {
    it("a manager revokes; the token is flagged, not burned", async function () {
      const { platformCore, assetNFT, manager, user, credentialId } = await loadFixture(withTokens);
      await expect(platformCore.connect(manager).revokeToken(credentialId))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.TOKEN_REVOKED, manager.address, user.address, credentialId, didOf(user.address), "Token revoked", anyValue);
      expect(await assetNFT.isRevoked(credentialId)).to.be.true;
      expect(await assetNFT.ownerOf(credentialId)).to.equal(user.address);
      await expect(platformCore.connect(manager).revokeToken(credentialId)).to.be.revertedWith("AssetNFT: already revoked");
    });

    it("users and auditors cannot revoke", async function () {
      const { platformCore, user, auditor, assetId } = await loadFixture(withTokens);
      for (const signer of [user, auditor]) {
        await expect(platformCore.connect(signer).revokeToken(assetId)).to.be.revertedWith(
          "PlatformCore: caller is not ADMIN or MANAGER"
        );
      }
    });
  });

  describe("pause", function () {
    it("only the admin can pause and unpause, each with an audit entry", async function () {
      const { platformCore, admin, manager } = await loadFixture(withTokens);
      await expect(platformCore.connect(manager).pause()).to.be.revertedWith("PlatformCore: caller is not ADMIN");
      await expect(platformCore.connect(admin).pause())
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.PLATFORM_PAUSED, admin.address, admin.address, NO_TOKEN, anyValue, anyValue, anyValue);
      expect(await platformCore.paused()).to.be.true;
      await expect(platformCore.connect(manager).unpause()).to.be.revertedWith("PlatformCore: caller is not ADMIN");
      await expect(platformCore.connect(admin).unpause())
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.PLATFORM_UNPAUSED, admin.address, admin.address, NO_TOKEN, anyValue, anyValue, anyValue);
    });

    it("while paused, registration, role grants, minting, transfers and Manager revocations all stop", async function () {
      const { platformCore, admin, manager, user, other, outsider, assetId } = await loadFixture(withTokens);
      await platformCore.connect(user).requestTransfer(assetId, other.address);
      await platformCore.connect(admin).pause();
      const m = meta("x");
      const calls = [
        () => platformCore.connect(outsider).registerIdentity("0xk", ""),
        () => platformCore.connect(user).updateIdentity("0xk", ""),
        () => platformCore.connect(user).revokeIdentity(),
        () => platformCore.connect(admin).assignRole(user.address, Role.AUDITOR),
        () => platformCore.connect(admin).onboardUser(outsider.address, Role.USER, "0xk", ""),
        () => platformCore.connect(manager).mintCredential(user.address, m.cid, m.contentHash),
        () => platformCore.connect(manager).mintAsset(user.address, m.cid, m.contentHash),
        () => platformCore.connect(manager).approveTransfer(assetId),
        () => platformCore.connect(user).cancelTransfer(assetId),
      ];
      for (const call of calls) {
        await expect(call()).to.be.revertedWithCustomError(platformCore, "EnforcedPause");
      }
      await expect(platformCore.connect(manager).revokeToken(assetId)).to.be.revertedWith(
        "PlatformCore: only the admin may revoke while paused"
      );
      await expect(platformCore.connect(manager).revokeRole(user.address)).to.be.revertedWith(
        "PlatformCore: only the admin may revoke while paused"
      );
    });

    it("P5-1: the admin can still revoke roles and tokens while paused (contain, then unpause)", async function () {
      const { platformCore, rbacManager, assetNFT, admin, manager, user, assetId } = await loadFixture(withTokens);
      await platformCore.connect(admin).pause();
      await expect(platformCore.connect(admin).revokeRole(manager.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ROLE_REVOKED, admin.address, manager.address, NO_TOKEN, anyValue, anyValue, anyValue);
      await expect(platformCore.connect(admin).revokeToken(assetId))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.TOKEN_REVOKED, admin.address, user.address, assetId, anyValue, anyValue, anyValue);
      expect(await rbacManager.hasActiveRole(manager.address, Role.MANAGER)).to.be.false;
      expect(await assetNFT.isRevoked(assetId)).to.be.true;
      await platformCore.connect(admin).unpause();
      const m = meta("after");
      await expect(platformCore.connect(manager).mintAsset(user.address, m.cid, m.contentHash)).to.be.revertedWith(
        "PlatformCore: caller is not ADMIN or MANAGER"
      );
    });

    it("key rotation and the admin handover still work while paused", async function () {
      const { platformCore, rbacManager, admin, user, other } = await loadFixture(withTokens);
      const [newKey] = (await ethers.getSigners()).slice(15, 16);
      await platformCore.connect(admin).pause();
      await platformCore.connect(user).rotateKey(newKey.address, "0xnew");
      await platformCore.connect(admin).beginAdminTransfer(other.address);
      await time.increase(await rbacManager.adminTransferDelay());
      await platformCore.connect(other).acceptAdminTransfer();
      expect(await rbacManager.admin()).to.equal(other.address);
      // The new admin can unpause.
      await platformCore.connect(other).unpause();
      expect(await platformCore.paused()).to.be.false;
    });
  });

  describe("admin handover through the facade", function () {
    it("each step writes an audit entry", async function () {
      const { platformCore, rbacManager, admin, other } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(admin).beginAdminTransfer(other.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ADMIN_TRANSFER_STARTED, admin.address, other.address, NO_TOKEN, anyValue, anyValue, anyValue);
      await expect(platformCore.connect(admin).cancelAdminTransfer())
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ADMIN_TRANSFER_CANCELED, admin.address, other.address, NO_TOKEN, anyValue, anyValue, anyValue);
      await platformCore.connect(admin).beginAdminTransfer(other.address);
      await time.increase(await rbacManager.adminTransferDelay());
      await expect(platformCore.connect(other).acceptAdminTransfer())
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ADMIN_TRANSFERRED, other.address, other.address, NO_TOKEN, didOf(other.address), `Admin seat taken over from ${admin.address.toLowerCase()}`, anyValue);
    });
  });
});
